import { describe, it, expect } from 'vitest';
import { isPictureType, mediaTypeOf, pictureSize, toBase64 } from '../../src/tools/workflows/image-bytes';

/* Headers only: the size is in the first bytes of each format, so a file cut
   after them is enough to hold the reader to it. */
const PNG_1536x1024 = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x04, 0x00,
]);
/* APP0 first, as a camera file has it, then the baseline frame: 300 high, 600 wide. */
const JPEG_600x300 = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x02, 0x58, 0x03,
]);
const riff = (chunk: string, payload: number[]) =>
  Uint8Array.from([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...`WEBP${chunk}`].map((c) => c.charCodeAt(0)), payload));
/* Extended (transparency, as every render has): 24-bit width-1 and height-1 at 24 and 27. */
const WEBP_VP8X_1536x1024 = riff('VP8X', [0x0a, 0, 0, 0, 0x10, 0, 0, 0, 0xff, 0x05, 0x00, 0xff, 0x03, 0x00]);
/* Lossless: 14-bit width-1 then height-1, packed little-endian after the 0x2f signature. 400 x 267. */
const WEBP_VP8L_400x267 = riff('VP8L', [0, 0, 0, 0, 0x2f, 0x8f, 0x81, 0x42, 0x00, 0, 0, 0, 0, 0]);
/* Lossy: the key frame's 14-bit width and height after the 9d 01 2a start code. */
const WEBP_VP8_640x480 = riff('VP8 ', [0, 0, 0, 0, 0, 0, 0, 0x9d, 0x01, 0x2a, 0x80, 0x02, 0xe0, 0x01]);

describe('pictureSize', () => {
  it('reads a PNG, a JPEG and the three kinds of WebP', () => {
    expect(pictureSize(PNG_1536x1024, 'image/png')).toEqual({ width: 1536, height: 1024 });
    expect(pictureSize(JPEG_600x300, 'image/jpeg')).toEqual({ width: 600, height: 300 });
    expect(pictureSize(WEBP_VP8X_1536x1024, 'image/webp')).toEqual({ width: 1536, height: 1024 });
    expect(pictureSize(WEBP_VP8L_400x267, 'image/webp')).toEqual({ width: 400, height: 267 });
    expect(pictureSize(WEBP_VP8_640x480, 'image/webp')).toEqual({ width: 640, height: 480 });
  });

  it('answers null for bytes that are not the type they claim', () => {
    expect(pictureSize(JPEG_600x300, 'image/png')).toBeNull();
    expect(pictureSize(PNG_1536x1024, 'image/webp')).toBeNull();
    expect(pictureSize(new Uint8Array(3), 'image/jpeg')).toBeNull();
  });
});

describe('picture types', () => {
  it('takes PNG, JPEG and WebP and never SVG', () => {
    expect(['image/png', 'image/jpeg', 'image/webp'].every(isPictureType)).toBe(true);
    expect(isPictureType('image/svg+xml')).toBe(false);
    expect(isPictureType(null)).toBe(false);
  });

  it('reads the media type out of a Content-Type header', () => {
    expect(mediaTypeOf('image/WebP; charset=binary')).toBe('image/webp');
    expect(mediaTypeOf(null)).toBeNull();
  });
});

describe('toBase64', () => {
  it('encodes a file larger than one slice exactly as a single pass would', () => {
    const bytes = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
  });
});
