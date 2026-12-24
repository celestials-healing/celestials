import crypto from 'crypto';
import { v2 as cloudinary } from 'cloudinary';
import {
  validateImageUpload,
  UploadValidationError,
} from './image-validation';

export type AllowedCloudinaryFolder = 'products' | 'courses' | 'services';

export interface UploadedCloudinaryAsset {
  secureUrl: string;
  publicId: string;
}

export interface CloudinaryUploaderDeps {
  getConfig: () => {
    cloudName: string | null;
    apiKey: string | null;
    apiSecret: string | null;
  };
  uploadAsset: (
    dataUrl: string,
    options: {
      folder: AllowedCloudinaryFolder;
      public_id: string;
      resource_type: 'image';
      allowed_formats: string[];
      use_filename: false;
      unique_filename: false;
      overwrite: false;
    }
  ) => Promise<{ secure_url?: string; public_id?: string }>;
  destroyAsset: (publicId: string) => Promise<void>;
}

export class CloudinaryUploadError extends Error {
  readonly status = 502;

  constructor(message = 'Image upload service failed') {
    super(message);
    this.name = 'CloudinaryUploadError';
  }
}

function getCloudinaryCredentials() {
  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim() || null,
    apiKey: process.env.CLOUDINARY_API_KEY?.trim() || null,
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim() || null,
  };
}

function ensureConfigured(deps: CloudinaryUploaderDeps): void {
  const { cloudName, apiKey, apiSecret } = deps.getConfig();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new CloudinaryUploadError('Image upload service is not configured');
  }

  if (deps.getConfig === getCloudinaryCredentials) {
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }
}

const defaultDeps: CloudinaryUploaderDeps = {
  getConfig: getCloudinaryCredentials,
  uploadAsset: async (dataUrl, options) => {
    return cloudinary.uploader.upload(dataUrl, options);
  },
  destroyAsset: async (publicId) => {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  },
};

function normalizeFolder(folder?: string): AllowedCloudinaryFolder {
  if (!folder || folder === 'products') return 'products';
  if (folder === 'courses') return 'courses';
  if (folder === 'services') return 'services';
  throw new UploadValidationError('Unsupported upload folder');
}

/**
 * Validates and uploads a single image to Cloudinary with a server-generated UUID
 * identifier and strict raster format restrictions.
 */
export async function uploadValidatedImageToCloudinary(
  file: unknown,
  options?: { folder?: AllowedCloudinaryFolder; deps?: Partial<CloudinaryUploaderDeps> }
): Promise<UploadedCloudinaryAsset> {
  // Always validate image format, magic bytes, size, and non-URL origin inside the utility itself
  const validated = validateImageUpload(file);
  const folder = normalizeFolder(options?.folder);
  const deps: CloudinaryUploaderDeps = { ...defaultDeps, ...options?.deps };

  ensureConfigured(deps);

  const generatedPublicId = crypto.randomUUID();

  try {
    const uploadResponse = await deps.uploadAsset(validated.normalizedDataUrl, {
      folder,
      public_id: generatedPublicId,
      resource_type: 'image',
      allowed_formats: ['jpg', 'png', 'webp'],
      use_filename: false,
      unique_filename: false,
      overwrite: false,
    });

    if (
      !uploadResponse ||
      typeof uploadResponse.secure_url !== 'string' ||
      !uploadResponse.secure_url.startsWith('https://')
    ) {
      throw new CloudinaryUploadError('Image upload returned an invalid asset URL');
    }

    return {
      secureUrl: uploadResponse.secure_url,
      publicId:
        typeof uploadResponse.public_id === 'string' && uploadResponse.public_id.trim()
          ? uploadResponse.public_id
          : `${folder}/${generatedPublicId}`,
    };
  } catch (err) {
    if (err instanceof UploadValidationError || err instanceof CloudinaryUploadError) {
      throw err;
    }
    console.error('Cloudinary upload failed');
    throw new CloudinaryUploadError('Image upload failed. Please try again.');
  }
}

/**
 * Validates an entire batch before uploading any image, and best-effort cleans up
 * already-uploaded Cloudinary assets if a subsequent upload fails.
 */
