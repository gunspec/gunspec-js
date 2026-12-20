// ---------------------------------------------------------------------------
// @buun_group/gunspec-sdk - Media, name resolution and notice types
// ---------------------------------------------------------------------------

import type { MediaItemKind, MediaKind, MediaOwner, MediaRepublish, NoticeVariant } from './vocabulary';

export type { MediaItemKind, MediaKind, MediaOwner, MediaRepublish };

/**
 * Who owns an asset and whether it may be posted elsewhere, derived by the API
 * from the asset's credit. Decide whether to post an asset from `republish`,
 * never by matching the credit strings.
 */
export interface MediaRights {
  /** `gunspec` for our renders, silhouettes and drawings, `third_party` for someone else's, `unknown` where nothing is recorded. */
  owner: MediaOwner;
  /** `free` needs no credit line, `with_credit` needs source, author and licence beside it, `no` may not be reposted. */
  republish: MediaRepublish;
  /** The licence as recorded, or `GunSpec generated` for our own work. */
  license: string | null;
}

/** An image as it rides inline on a list row: id, URL, kind and dimensions. */
export interface InlineMediaItem {
  id: number;
  /** Absolute URL on the assets CDN. */
  url: string;
  kind: MediaKind;
  alt?: string | null;
  width?: number | null;
  height?: number | null;
}

/** One asset on a firearm (`GET /v1/firearms/{id}/media`). */
export interface FirearmMedia {
  /** Row id, or null for an asset derived from the record itself. */
  id: number | null;
  /** A stored kind, or `feature_icon`: the drawing of one of the firearm's features. */
  kind: MediaItemKind;
  /** On a `feature_icon` only: the tag in the record's `features` it illustrates. */
  feature?: string;
  mimeType: string | null;
  width: number | null;
  height: number | null;
  alt: string | null;
  /** Absolute URL on the assets CDN. */
  url: string;
  /** Pre-rendered derivatives, where they exist. */
  sizes?: { full?: string; display?: string; thumb?: string };
  /** On an SVG asset only (silhouettes, line art): URLs of a PNG copy at each size, for platforms that refuse SVG. */
  png?: { full: string; display: string; thumb: string };
  credit: {
    source: string | null;
    author: string | null;
    sourceUrl: string | null;
    license: string | null;
  };
  /** Ownership and whether the asset may be reposted. Present on every item from an API that sends it. */
  rights: MediaRights;
}

/** The firearm's media item, by its spec name. */
export type MediaItem = FirearmMedia;

/** One firearm and its imagery (`GET /v1/firearms/media`). */
export interface MediaCatalogItem {
  id: string;
  name: string;
  images: InlineMediaItem[];
}

/** Parameters for `GET /v1/firearms/media`. */
export interface MediaCatalogParams {
  page?: number;
  per_page?: number;
  /** Restrict the images on each row to one kind. */
  kind?: MediaKind;
}

/** Parameters for `GET /v1/firearms/{id}/media`. */
export interface ListFirearmMediaParams {
  kind?: MediaItemKind;
  /** Only the assets whose `rights.republish` is this value; `free` is what may be posted with no credit line. */
  republish?: MediaRepublish;
}

/** Parameters for `GET /v1/firearms/{id}/media/{selector}` as metadata. */
export interface GetFirearmMediaParams {
  /** Pre-rendered derivative; falls back to the original when absent. */
  size?: 'full' | 'display' | 'thumb';
  /**
   * The largest file you can take, in bytes. Without `size`, the API serves the
   * largest of `full`, `display` and `thumb` at most this big and answers 400
   * (naming the smallest size) when none is. With `size`, that size must fit.
   */
  max_bytes?: number;
  /** Silhouettes only: inject a stroke so line art reads on every background. */
  stroke_width?: number;
  /** Silhouettes only: a CSS colour the browser understands. */
  stroke_color?: string;
  /**
   * SVG assets only: a PNG copy, `size` pixels wide (full 2400, display 1200,
   * thumb 400), for platforms that refuse SVG. A raster asset answers 400.
   */
  as?: 'png';
  /** With `as: 'png'`: the ground under the drawing. White by default. */
  background?: 'white' | 'transparent';
}

/** `GET /v1/firearms/{id}/summary`: a post-ready paragraph built from the record by template. */
export interface FirearmSummary {
  id: string;
  style: 'post';
  locale: 'en' | 'fr' | 'de';
  /** The paragraph, without hashtags. Each sentence is one recorded fact. */
  text: string;
  /** Up to five, each with its `#`. */
  hashtags: string[];
  /** The record's page on the site. */
  url: string;
  /** The values the text was built from. Capacity, weight and length are null below the plan that shows them. */
  facts: {
    name: string;
    maker: string | null;
    year: number | null;
    calibre: string | null;
    otherCalibres: number;
    action: string | null;
    capacity: number | null;
    weightEmptyG: number | null;
    overallLengthMm: number | null;
    category: string | null;
  };
}

/** Parameters for `GET /v1/firearms/{id}/summary`. */
export interface FirearmSummaryParams {
  style?: 'post';
  locale?: 'en' | 'fr' | 'de';
}

/** `GET /v1/firearms/{id}/images/{imageId}?format=datauri`. */
export interface ImageAsset {
  id: string;
  imageId: number;
  variant: 'original' | 'display' | 'thumb';
  format: 'datauri';
  mimeType: string;
  dataUri: string;
}

/** Parameters for `GET /v1/firearms/{id}/images/{imageId}`. */
export interface ImageAssetParams {
  variant?: 'original' | 'display' | 'thumb';
}

/** A near miss offered alongside a resolution. */
export interface ResolveAlternative {
  firearmId: string;
  name: string;
  manufacturerName: string | null;
  match: string;
  matchedAlias: string | null;
  score: number;
}

/** `GET /v1/firearms/resolve?q=` and each row of the batch form. */
export interface ResolveResult {
  query: string;
  /** `resolved`, `ambiguous` or `unresolved`. */
  status: string;
  firearmId: string | null;
  /** The catalogued name of the resolved record, whatever name the query used. Null unless resolved. */
  name: string | null;
  manufacturerName: string | null;
  match: string | null;
  /** The catalogued spelling that matched, such as another name the firearm is known by. Null unless resolved. */
  matchedAlias: string | null;
  score: number;
  matchedTokens: string[];
  unresolvedTokens: string[];
  alternatives: ResolveAlternative[];
  /**
   * Set when the query names something the catalog deliberately does not hold as a firearm: an unfinished
   * frame or receiver, an upper assembly, another part, or a work tool. `status` stays `not_found`.
   */
  nonFirearm?: NonFirearmMatch | null;
}

/** What a query named that the catalog knows as a part or a work tool rather than a firearm. */
export interface NonFirearmMatch {
  /** The id of the part or tool record. */
  id: string;
  name: string;
  kind: 'frame' | 'part' | 'receiver' | 'tool' | 'upper';
}

/** `POST /v1/firearms/resolve`. */
export interface ResolveManyResult {
  results: ResolveResult[];
}

/** A banner the website shows (`GET /v1/notices`). */
export interface SiteNotice {
  id: string;
  label: string;
  highlight: string;
  detail?: string;
  variant: NoticeVariant;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  priority?: number;
  startsAt?: string | null;
  endsAt?: string | null;
}
