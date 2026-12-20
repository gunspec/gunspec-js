/**
 * The calls an app makes to the authorization server with `fetch`: trade a code for tokens, refresh them, revoke one, read who the
 * token acts for, and read the server's metadata. Each sends no cookie, follows no redirect, and turns a refusal into
 * `GunSpecOAuthError`.
 *
 * The client authenticates with `client_secret_basic`: the id and secret go in the `Authorization` header, never in the body or
 * the address.
 *
 * @module
 */

import { GunSpecOAuthError, endpointOf } from './errors.js';

/** The tokens of one grant. Keep `refreshToken` where only the app reads it: each refresh returns a new one, and the old one dies. */
export interface TokenSet {
  /** `gsat_...`, sent as `Authorization: Bearer` (or as the client's `accessToken`); it lasts an hour. */
  accessToken: string;
  /** `gsrt_...`, for `refreshToken()`; it lasts 90 days and is rotated on every use. Sending a rotated one again ends the grant. */
  refreshToken: string;
  /** When the access token ends, in milliseconds since the epoch. */
  expiresAt: number;
  /** The scopes the person approved, space-separated, as the server wrote them. */
  scope: string;
  tokenType: string;
}

/** What every call that needs no client takes. */
export interface RequestOptions {
  /** The API: production by default, `https://api-staging.gunspec.io` for staging. */
  baseUrl?: string | undefined;
  /** The `fetch` to call; the global one when left out. */
  fetch?: typeof fetch | undefined;
  /** Milliseconds before the call counts as failed: 30 seconds by default. */
  timeoutMs?: number | undefined;
  signal?: AbortSignal | undefined;
}

/** What every call the app authenticates takes. */
export interface ClientOptions extends RequestOptions {
  /** `gsapp_...` */
  clientId: string;
  /** `gscs_...`, shown once when the app was registered. On a server only. */
  clientSecret: string;
}

export interface ExchangeCodeOptions extends ClientOptions {
  /** From `parseRedirect`. */
  code: string;
  /** The same address the authorize request named. */
  redirectUri: string;
  /** The verifier from `createPkce()`. */
  codeVerifier: string;
}

export interface RefreshTokenOptions extends ClientOptions {
  refreshToken: string;
}

export interface RevokeTokenOptions extends ClientOptions {
  /** An access token, or a refresh token, which ends the whole grant (the connection is gone). */
  token: string;
  tokenTypeHint?: 'access_token' | 'refresh_token' | undefined;
}

export interface UserinfoOptions extends RequestOptions {
  /** A live `gsat_...` access token. */
  accessToken: string;
}

/** A plan's request allowance. `null` is no cap. */
export interface UsageNumbers {
  daily: number | null;
  monthly: number | null;
}

/** The connected account's plan, its allowance and what is left of it, for a connection panel. */
export interface ConnectedUsage {
  plan: string;
  limits: UsageNumbers;
  remaining: UsageNumbers;
  /** The plan's daily allowance of MCP tool calls. */
  mcpDaily: number;
}

/** `GET /oauth/userinfo`: who the token acts for. */
export interface Userinfo {
  /** The account's id. */
  sub: string;
  email: string | null;
  name: string | null;
  /** `explorer`, `builder`, `studio` or `enterprise`. */
  plan: string;
  /** The plan's limits and what is left today and this month. Present on APIs that send it. */
  usage?: ConnectedUsage;
  [key: string]: unknown;
}

/** The server's RFC 8414 metadata, as far as an app needs it. */
export interface AuthorizationServerMetadata {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  revocation_endpoint?: string;
  userinfo_endpoint?: string;
  scopes_supported?: string[];
  response_types_supported?: string[];
  grant_types_supported?: string[];
  code_challenge_methods_supported?: string[];
  token_endpoint_auth_methods_supported?: string[];
  [key: string]: unknown;
}

const DEFAULT_TIMEOUT_MS = 30_000;

