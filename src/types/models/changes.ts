/**
 * The catalogue change feed: `GET /v1/changes` and `GET /v1/me/changes`.
 *
 * @module
 */

/** One field that moved. Webhook `*.updated` deliveries carry the same shape as `changes`. */
export interface FieldChange {
  /** The field as the record names it; a nested field is a dotted path. */
  field: string;
  /** The value before the change, or null when the field was empty. */
  before: unknown;
  /** The value after the change, or null when the field was emptied. */
  after: unknown;
  /** True when a long value was cut to its start. */
  truncated?: boolean;
  /** True when your plan does not include this field: it moved, and the values are null. */
  withheld?: boolean;
}

/** What kind of change an entry is. */
export type CatalogChangeEvent = 'created' | 'updated' | 'deleted' | 'merged' | 'resynced';

/** What kind of record changed. `catalog` is a `resynced` entry. */
export type CatalogChangeEntity = 'firearm' | 'manufacturer' | 'caliber' | 'catalog';

/** One change to the catalogue. */
export interface CatalogChange {
  /** Position in the feed; pass the highest you hold as `since` to continue. */
  seq: number;
  entity: CatalogChangeEntity;
  /** The record id, or null on a `resynced` entry. */
  id: string | null;
  event: CatalogChangeEvent;
  /** When the change was recorded, ISO 8601 UTC. */
  at: string;
  /** The record's `version` after the change. */
  version: string | null;
  /** For `merged`, the record it was folded into. */
  mergedInto: string | null;
  /** The record's name when it changed. */
  name: string | null;
  manufacturer: { id: string; name: string | null } | null;
  /** For `updated`, the fields that moved; null when no earlier version was kept. */
  fields: FieldChange[] | null;
  /** For `resynced`, how many records changed. */
  changedCount: number | null;
  /** A firearm's current pictures. */
  images: Array<{ id: number; url: string; kind: string; alt: string | null; width: number | null; height: number | null }>;
  /** The quality tasks behind the change, at most three, newest first. Present on APIs that send it. */
  tasks?: CatalogChangeTask[];
}

/** A quality task whose fix or accepted answer made a change. */
export interface CatalogChangeTask {
  number: number | null;
  key: string;
  kind: string;
  check: string | null;
  title: string;
  why: string | null;
  outcome: 'fixed' | 'resolved' | 'unverifiable' | 'not_a_fault';
  closedAt: string | null;
  finding: {
    verdict: 'found' | 'removed' | 'not_a_fault' | 'unverifiable' | 'resolved';
    summary: string | null;
    value: unknown;
    source: { url: string; quote: string | null } | null;
    agent: 'redback' | null;
  } | null;
  withheld?: boolean;
  url: string;
}

/** Filters for `GET /v1/changes` and `GET /v1/me/changes`. */
export interface ListCatalogChangesParams {
  page?: number;
  per_page?: number;
  /** An ISO date or UTC instant, or the `seq` of the last entry you hold. */
  since?: string;
  /** An ISO date (the whole day) or UTC instant. */
  until?: string;
  /** `/v1/changes` only. */
  entity?: CatalogChangeEntity;
  event?: CatalogChangeEvent;
  /** A manufacturer id. */
  manufacturer?: string;
  /** `asc` to read forward from a `seq`. */
  order?: 'asc' | 'desc';
}

/** Filters for `GET /v1/me/changes`: the same as the feed, without `entity`. */
export type ListMyChangesParams = Omit<ListCatalogChangesParams, 'entity'>;
