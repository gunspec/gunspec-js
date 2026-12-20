/**
 * Releases resource for the GunSpec SDK.
 *
 * Wraps `GET /v1/releases`: new firearm models, newest announcement first,
 * each with the date it was announced, the date GunSpec first read it and the
 * pages that name it.
 *
 * @module
 */

import type { HttpClient, PaginatedResponse } from '../core';
import type { FirearmRelease, ListReleasesParams } from '../types';
import { walk } from './changes';

/**
 * Resource class for the release ledger. Exposed as `client.releases`.
 *
 * @example
 * ```typescript
 * const { data } = await client.releases.list({ since: '2026-11-01', status: 'catalogued' });
 * for (const release of data) console.log(release.name, release.catalogueId);
 * ```
 */
export class ReleasesResource {
  constructor(private readonly client: HttpClient) {}

  /** One page of new firearm models. Explorer. */
  async list(params?: ListReleasesParams): Promise<PaginatedResponse<FirearmRelease>> {
    return this.client.getPaginated<FirearmRelease>('/v1/releases', params);
  }

  /** Every release matching the filters, a page at a time as the loop asks for them. Explorer. */
  async *listAutoPaging(params?: ListReleasesParams): AsyncIterableIterator<FirearmRelease> {
    yield* walk((page) => this.list({ ...params, page }), params?.page);
  }
}
