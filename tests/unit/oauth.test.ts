import { describe, it, expect, vi } from 'vitest';
import {
  authorizeUrl,
  basicAuthorization,
  challengeOf,
  createPkce,
  exchangeCode,
  GunSpecOAuthError,
  parseRedirect,
  readMetadata,
  readUserinfo,
  refreshToken,
  revokeToken,
} from '../../src/oauth';
import { FIXTURE_KEY_APP_ID, FIXTURE_KEY_APP_PASS, FIXTURE_KEY_BEARER } from '../helpers/keys';

/* `@buun_group/gunspec-sdk/oauth` against fixtures of the API's answers: no network. */

type Recorded = { url: string; init: RequestInit };

function stub(status: number, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) {
  const calls: Recorded[] = [];
  const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body === null ? null : JSON.stringify(body), { status, headers });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

const client = { clientId: FIXTURE_KEY_APP_ID, clientSecret: FIXTURE_KEY_APP_PASS };
const TOKENS = { access_token: FIXTURE_KEY_BEARER, token_type: 'Bearer', expires_in: 3600, refresh_token: 'gsrt_fixture', scope: 'catalog.read' };

describe('authorizeUrl', () => {
  it('builds the authorize address with PKCE S256 and a space-joined scope', () => {
    const { url, state } = authorizeUrl({ ...client, redirectUri: 'https://app.example/cb', scopes: ['catalog.read'], codeChallenge: 'abc', state: 's1' });
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://api.gunspec.io/oauth/authorize');
    expect(Object.fromEntries(parsed.searchParams)).toEqual({
      response_type: 'code', client_id: FIXTURE_KEY_APP_ID, redirect_uri: 'https://app.example/cb',
      scope: 'catalog.read', state: 's1', code_challenge: 'abc', code_challenge_method: 'S256',
    });
    expect(state).toBe('s1');
  });

  it('makes a state when none is given, and keeps a staging base path', () => {
    const { url, state } = authorizeUrl({ ...client, redirectUri: 'x', scopes: ['catalog.read'], codeChallenge: 'c', baseUrl: 'https://api-staging.gunspec.io' });
    expect(state.length).toBeGreaterThan(20);
    expect(url.startsWith('https://api-staging.gunspec.io/oauth/authorize?')).toBe(true);
  });

  it('refuses no scope and no challenge', () => {
    expect(() => authorizeUrl({ ...client, redirectUri: 'x', scopes: [], codeChallenge: 'c' })).toThrow(TypeError);
    expect(() => authorizeUrl({ ...client, redirectUri: 'x', scopes: ['catalog.read'], codeChallenge: '' })).toThrow(TypeError);
  });
});

describe('parseRedirect', () => {
  it('returns the code, checking state then issuer', () => {
    expect(parseRedirect('https://app.example/cb?code=c1&state=s&iss=https://api.gunspec.io', 's')).toBe('c1');
    expect(() => parseRedirect('https://app.example/cb?code=c1&state=other', 's')).toThrow(/invalid_state/);
    expect(() => parseRedirect('https://app.example/cb?code=c1&state=s&iss=https://evil.example', 's')).toThrow(/invalid_issuer/);
    expect(() => parseRedirect('https://app.example/cb?error=access_denied&state=s', 's')).toThrow(/access_denied/);
  });
});