/** RFC 6749 section 2.3.1: `Basic base64(urlencode(id) ":" urlencode(secret))`. */
export function basicAuthorization(clientId: string, clientSecret: string): string {
  const pair = `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`;
  const bytes = new TextEncoder().encode(pair);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

interface CallInit {
  method: 'GET' | 'POST';
  form?: Record<string, string>;
  authorization?: string;
}

async function call(options: RequestOptions, path: string, init: CallInit): Promise<{ status: number; body: unknown }> {
  const fetcher: typeof fetch = options.fetch ?? ((input, request) => globalThis.fetch(input, request));
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const stop = (): void => timeout.abort();
  options.signal?.addEventListener('abort', stop, { once: true });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (init.form !== undefined) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  if (init.authorization !== undefined) headers['Authorization'] = init.authorization;
  let response: Response;
  try {
    response = await fetcher(endpointOf(options.baseUrl, path), {
      method: init.method,
      headers,
      body: init.form === undefined ? null : new URLSearchParams(init.form).toString(),
      /* A credential never follows a redirect to wherever it points. */
      redirect: 'manual',
      credentials: 'omit',
      signal: timeout.signal,
    });
  } catch (error) {
    if (options.signal?.aborted === true) throw error;
    const timedOut = timeout.signal.aborted;
    throw new GunSpecOAuthError(
      timedOut ? 'request_timeout' : 'request_failed',
      timedOut ? 'The GunSpec API did not answer in time' : 'The GunSpec API could not be reached',
      0,
    );
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', stop);
  }
  if ((response.status >= 300 && response.status < 400) || response.type === 'opaqueredirect') {
    throw new GunSpecOAuthError('unexpected_redirect', `The GunSpec API answered with a redirect (HTTP ${response.status})`, response.status);
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text === '' ? null : JSON.parse(text);
  } catch {
    // Not JSON (a proxy's page): the status says enough.
  }
  if (!response.ok) throw refusalOf(response.status, body);
  return { status: response.status, body };
}

/** OAuth's error shape, or the API's own envelope (`{ error: { reason, message } }`), or the bare status. */
function refusalOf(status: number, body: unknown): GunSpecOAuthError {
  const record = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof record.error === 'string') {
    return new GunSpecOAuthError(record.error, typeof record.error_description === 'string' ? record.error_description : '', status);
  }
  if (record.error !== null && typeof record.error === 'object') {
    const envelope = record.error as Record<string, unknown>;
    const code = typeof envelope.reason === 'string' ? envelope.reason : typeof envelope.code === 'string' ? envelope.code : `http_${status}`;
    return new GunSpecOAuthError(code, typeof envelope.message === 'string' ? envelope.message : '', status);
  }
  return new GunSpecOAuthError(`http_${status}`, `The GunSpec API answered HTTP ${status}`, status);
}

function requireClient(options: ClientOptions): string {
  if (options.clientId === '' || options.clientSecret === '') {
    throw new TypeError('An OAuth call to the token endpoint needs the app\'s clientId and clientSecret');
  }
  return basicAuthorization(options.clientId, options.clientSecret);
}

/** The token answer as a `TokenSet`. */
function tokenSetOf(body: unknown, status: number): TokenSet {
  const record = body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof record.access_token !== 'string' || typeof record.refresh_token !== 'string' || typeof record.expires_in !== 'number') {
    throw new GunSpecOAuthError('invalid_response', 'The token answer has no access token, refresh token or lifetime', status);
  }
  return {
    accessToken: record.access_token,
    refreshToken: record.refresh_token,
    expiresAt: Date.now() + record.expires_in * 1000,
    scope: typeof record.scope === 'string' ? record.scope : '',
    tokenType: typeof record.token_type === 'string' ? record.token_type : 'Bearer',
  };
}

/** Trades the code from the redirect for tokens: `POST /oauth/token` with `grant_type=authorization_code`. */
export async function exchangeCode(options: ExchangeCodeOptions): Promise<TokenSet> {
  const authorization = requireClient(options);
  const form = { grant_type: 'authorization_code', code: options.code, redirect_uri: options.redirectUri, code_verifier: options.codeVerifier };
  const { status, body } = await call(options, '/oauth/token', { method: 'POST', form, authorization });
  return tokenSetOf(body, status);
}

/**
 * New tokens for a refresh token: `POST /oauth/token` with `grant_type=refresh_token`. Save the answer's `refreshToken` at once:
 * the one sent stops working, and sending it again ends the whole grant.
 */
export async function refreshToken(options: RefreshTokenOptions): Promise<TokenSet> {
  const authorization = requireClient(options);
  const form = { grant_type: 'refresh_token', refresh_token: options.refreshToken };
  const { status, body } = await call(options, '/oauth/token', { method: 'POST', form, authorization });
  return tokenSetOf(body, status);
}

/** Ends a token (RFC 7009): an access token alone, or with a refresh token the whole grant. An unknown token is not an error. */
export async function revokeToken(options: RevokeTokenOptions): Promise<void> {
  const authorization = requireClient(options);
  const form: Record<string, string> = { token: options.token };
  if (options.tokenTypeHint !== undefined) form.token_type_hint = options.tokenTypeHint;
  await call(options, '/oauth/revoke', { method: 'POST', form, authorization });
}

/** Who a token acts for, and their plan: `GET /oauth/userinfo` with the access token. */
export async function readUserinfo(options: UserinfoOptions): Promise<Userinfo> {
  if (options.accessToken === '') throw new TypeError('readUserinfo needs an access token');
  const { status, body } = await call(options, '/oauth/userinfo', { method: 'GET', authorization: `Bearer ${options.accessToken}` });
  const record = body as Partial<Userinfo> | null;
  if (record === null || typeof record !== 'object' || typeof record.sub !== 'string' || typeof record.plan !== 'string') {
    throw new GunSpecOAuthError('invalid_response', 'The userinfo answer names no account or plan', status);
  }
  return record as Userinfo;
}

/** The server's metadata, `GET /.well-known/oauth-authorization-server`. */
export async function readMetadata(options: RequestOptions = {}): Promise<AuthorizationServerMetadata> {
  const { status, body } = await call(options, '/.well-known/oauth-authorization-server', { method: 'GET' });
  const record = body as Partial<AuthorizationServerMetadata> | null;
  if (record === null || typeof record !== 'object' || typeof record.issuer !== 'string' || typeof record.token_endpoint !== 'string') {
    throw new GunSpecOAuthError('invalid_response', 'The metadata names no issuer or token endpoint', status);
  }
  return record as AuthorizationServerMetadata;
}
