import { describe, it, expect } from 'vitest';
import { ChangesResource } from '../../../src/resources/changes';
import { ReleasesResource } from '../../../src/resources/releases';
import type { HttpClient } from '../../../src/core';
import { createMockClient, mockPaginatedResponse } from '../../helpers/mock-client';

/* The change feed and the release ledger: the paths, the filters, and auto-paging until the last page. */

const change = (seq: number) => ({ seq, entity: 'firearm', id: `f${seq}`, event: 'updated', at: '2026-11-01T00:00:00Z', version: 'v', mergedInto: null, name: 'F', manufacturer: null, fields: [], changedCount: null, images: [], tasks: [] });
const release = (n: number) => ({ id: `r${n}`, slug: `s${n}`, name: `N${n}`, alternateNames: [], manufacturer: null, status: 'announced', catalogueId: null, announcedAt: null, releasedAt: null, releasedPrecision: null, firstSeenAt: 'x', updatedAt: 'x', bestSourceKind: null, sources: [] });

describe('ChangesResource', () => {
  it('lists /v1/changes and /v1/me/changes with the filters', async () => {
    const mock = createMockClient();
    mock.getPaginated.mockResolvedValue(mockPaginatedResponse([change(1)]));
    const changes = new ChangesResource(mock as unknown as HttpClient);
    await changes.list({ since: '41', order: 'asc', entity: 'firearm' });
    expect(mock.getPaginated).toHaveBeenLastCalledWith('/v1/changes', { since: '41', order: 'asc', entity: 'firearm' });
    await changes.listMine({ event: 'created' });
    expect(mock.getPaginated).toHaveBeenLastCalledWith('/v1/me/changes', { event: 'created' });
  });

  it('pages until totalPages', async () => {
    const mock = createMockClient();
    mock.getPaginated
      .mockResolvedValueOnce(mockPaginatedResponse([change(1), change(2)], 1, 3))
      .mockResolvedValueOnce(mockPaginatedResponse([change(3)], 2, 3))
      .mockResolvedValueOnce(mockPaginatedResponse([change(4)], 3, 3));
    const seen: number[] = [];
    for await (const entry of new ChangesResource(mock as unknown as HttpClient).listAutoPaging({ order: 'asc' })) seen.push(entry.seq);
    expect(seen).toEqual([1, 2, 3, 4]);
    expect(mock.getPaginated.mock.calls.map((call) => (call[1] as { page: number }).page)).toEqual([1, 2, 3]);
  });

  it('stops on a short page when the plan reports no total', async () => {
    const mock = createMockClient();
    const full = { ...mockPaginatedResponse(Array.from({ length: 20 }, (_, i) => change(i))), pagination: { page: 1, limit: 20 } };
    const short = { ...mockPaginatedResponse([change(99)]), pagination: { page: 2, limit: 20 } };
    mock.getPaginated.mockResolvedValueOnce(full).mockResolvedValueOnce(short);
    let count = 0;
    for await (const _ of new ChangesResource(mock as unknown as HttpClient).listMineAutoPaging()) count++;
    expect(count).toBe(21);
    expect(mock.getPaginated).toHaveBeenCalledTimes(2);
  });
});

describe('ReleasesResource', () => {
  it('lists /v1/releases and auto-pages from a start page', async () => {
    const mock = createMockClient();
    mock.getPaginated
      .mockResolvedValueOnce(mockPaginatedResponse([release(1)], 2, 3))
      .mockResolvedValueOnce(mockPaginatedResponse([release(2)], 3, 3));
    const ids: string[] = [];
    for await (const r of new ReleasesResource(mock as unknown as HttpClient).listAutoPaging({ page: 2, status: 'catalogued' })) ids.push(r.id);
    expect(ids).toEqual(['r1', 'r2']);
    expect(mock.getPaginated).toHaveBeenNthCalledWith(1, '/v1/releases', { page: 2, status: 'catalogued' });
  });
});
