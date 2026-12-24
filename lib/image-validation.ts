import path from 'path';

export const ALLOWED_IMAGE_FORMATS = ['jpeg', 'png', 'webp'] as const;
export type AllowedImageFormat = (typeof ALLOWED_IMAGE_FORMATS)[number];

/**
 * 5 MiB per decoded image protects server memory/JSON limits while supporting
 * high-resolution product and course photos uploaded via browser FileReader.
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_IMAGE_COUNT = 10;

const DATA_HEADER_RE = /^data:([^;,]+);base64$/i;
const BASE64_BODY_RE = /^[A-Za-z0-9+/]+$/;

const MIME_TO_FORMAT: Record<string, AllowedImageFormat> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const FORMAT_TO_MIME: Record<AllowedImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const EXT_TO_FORMAT: Record<string, AllowedImageFormat> = {
  '.jpg': 'jpeg',
  '.jpeg': 'jpeg',
  '.png': 'png',
  '.webp': 'webp',
};

export class UploadValidationError extends Error {
  readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = 'UploadValidationError';
  }
}

export interface ValidatedImageAsset {
  format: AllowedImageFormat;
  mimeType: string;
  byteLength: number;
  normalizedDataUrl: string;
}

export interface ValidateImageOptions {
  filename?: string;
  declaredMimeType?: string;
  maxBytes?: number;
}

function isPrivateOrReservedIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) {
    return false;
  }
  const octets = parts.map((p) => Number.parseInt(p, 10));
  if (octets.some((o) => o < 0 || o > 255)) {
    return true;
  }
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

function looksLikeRemoteOrPathInput(trimmed: string): boolean {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^data:/i.test(trimmed)) {
    return true;
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return true;
  }
  return /^[a-zA-Z]:[\\/]/.test(trimmed);
}

/**
 * Remote image URLs are disabled in this application because all admin uploads
 * arrive as browser-read base64 data URLs. Rejects loopback, private, link-local,
 * metadata, credentialed, and arbitrary external URLs explicitly.
 */
function assertNotUnsafeRemoteUrl(trimmed: string): void {
  if (!looksLikeRemoteOrPathInput(trimmed)) {
    return;
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UploadValidationError(
      'Invalid image payload: only JPEG, PNG, and WebP file uploads are accepted'
    );
  }

  if (parsed.username || parsed.password) {
    throw new UploadValidationError('Remote URLs with embedded credentials are not allowed');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    isPrivateOrReservedIpv4(host)
  ) {
    throw new UploadValidationError(
      'Unsafe internal, loopback, or metadata image URLs are rejected'
    );
  }

  throw new UploadValidationError(
    'Remote image URLs are not supported; upload JPEG, PNG, or WebP files instead'
  );
}

/**
 * Detects raster image format strictly from binary magic bytes and structural headers.
 */
