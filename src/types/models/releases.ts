/**
 * New firearm models: `GET /v1/releases`.
 *
 * @module
 */

import type { SourceKind } from '../vocabulary';

/** One page that names a released model. */
export interface FirearmReleaseSource {
  url: string;
  kind: SourceKind;
  publisher: string | null;
  /** The page's own date (`YYYY-MM-DD`), when it carried one. */
  publishedAt: string | null;
}

/** A new firearm model, with the dates it was announced and first read and the pages that name it. */
export interface FirearmRelease {
  /** Stable id of the release row. Key on this, not `slug`. */
  id: string;
  /** The catalog id the model has or will have once catalogued. Can change while research settles the name. */
  slug: string;
  name: string;
  alternateNames: string[];
  /** `id` is null when the catalog holds no record of the maker yet. */
  manufacturer: { id: string | null; name: string } | null;
  /** Whether the catalog holds a record yet. */
  status: 'announced' | 'catalogued';
  /** The firearm id once `status` is `catalogued`. */
  catalogueId: string | null;
  /** `YYYY-MM-DD` of the earliest citable source naming it. */
  announcedAt: string | null;
  /** `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, as precise as the source said. */
  releasedAt: string | null;
  releasedPrecision: 'year' | 'month' | 'day' | null;
  /** When GunSpec first read the model (UTC). */
  firstSeenAt: string;
  updatedAt: string;
  bestSourceKind: SourceKind | null;
  sources: FirearmReleaseSource[];
}

/** Filters for `GET /v1/releases`. */
export interface ListReleasesParams {
  page?: number;
  per_page?: number;
  /** Only models on or after this day (`YYYY-MM-DD`). */
  since?: string;
  /** Only models on or before this day (`YYYY-MM-DD`). */
  until?: string;
  /** A catalog manufacturer id. */
  maker?: string;
  status?: 'announced' | 'catalogued';
  /** Search the name, the alternate names and the maker. */
  q?: string;
  /** Sort and date-filter by announcement (default) or by the day GunSpec first read the model. */
  order?: 'announced' | 'consumed';
}