describe('PKCE', () => {
  it('computes the RFC 7636 S256 challenge', async () => {
    // The RFC 7636 appendix B example.
    expect(await challengeOf('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    const pkce = await createPkce();
    expect(pkce.verifier).toHaveLength(64);
    expect(pkce.challenge).toBe(await challengeOf(pkce.verifier));
  });
});

describe('token calls', () => {
  it('exchanges a code with client_secret_basic, the secret never in the body', async () => {
    const { fetch, calls } = stub(200, TOKENS);
    const tokens = await exchangeCode({ ...client, code: 'c1', redirectUri: 'https://app.example/cb', codeVerifier: 'v1', fetch });
    expect(tokens).toMatchObject({ accessToken: FIXTURE_KEY_BEARER, refreshToken: 'gsrt_fixture', scope: 'catalog.read', tokenType: 'Bearer' });
    expect(tokens.expiresAt).toBeGreaterThan(Date.now() + 3500_000);
    const { url, init } = calls[0];
    expect(url).toBe('https://api.gunspec.io/oauth/token');
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(basicAuthorization(FIXTURE_KEY_APP_ID, FIXTURE_KEY_APP_PASS));
    const form = new URLSearchParams(String(init.body));
    expect(Object.fromEntries(form)).toEqual({ grant_type: 'authorization_code', code: 'c1', redirect_uri: 'https://app.example/cb', code_verifier: 'v1' });
    expect(String(init.body)).not.toContain(FIXTURE_KEY_APP_PASS);
  });

  it('encodes basic auth as RFC 6749 says', () => {
    expect(basicAuthorization('a:b', 'c d')).toBe(`Basic ${btoa('a%3Ab:c%20d')}`);
  });

  it('refreshes and revokes', async () => {
    const refreshed = stub(200, { ...TOKENS, refresh_token: 'gsrt_next' });
    expect((await refreshToken({ ...client, refreshToken: 'gsrt_fixture', fetch: refreshed.fetch })).refreshToken).toBe('gsrt_next');
    expect(Object.fromEntries(new URLSearchParams(String(refreshed.calls[0].init.body)))).toEqual({ grant_type: 'refresh_token', refresh_token: 'gsrt_fixture' });

    const revoked = stub(200, null);
    await revokeToken({ ...client, token: 'gsrt_next', tokenTypeHint: 'refresh_token', fetch: revoked.fetch });
    expect(revoked.calls[0].url).toBe('https://api.gunspec.io/oauth/revoke');
    expect(Object.fromEntries(new URLSearchParams(String(revoked.calls[0].init.body)))).toEqual({ token: 'gsrt_next', token_type_hint: 'refresh_token' });
  });

  it('turns an RFC 6749 refusal into a typed error', async () => {
    const { fetch } = stub(400, { error: 'invalid_grant', error_description: 'The code was already used' });
    const error = await exchangeCode({ ...client, code: 'c', redirectUri: 'r', codeVerifier: 'v', fetch }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GunSpecOAuthError);
    expect(error).toMatchObject({ error: 'invalid_grant', description: 'The code was already used', status: 400 });
  });

  it('refuses a redirect, and an answer with no tokens', async () => {
    const redirected = stub(302, null, { Location: 'https://elsewhere.example' });
    await expect(refreshToken({ ...client, refreshToken: 'r', fetch: redirected.fetch })).rejects.toMatchObject({ error: 'unexpected_redirect' });
    const empty = stub(200, { token_type: 'Bearer' });
    await expect(refreshToken({ ...client, refreshToken: 'r', fetch: empty.fetch })).rejects.toMatchObject({ error: 'invalid_response' });
  });

  it('needs the client id and secret', async () => {
    await expect(refreshToken({ clientId: FIXTURE_KEY_APP_ID, clientSecret: '', refreshToken: 'r', fetch: stub(200, TOKENS).fetch })).rejects.toThrow(TypeError);
  });

  it('reports an unreachable server', async () => {
    const fetch = vi.fn(async () => { throw new TypeError('network'); }) as unknown as typeof globalThis.fetch;
    await expect(readMetadata({ fetch })).rejects.toMatchObject({ error: 'request_failed', status: 0 });
  });
});

describe('readUserinfo and readMetadata', () => {
  it('reads the account, plan and usage with the bearer token', async () => {
    const answer = {
      sub: 'u1', email: 'a@example.com', name: 'A', plan: 'builder',
      usage: { plan: 'builder', limits: { daily: 5000, monthly: 100000 }, remaining: { daily: 4990, monthly: 99000 }, mcpDaily: 500 },
    };
    const { fetch, calls } = stub(200, answer);
    const info = await readUserinfo({ accessToken: FIXTURE_KEY_BEARER, fetch });
    expect(info).toEqual(answer);
    expect((calls[0].init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${FIXTURE_KEY_BEARER}`);
    expect(calls[0].url).toBe('https://api.gunspec.io/oauth/userinfo');
  });

  it('turns the API envelope on a dead token into the reason', async () => {
    const { fetch } = stub(401, { success: false, error: { code: 'UNAUTHORIZED', reason: 'KEY_INVALID', message: 'The token is not valid' } });
    await expect(readUserinfo({ accessToken: FIXTURE_KEY_BEARER, fetch })).rejects.toMatchObject({ error: 'KEY_INVALID', status: 401 });
  });

  it('reads the RFC 8414 metadata', async () => {
    const meta = { issuer: 'https://api.gunspec.io', authorization_endpoint: 'https://api.gunspec.io/oauth/authorize', token_endpoint: 'https://api.gunspec.io/oauth/token', scopes_supported: ['catalog.read'] };
    const { fetch, calls } = stub(200, meta);
    expect(await readMetadata({ fetch })).toEqual(meta);
    expect(calls[0].url).toBe('https://api.gunspec.io/.well-known/oauth-authorization-server');
  });
});
