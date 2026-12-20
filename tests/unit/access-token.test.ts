import { describe, it, expect, vi, afterEach } from 'vitest';
import { GunSpec } from '../../src/client';
import { ConfigurationError } from '../../src/core/errors';
import { FIXTURE_KEY, FIXTURE_KEY_BEARER } from '../helpers/keys';

/*
 * `accessToken`: an OAuth access token beside `apiKey`. It is always a bearer
 * credential, it never falls back to GUNSPEC_API_KEY, and it is never an API key.
 */

const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, data: { ok: true } }), {
  status: 200, headers: { 'Content-Type': 'application/json' },
}));
const fetch = fetchMock as unknown as typeof globalThis.fetch;
const lastHeaders = () => (fetchMock.mock.calls.at(-1)![1] as RequestInit).headers as Record<string, string>;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('accessToken', () => {
  it('sends Authorization: Bearer and no X-API-Key', async () => {
    const client = new GunSpec({ accessToken: FIXTURE_KEY_BEARER, fetch, retry: { maxRetries: 0 } });
    await client.stats.summary();
    expect(lastHeaders()['Authorization']).toBe(`Bearer ${FIXTURE_KEY_BEARER}`);
    expect(lastHeaders()['X-API-Key']).toBeUndefined();
    expect(client.isAuthenticated).toBe(true);
  });

  it('never reads GUNSPEC_API_KEY', async () => {
    vi.stubEnv('GUNSPEC_API_KEY', FIXTURE_KEY);
    await new GunSpec({ accessToken: FIXTURE_KEY_BEARER, fetch, retry: { maxRetries: 0 } }).stats.summary();
    expect(JSON.stringify(lastHeaders())).not.toContain(FIXTURE_KEY);
  });

  it('refuses an API key passed as an access token', () => {
    expect(() => new GunSpec({ accessToken: FIXTURE_KEY, fetch })).toThrow(ConfigurationError);
    expect(() => new GunSpec({ accessToken: FIXTURE_KEY, fetch })).toThrow(/gsk_/);
  });

  it('refuses both credentials at once, and an empty token', () => {
    expect(() => new GunSpec({ apiKey: FIXTURE_KEY, accessToken: FIXTURE_KEY_BEARER, fetch })).toThrow(ConfigurationError);
    expect(() => new GunSpec({ accessToken: '', fetch })).toThrow(ConfigurationError);
  });

  it('carries the token through withOptions, and drops it for a new key', async () => {
    const base = new GunSpec({ accessToken: FIXTURE_KEY_BEARER, fetch, retry: { maxRetries: 0 } });
    await base.withOptions({ timeout: 5_000 }).stats.summary();
    expect(lastHeaders()['Authorization']).toBe(`Bearer ${FIXTURE_KEY_BEARER}`);
    await base.withOptions({ apiKey: FIXTURE_KEY }).stats.summary();
    expect(lastHeaders()['X-API-Key']).toBe(FIXTURE_KEY);
    expect(lastHeaders()['Authorization']).toBeUndefined();
  });

  it('never prints the token', () => {
    const client = new GunSpec({ accessToken: FIXTURE_KEY_BEARER, fetch });
    expect(JSON.stringify(client)).not.toContain(FIXTURE_KEY_BEARER);
  });

  it('keeps authScheme bearer with apiKey working, as integrations use it today', async () => {
    await new GunSpec({ apiKey: FIXTURE_KEY_BEARER, authScheme: 'bearer', fetch, retry: { maxRetries: 0 } }).stats.summary();
    expect(lastHeaders()['Authorization']).toBe(`Bearer ${FIXTURE_KEY_BEARER}`);
  });
});
