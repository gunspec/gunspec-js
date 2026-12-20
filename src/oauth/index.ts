/**
 * `@buun_group/gunspec-sdk/oauth`: connect a person's GunSpec account to your app, OAuth 2.1 with PKCE, on `fetch` and Web Crypto
 * alone. It runs on a server (Node 20 and later, Workers, Deno, Bun); the token calls need the app's secret, so never in a browser.
 *
 *   const pkce = await createPkce()
 *   const { url, state } = authorizeUrl({ clientId, redirectUri, scopes: ['catalog.read'], codeChallenge: pkce.challenge })
 *   // ... the browser goes to url and comes back to redirectUri
 *   const code = parseRedirect(callbackUrl, state)
 *   const tokens = await exchangeCode({ clientId, clientSecret, code, redirectUri, codeVerifier: pkce.verifier })
 *   const gunspec = new GunSpec({ accessToken: tokens.accessToken })
 *
 * @module
 */
export { authorizeUrl, parseRedirect, SCOPES } from './authorize.js';
export type { AuthorizeRequest, AuthorizeUrlOptions, ParseRedirectOptions, Scope } from './authorize.js';
export { DEFAULT_OAUTH_BASE_URL, GunSpecOAuthError } from './errors.js';
export { challengeOf, createPkce } from './pkce.js';
export type { Pkce } from './pkce.js';
export { basicAuthorization, exchangeCode, readMetadata, readUserinfo, refreshToken, revokeToken } from './tokens.js';
export type {
  AuthorizationServerMetadata,
  ClientOptions,
  ConnectedUsage,
  ExchangeCodeOptions,
  RefreshTokenOptions,
  RequestOptions,
  RevokeTokenOptions,
  TokenSet,
  UsageNumbers,
  Userinfo,
  UserinfoOptions,
} from './tokens.js';