export function detectRasterImageFormat(bytes: Buffer): AllowedImageFormat | null {
  if (bytes.length < 12) {
    return null;
  }

  // Reject SVG / XML / HTML text payloads even if disguised
  const headText = bytes.subarray(0, Math.min(bytes.length, 512)).toString('utf8').toLowerCase();
  if (
    headText.includes('<svg') ||
    headText.includes('<?xml') ||
    headText.includes('<html') ||
    headText.includes('<script')
  ) {
    return null;
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR chunk header at bytes 12..15
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    bytes.subarray(12, 16).toString('ascii') === 'IHDR'
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF followed by a valid JPEG marker byte (E0..EF, DB, C0, C2, etc.)
  if (
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff &&
    bytes[3] >= 0xc0
  ) {
    return 'jpeg';
  }

  // WebP: RIFF <4-byte size> WEBP
  if (
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  return null;
}

/**
 * Validates a single base64 raster image data URL against declared MIME type,
 * optional filename extension, base64 structure, size bounds, and magic bytes.
 */
export function validateImageUpload(
  input: unknown,
  options?: ValidateImageOptions
): ValidatedImageAsset {
  if (typeof input !== 'string') {
    throw new UploadValidationError('Image payload must be a base64 data URL string');
  }

  const trimmed = input.trim();
  if (!trimmed) {
    throw new UploadValidationError('Image payload cannot be empty');
  }

  assertNotUnsafeRemoteUrl(trimmed);

  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1 || commaIdx > 100) {
    throw new UploadValidationError(
      'Invalid image format. Only base64 JPEG, PNG, and WebP data URLs are supported'
    );
  }

  const headerMatch = DATA_HEADER_RE.exec(trimmed.slice(0, commaIdx));
  if (!headerMatch) {
    throw new UploadValidationError(
      'Invalid image format. Only base64 JPEG, PNG, and WebP data URLs are supported'
    );
  }

  const rawMime = headerMatch[1].trim().toLowerCase();
  const base64Payload = trimmed.slice(commaIdx + 1);

  if (rawMime === 'image/svg+xml') {
    throw new UploadValidationError('SVG images are not allowed');
  }

  const declaredFormat = MIME_TO_FORMAT[rawMime];
  if (!declaredFormat) {
    throw new UploadValidationError(
      'Unsupported image MIME type. Allowed formats: JPEG, PNG, WebP'
    );
  }

  if (options?.declaredMimeType !== undefined) {
    const normalizedExtraMime = options.declaredMimeType.trim().toLowerCase();
    const extraFormat = MIME_TO_FORMAT[normalizedExtraMime];
    if (!extraFormat || extraFormat !== declaredFormat) {
      throw new UploadValidationError('Declared MIME type does not match uploaded image');
    }
  }

  if (base64Payload.length === 0 || base64Payload.length % 4 !== 0) {
    throw new UploadValidationError('Malformed base64 image data');
  }

  const maxBytes = options?.maxBytes ?? MAX_IMAGE_BYTES;
  // Upper-bound decoded byte length before regex scanning or buffer allocation
  const padding = base64Payload.endsWith('==') ? 2 : base64Payload.endsWith('=') ? 1 : 0;
  const estimatedBytes = (base64Payload.length * 3) / 4 - padding;
  if (estimatedBytes <= 0) {
    throw new UploadValidationError('Image file cannot be empty');
  }
  if (estimatedBytes > maxBytes) {
    throw new UploadValidationError(
      `Image exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MB`
    );
  }

  const unpadded = padding > 0 ? base64Payload.slice(0, -padding) : base64Payload;
  if (!unpadded || !BASE64_BODY_RE.test(unpadded)) {
    throw new UploadValidationError('Malformed base64 image data');
  }

  const decoded = Buffer.from(base64Payload, 'base64');
  if (decoded.length === 0) {
    throw new UploadValidationError('Image file cannot be empty');
  }
  if (decoded.length > maxBytes) {
    throw new UploadValidationError(
      `Image exceeds maximum allowed size of ${Math.floor(maxBytes / (1024 * 1024))} MB`
    );
  }

  const detectedFormat = detectRasterImageFormat(decoded);
  if (!detectedFormat) {
    throw new UploadValidationError(
      'Invalid or corrupted image file signature. Only valid JPEG, PNG, and WebP files are allowed'
    );
  }

  if (detectedFormat !== declaredFormat) {
    throw new UploadValidationError(
      `Image content (${detectedFormat}) does not match declared MIME type (${rawMime})`
    );
  }

  if (options?.filename !== undefined) {
    const ext = path.extname(options.filename.trim().toLowerCase());
    const extFormat = EXT_TO_FORMAT[ext];
    if (!ext || !extFormat || extFormat !== detectedFormat) {
      throw new UploadValidationError(
        'Image filename extension is unsupported or does not match image content'
      );
    }
  }

  const canonicalMime = FORMAT_TO_MIME[detectedFormat];
  return {
    format: detectedFormat,
    mimeType: canonicalMime,
    byteLength: decoded.length,
    normalizedDataUrl: `data:${canonicalMime};base64,${base64Payload}`,
  };
}

/**
 * Validates an array of uploaded images against count, per-file size, total size,
 * MIME consistency, and magic-byte rules. Rejects the entire batch if any entry is invalid.
 */
export function validateImageUploadBatch(
  images: unknown,
  options?: { maxCount?: number; maxBytesPerFile?: number; maxTotalBytes?: number }
): ValidatedImageAsset[] {
  if (images === undefined) {
    return [];
  }
  if (!Array.isArray(images)) {
    throw new UploadValidationError('images must be an array');
  }

  const maxCount = options?.maxCount ?? MAX_IMAGE_COUNT;
  if (images.length > maxCount) {
    throw new UploadValidationError(`images cannot contain more than ${maxCount} items`);
  }

  const maxTotalBytes = options?.maxTotalBytes ?? MAX_TOTAL_IMAGE_BYTES;
  const maxBytesPerFile = options?.maxBytesPerFile ?? MAX_IMAGE_BYTES;

  const validated: ValidatedImageAsset[] = [];
  let totalBytes = 0;

  for (const item of images) {
    const asset = validateImageUpload(item, { maxBytes: maxBytesPerFile });
    totalBytes += asset.byteLength;
    if (totalBytes > maxTotalBytes) {
      throw new UploadValidationError(
        `Combined image uploads exceed maximum total size of ${Math.floor(maxTotalBytes / (1024 * 1024))} MB`
      );
    }
    validated.push(asset);
  }

  return validated;
}
