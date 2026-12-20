/**
 * `gunspec_firearm_image`: one picture of a firearm as base64 bytes, small
 * enough for the caller to hand on.
 *
 * Built for agent workflows that post a firearm somewhere: the Buun Group
 * gateway passes `data` and `mimeType` straight to a social tool's upload. A
 * render or photograph only, never the SVG silhouette, because social platforms
 * do not take SVG.
 *
 * @module
 */

import { BadRequestError, NotFoundError } from '../../core/errors';
import type { FirearmMedia, MediaRights } from '../../types';
import { defineWorkflow } from '../types';
import { isPictureType, mediaTypeOf, pictureSize, toBase64, type PictureType } from './image-bytes';

/** The largest picture the tool returns, decoded: what the gateway can pass on in one MCP result. */
export const FIREARM_IMAGE_MAX_BYTES = 350_000;

type PictureKind = 'render' | 'photo';

/** What the tool returns. An object, so an MCP server gives it as `structuredContent`. */
export interface FirearmImage {
  firearmId: string;
  imageId: number;
  kind: PictureKind;
  mimeType: PictureType;
  width: number | null;
  height: number | null;
  /** The decoded size of `data`, in bytes. */
  bytes: number;
  /** Standard base64, no `data:` prefix. */
  data: string;
  alt: string | null;
  credit: { author: string | null; source: string | null; sourceUrl: string | null; license: string | null };
  /**
   * Whether the picture may be posted: `republish` is `free` (no credit line
   * needed), `with_credit` (show `credit` beside it) or `no`. Null from an API
   * that predates the field.
   */
  rights: MediaRights | null;
}

/** A render or photograph with bytes behind it: a row id, and a raster type or none stated. */
function isPicture(item: FirearmMedia, kind: PictureKind): item is FirearmMedia & { id: number } {
  return item.kind === kind && item.id !== null && (item.mimeType === null || isPictureType(item.mimeType));
}

/** Whether the bytes came through the API's own media route rather than a redirect to where they are hosted. */
const servedByApi = (url: string): boolean => url.includes('/v1/firearms/');

export const firearmImage = defineWorkflow<{ id: string; kind?: PictureKind; maxBytes?: number }>({
  name: 'gunspec_firearm_image',
  title: 'Get a firearm picture',
  description:
    'Workflow. Returns one picture of a firearm as base64 bytes, ready to attach to a post or upload elsewhere. Picks the firearm\'s first render (or photograph, with `kind: "photo"`), falling back to the other kind when it has none, then the largest stored size whose decoded bytes are at most `maxBytes`. The response contains `data` (base64 with no `data:` prefix), `mimeType` (PNG, JPEG or WebP, never SVG), `width`, `height`, `bytes`, `alt`, the `credit` (author, source, sourceUrl, licence) and `rights`. Post the picture without a credit line only when `rights.republish` is `free`; show the credit beside it when it is `with_credit`; do not post it when it is `no`. Fails with a clear message when the firearm has no render or photograph, or when no size fits. Use `gunspec_firearm_media` instead to list URLs without moving bytes.',
  tier: 'builder',
  example: { id: 'glock-g19' },
  prompts: ['Get me a picture of the Glock G19 I can attach to a post.'],
  readOnly: true,
  steps: [{ call: 'firearms.listMedia' }, { call: 'firearms.downloadMedia' }],
  /* The listing, the picture, and once more for the thumbnail when an API that
     predates `max_bytes` serves a size over the limit. */
  maxCalls: 3,
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'string', description: 'The firearm slug, e.g. as returned by a list or search tool.' },
      kind: {
        type: 'string',
        description: 'Which picture to prefer. Falls back to the other kind when the firearm has none of this one.',
        enum: ['render', 'photo'],
        default: 'render',
      },
      maxBytes: {
        type: 'integer',
        description: 'The largest decoded picture to return, in bytes. The largest stored size at most this big is chosen.',
        minimum: 1,
        maximum: FIREARM_IMAGE_MAX_BYTES,
        default: FIREARM_IMAGE_MAX_BYTES,
      },
    },
    required: ['id'],
    additionalProperties: false,
  },
  execute: async (client, { id, kind = 'render', maxBytes = FIREARM_IMAGE_MAX_BYTES }): Promise<FirearmImage> => {
    const limit = Math.min(Math.max(1, Math.floor(maxBytes)), FIREARM_IMAGE_MAX_BYTES);
    const listing = await client.firearms.listMedia(id);
    const other: PictureKind = kind === 'render' ? 'photo' : 'render';
    const picture = listing.data.find((item) => isPicture(item, kind)) ?? listing.data.find((item) => isPicture(item, other));
    if (!picture) {
      throw new NotFoundError('NOT_FOUND', `${id} has no render or photograph to send.`, listing.requestId, listing.headers);
    }

    let file = await client.firearms.downloadMedia(id, picture.id, { max_bytes: limit });
    /* An API that predates `max_bytes` serves the display size whatever its weight. */
    if (file.body.length > limit && servedByApi(file.url)) {
      file = await client.firearms.downloadMedia(id, picture.id, { size: 'thumb', max_bytes: limit });
    }
    if (file.body.length > limit) {
      throw new BadRequestError(
        'VALIDATION_ERROR',
        `The ${picture.kind} of ${id} is ${file.body.length} bytes and no smaller size is stored; maxBytes is ${limit}.`,
        file.requestId,
        file.headers,
        { details: { maxBytes: limit, smallestBytes: file.body.length } },
      );
    }

    const mimeType = mediaTypeOf(file.contentType);
    if (!isPictureType(mimeType)) {
      throw new NotFoundError('NOT_FOUND', `The ${picture.kind} of ${id} is not a PNG, JPEG or WebP picture.`, file.requestId, file.headers);
    }
    const size = pictureSize(file.body, mimeType);
    return {
      firearmId: id,
      imageId: picture.id,
      kind: picture.kind as PictureKind,
      mimeType,
      width: size?.width ?? picture.width,
      height: size?.height ?? picture.height,
      bytes: file.body.length,
      data: toBase64(file.body),
      alt: picture.alt,
      credit: {
        author: picture.credit.author,
        source: picture.credit.source,
        sourceUrl: picture.credit.sourceUrl ?? null,
        license: picture.credit.license,
      },
      rights: picture.rights ?? null,
    };
  },
});
