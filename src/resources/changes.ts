/**
 * Changes resource for the GunSpec SDK.
 *
 * Wraps `GET /v1/changes`, the catalogue change feed, and `GET /v1/me/changes`,
 * the same feed narrowed to the firearms the account has saved. Both page by
 * `page` and keep a cursor in `seq`: store the highest `seq` you have read and
 * ask again with `since` set to it and `order: 'asc'`.
 *
 * @module
 */

import type { HttpClient, PaginatedResponse } from '../core';
import type { CatalogChange, ListCatalogChangesParams, ListMyChangesParams } from '../types';

/**
 * Resource class for the change feed. Exposed as `client.changes`.
 *
 * @example
 * ```typescript
 * // Everything since the last entry you processed, oldest first
 * for await (const change of client.changes.listAutoPaging({ since: String(lastSeq), order: 'asc' })) {
 *   lastSeq = change.seq;
 * }
 * ```
 */
export class ChangesResource {
  constructor(private readonly client: HttpClient) {}

  /** One page of changes to the catalogue, newest first unless `order` is `asc`. Explorer. */
  async list(params?: ListCatalogChangesParams): Promise<PaginatedResponse<CatalogChange>> {
    return this.client.getPaginated<CatalogChange>('/v1/changes', params);
  }

  /** Every change matching the filters, a page at a time as the loop asks for them. Explorer. */
  async *listAutoPaging(params?: ListCatalogChangesParams): AsyncIterableIterator<CatalogChange> {
    yield* walk((page) => this.list({ ...params, page }), params?.page);
  }

  /**
   * One page of changes to the firearms this account has saved. Needs an
   * account credential: a key or an OAuth access token.
   */
  async listMine(params?: ListMyChangesParams): Promise<PaginatedResponse<CatalogChange>> {
    return this.client.getPaginated<CatalogChange>('/v1/me/changes', params);
  }

  /** Every change to the account's saved firearms, a page at a time. */
  async *listMineAutoPaging(params?: ListMyChangesParams): AsyncIterableIterator<CatalogChange> {
    yield* walk((page) => this.listMine({ ...params, page }), params?.page);
  }
}

/**
 * Pages from `start` until the server says there are no more. Without a
 * `totalPages`, a short page is the last.
 */
export async function* walk<T>(
  fetchPage: (page: number) => Promise<PaginatedResponse<T>>,
  start = 1,
): AsyncIterableIterator<T> {
  let page = start;
  while (true) {
    const result = await fetchPage(page);
    for (const item of result.data) yield item;
    const { totalPages, limit } = result.pagination;
    const more = totalPages !== undefined ? page < totalPages : result.data.length > 0 && result.data.length >= limit;
    if (!more) break;
    page++;
  }
}
