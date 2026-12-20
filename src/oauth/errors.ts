/**
 * The OAuth helpers' error and the address of an endpoint.
 *
 * @module
 */

/** The production API, which is also the authorization server. Staging is `https://api-staging.gunspec.io`. */
export const DEFAULT_OAUTH_BASE_URL = 'https://api.gunspec.io';

/**
 * A refusal from the authorization server (OAuth's `{ error, error_description }`), or what the helper knew when there was none.
 *
 * `error` is OAuth's own code (`invalid_grant`, `invalid_client`, `invalid_request`, `unsupported_grant_type`, `access_denied`),
 * the API's `error.reason` for a `/oauth/userinfo` refusal (`KEY_INVALID`, `AUTH_REQUIRED`), or one of the helper's own:
 * `invalid_state`, `invalid_issuer`, `invalid_response`, `request_failed`, `request_timeout` and `unexpected_redirect`.
 */
export class GunSpecOAuthError extends Error {
  readonly error: string;
  readonly description: string;
  /** The HTTP status, or 0 when no answer came or the mistake was found in a redirect. */
  readonly status: number;

  constructor(error: string, description: string, status: number) {
    super(description === '' ? error : `${error}: ${description}`);
    this.name = 'GunSpecOAuthError';
    this.error = error;
    this.description = description;
    this.status = status;
  }
}

/** The address of an endpoint on the API, keeping a base address's path. */
export function endpointOf(baseUrl: string | undefined, path: string): string {
  const base = baseUrl ?? DEFAULT_OAUTH_BASE_URL;
  return new URL(path.replace(/^\/+/, ''), base.endsWith('/') ? base : `${base}/`).href;
}