export async function uploadImagesToCloudinary(
  files: unknown[],
  options?: { folder?: AllowedCloudinaryFolder; deps?: Partial<CloudinaryUploaderDeps> }
): Promise<UploadedCloudinaryAsset[]> {
  if (files.length === 0) {
    return [];
  }

  // Validate all items up front so an invalid item never triggers partial uploads
  const validatedBatch = files.map((file) => validateImageUpload(file));
  const folder = normalizeFolder(options?.folder);
  const deps: CloudinaryUploaderDeps = { ...defaultDeps, ...options?.deps };

  const uploaded: UploadedCloudinaryAsset[] = [];

  try {
    for (const item of validatedBatch) {
      const asset = await uploadValidatedImageToCloudinary(item.normalizedDataUrl, {
        folder,
        deps,
      });
      uploaded.push(asset);
    }
    return uploaded;
  } catch (err) {
    await destroyCloudinaryAssets(
      uploaded.map((asset) => asset.publicId),
      options?.deps
    );
    throw err;
  }
}

/**
 * Best-effort cleanup of uploaded Cloudinary assets when DB persistence or batch upload fails.
 */
export async function destroyCloudinaryAssets(
  publicIds: string[],
  depOverrides?: Partial<CloudinaryUploaderDeps>
): Promise<void> {
  if (publicIds.length === 0) {
    return;
  }

  const deps: CloudinaryUploaderDeps = { ...defaultDeps, ...depOverrides };
  try {
    ensureConfigured(deps);
  } catch {
    return;
  }

  await Promise.allSettled(
    publicIds.map(async (publicId) => {
      try {
        await deps.destroyAsset(publicId);
      } catch {
        console.error('Failed to clean up Cloudinary asset:', publicId);
      }
    })
  );
}

/**
 * Extracts a validated Cloudinary public_id (e.g. "products/<id>" or "courses/<id>")
 * from a stored https://res.cloudinary.com image upload URL. Returns null if the URL
 * is invalid, belongs to another host/cloud, contains traversal, or uses another folder.
 */
export function extractCloudinaryPublicId(
  rawUrl: unknown,
  expectedCloudName?: string | null
): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname.toLowerCase() !== 'res.cloudinary.com' ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 5) {
    return null;
  }

  const [cloudName, resourceType, deliveryType, ...rest] = segments;
  if (!/^[A-Za-z0-9_-]+$/.test(cloudName)) {
    return null;
  }

  const trimmedExpectedCloud = expectedCloudName?.trim();
  if (trimmedExpectedCloud && cloudName !== trimmedExpectedCloud) {
    return null;
  }

  if (resourceType !== 'image' || deliveryType !== 'upload') {
    return null;
  }

  const pathSegments = /^v\d+$/.test(rest[0] || '') ? rest.slice(1) : rest;
  if (pathSegments.length !== 2) {
    return null;
  }

  const [folder, fileName] = pathSegments;
  if (folder !== 'products' && folder !== 'courses' && folder !== 'services') {
    return null;
  }

  if (
    !fileName ||
    fileName.includes('..') ||
    !/^[A-Za-z0-9._-]+$/.test(fileName)
  ) {
    return null;
  }

  const baseName = fileName.replace(/\.(jpg|jpeg|png|webp)$/i, '');
  if (!baseName || baseName.includes('..') || !/^[A-Za-z0-9_-]+$/.test(baseName)) {
    return null;
  }

  return `${folder}/${baseName}`;
}

export function extractCloudinaryPublicIdsFromUrls(
  urls: unknown,
  expectedCloudName?: string | null
): string[] {
  if (!Array.isArray(urls)) {
    return [];
  }

  const seen = new Set<string>();
  for (const url of urls) {
    const publicId = extractCloudinaryPublicId(url, expectedCloudName);
    if (publicId) {
      seen.add(publicId);
    }
  }
  return Array.from(seen);
}

/**
 * Backward-compatible single-image upload helper enforcing full validation.
 */
export const uploadToCloudinary = async (file: string): Promise<string> => {
  const asset = await uploadValidatedImageToCloudinary(file, { folder: 'products' });
  return asset.secureUrl;
};
