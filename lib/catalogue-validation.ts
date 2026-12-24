import {
  PricingValidationError,
  resolveCoursePrice,
  resolveProductPrice,
  rupeesToPaise,
} from './pricing';

import {
  MAX_IMAGE_COUNT,
  validateImageUpload,
  validateImageUploadBatch,
  UploadValidationError,
} from './image-validation';
import { extractCloudinaryPublicId } from './cloudinary';

export const MAX_CATALOG_IMAGES = MAX_IMAGE_COUNT;
export const MAX_CATALOG_FIELDS = 20;
export const MAX_COURSE_BULLETS = 50;

export type CatalogUpdateImageSlot =
  | { kind: 'retained'; url: string }
  | { kind: 'upload'; dataUrl: string };

export interface ValidatedProductFields {
  name: string;
  description: string;
  deliveryInfo: string;
  onSale: 'Yes' | 'No';
  price: number;
  priceDrop: number;
  fields: string[];
}

export interface ValidatedProductInput extends ValidatedProductFields {
  images: string[];
}

export interface ValidatedProductUpdateInput extends ValidatedProductFields {
  imageSlots: CatalogUpdateImageSlot[];
  uploadDataUrls: string[];
}

export interface ValidatedCourseFields {
  title: string;
  description: string;
  bulletPoints: string[];
  originalPrice: number;
  discountedPrice: number;
  fields: string[];
}

export interface ValidatedCourseInput extends ValidatedCourseFields {
  images: string[];
}

export interface ValidatedCourseUpdateInput extends ValidatedCourseFields {
  imageSlots: CatalogUpdateImageSlot[];
  uploadDataUrls: string[];
}

export type CatalogArchiveActionResult =
  | { isAction: false }
  | { isAction: true; ok: true; action: 'archive' | 'restore' }
  | { isAction: true; ok: false; error: string };

type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string };

function parseRequiredText(
  value: unknown,
  label: string,
  minLength: number,
  maxLength: number
): ValidationResult<string> {
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length < minLength) {
    return { ok: false, error: `${label} must be at least ${minLength} characters` };
  }
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label} cannot exceed ${maxLength} characters` };
  }
  return { ok: true, data: trimmed };
}

function parseOptionalText(
  value: unknown,
  label: string,
  maxLength: number
): ValidationResult<string> {
  if (value === undefined) {
    return { ok: true, data: '' };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    return { ok: false, error: `${label} cannot exceed ${maxLength} characters` };
  }
  return { ok: true, data: trimmed };
}

function parseNumberInput(value: unknown, label: string): ValidationResult<number> {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { ok: false, error: `${label} must be a finite number` };
    }
    return { ok: true, data: value };
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return { ok: false, error: `${label} is required` };
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return { ok: false, error: `${label} must be a valid number` };
    }
    return { ok: true, data: parsed };
  }
  return { ok: false, error: `${label} must be a valid number` };
}

function parseStringArray(
  value: unknown,
  label: string,
  options: { maxItems: number; maxItemLength: number; dropEmpty: boolean }
): ValidationResult<string[]> {
  if (value === undefined) {
    return { ok: true, data: [] };
  }
  if (!Array.isArray(value)) {
    return { ok: false, error: `${label} must be an array` };
  }
  if (value.length > options.maxItems) {
    return { ok: false, error: `${label} cannot contain more than ${options.maxItems} items` };
  }

  const normalized: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return { ok: false, error: `All ${label} entries must be strings` };
    }
    const trimmed = item.trim();
    if (!trimmed) {
      if (!options.dropEmpty) {
        return { ok: false, error: `${label} entries cannot be empty` };
      }
      continue;
    }
    if (trimmed.length > options.maxItemLength) {
      return {
        ok: false,
        error: `Each ${label} entry cannot exceed ${options.maxItemLength} characters`,
      };
    }
    normalized.push(trimmed);
  }

  return { ok: true, data: normalized };
}

function parseProductCoreFields(
  body: Record<string, unknown>
): ValidationResult<ValidatedProductFields> {
  const nameRes = parseRequiredText(body.name, 'Product name', 2, 200);
  if (!nameRes.ok) return nameRes;

  const descRes = parseOptionalText(body.description, 'Description', 5000);
  if (!descRes.ok) return descRes;

  const deliveryRes = parseOptionalText(body.deliveryInfo, 'Delivery info', 1000);
  if (!deliveryRes.ok) return deliveryRes;

  let onSale: 'Yes' | 'No' = 'No';
  if (body.onSale !== undefined) {
    if (body.onSale !== 'Yes' && body.onSale !== 'No') {
      return { ok: false, error: 'onSale must be "Yes" or "No"' };
    }
    onSale = body.onSale;
  }

  const priceRes = parseNumberInput(body.price, 'Product price');
  if (!priceRes.ok) return priceRes;

  try {
    rupeesToPaise(priceRes.data, 'Product price', 'INVALID_PRODUCT_PRICING');
  } catch (err) {
    if (err instanceof PricingValidationError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }

  let priceDrop = 0;
  if (onSale === 'Yes') {
    const dropRes = parseNumberInput(body.priceDrop, 'Product sale price (priceDrop)');
    if (!dropRes.ok) return dropRes;

    try {
      const resolved = resolveProductPrice({
        onSale: 'Yes',
        price: priceRes.data,
        priceDrop: dropRes.data,
      });
      if (resolved.amountRupees > priceRes.data) {
        return {
          ok: false,
          error: 'Discounted price (priceDrop) cannot exceed regular product price',
        };
      }
      priceDrop = resolved.amountRupees;
    } catch (err) {
      if (err instanceof PricingValidationError) {
        return { ok: false, error: err.message };
      }
      throw err;
    }
  } else if (body.priceDrop !== undefined) {
    const dropRes = parseNumberInput(body.priceDrop, 'Product priceDrop');
    if (!dropRes.ok) return dropRes;
    if (dropRes.data < 0 || dropRes.data > priceRes.data) {
      return {
        ok: false,
        error: 'Product priceDrop must be between 0 and product price',
      };
    }
    priceDrop = dropRes.data;
  }

  const fieldsRes = parseStringArray(body.fields, 'fields', {
    maxItems: MAX_CATALOG_FIELDS,
    maxItemLength: 100,
    dropEmpty: true,
  });
  if (!fieldsRes.ok) return fieldsRes;

  return {
    ok: true,
    data: {
      name: nameRes.data,
      description: descRes.data,
      deliveryInfo: deliveryRes.data,
      onSale,
      price: priceRes.data,
      priceDrop,
      fields: fieldsRes.data,
    },
  };
}

/**
 * Validates and normalizes product creation payloads using authoritative pricing rules.
 */
export function validateProductCreatePayload(
  body: Record<string, unknown>
): ValidationResult<ValidatedProductInput> {
  const fieldsResult = parseProductCoreFields(body);
  if (!fieldsResult.ok) return fieldsResult;

  let validatedImages: string[];
  try {
    validatedImages = validateImageUploadBatch(body.images).map(
      (asset) => asset.normalizedDataUrl
    );
  } catch (err) {
    if (err instanceof UploadValidationError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }

  return {
    ok: true,
    data: {
      ...fieldsResult.data,
      images: validatedImages,
    },
  };
}

function parseCourseCoreFields(
  body: Record<string, unknown>
): ValidationResult<ValidatedCourseFields> {
  const titleRes = parseRequiredText(body.title, 'Course title', 2, 200);
  if (!titleRes.ok) return titleRes;

  const descRes = parseRequiredText(body.description, 'Description', 2, 10000);
  if (!descRes.ok) return descRes;

  const bulletsRes = parseStringArray(body.bulletPoints, 'bulletPoints', {
    maxItems: MAX_COURSE_BULLETS,
    maxItemLength: 500,
    dropEmpty: true,
  });
  if (!bulletsRes.ok) return bulletsRes;

  const origRes = parseNumberInput(body.originalPrice, 'Course originalPrice');
  if (!origRes.ok) return origRes;

  const discRes = parseNumberInput(body.discountedPrice, 'Course discountedPrice');
  if (!discRes.ok) return discRes;

  try {
    const resolved = resolveCoursePrice({
      originalPrice: origRes.data,
      discountedPrice: discRes.data,
    });
    const fieldsRes = parseStringArray(body.fields, 'fields', {
      maxItems: MAX_CATALOG_FIELDS,
      maxItemLength: 100,
      dropEmpty: true,
    });
    if (!fieldsRes.ok) return fieldsRes;

    return {
      ok: true,
      data: {
        title: titleRes.data,
        description: descRes.data,
        bulletPoints: bulletsRes.data,
        originalPrice: resolved.originalPriceRupees,
        discountedPrice: resolved.amountRupees,
        fields: fieldsRes.data,
      },
    };
  } catch (err) {
    if (err instanceof PricingValidationError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }
}

/**
 * Validates and normalizes course creation payloads using authoritative course pricing rules.
 */
export function validateCourseCreatePayload(
  body: Record<string, unknown>
): ValidationResult<ValidatedCourseInput> {
  const fieldsResult = parseCourseCoreFields(body);
  if (!fieldsResult.ok) return fieldsResult;

  let validatedImages: string[];
  try {
    validatedImages = validateImageUploadBatch(body.images).map(
      (asset) => asset.normalizedDataUrl
    );
  } catch (err) {
    if (err instanceof UploadValidationError) {
      return { ok: false, error: err.message };
    }
    throw err;
  }

  return {
    ok: true,
    data: {
      ...fieldsResult.data,
      images: validatedImages,
    },
  };
}

/**
 * Parses an explicit archive/restore action payload cleanly.
 */
export function parseCatalogArchiveAction(
  body: Record<string, unknown>
): CatalogArchiveActionResult {
  if (!('action' in body) || body.action === undefined) {
    return { isAction: false };
  }

  if (body.action !== 'archive' && body.action !== 'restore') {
    return {
      isAction: true,
      ok: false,
      error: 'Unsupported action. Expected "archive" or "restore"',
    };
  }

  const keys = Object.keys(body).filter((key) => body[key] !== undefined);
  if (keys.length > 1) {
    return {
      isAction: true,
      ok: false,
      error: 'Archive and restore requests cannot be combined with other fields',
    };
  }

  return {
    isAction: true,
    ok: true,
    action: body.action,
  };
}

/**
 * Validates mixed retained Cloudinary URLs (strictly owned by this record) and newly
 * uploaded data-URI images on catalogue item updates.
 */
export function validateCatalogUpdateImages(
  rawImages: unknown,
  existingOwnedUrls: string[],
  expectedCloudName?: string | null
): ValidationResult<{
  imageSlots: CatalogUpdateImageSlot[];
  uploadDataUrls: string[];
}> {
  if (rawImages === undefined) {
    const ownedSlots: CatalogUpdateImageSlot[] = existingOwnedUrls.map((url) => ({
      kind: 'retained',
      url,
    }));
    return { ok: true, data: { imageSlots: ownedSlots, uploadDataUrls: [] } };
  }

  if (!Array.isArray(rawImages)) {
    return { ok: false, error: 'images must be an array' };
  }

  if (rawImages.length > MAX_CATALOG_IMAGES) {
    return {
      ok: false,
      error: `Cannot attach more than ${MAX_CATALOG_IMAGES} images per item`,
    };
  }

  const ownedUrlSet = new Set(
    existingOwnedUrls
      .filter((u): u is string => typeof u === 'string')
      .map((u) => u.trim())
  );

  const imageSlots: CatalogUpdateImageSlot[] = [];
  const uploadDataUrls: string[] = [];

  for (const item of rawImages) {
    if (typeof item !== 'string' || !item.trim()) {
      return { ok: false, error: 'Each image entry must be a non-empty string' };
    }

    const trimmed = item.trim();
    if (/^data:/i.test(trimmed)) {
      try {
        const validated = validateImageUpload(trimmed);
        imageSlots.push({ kind: 'upload', dataUrl: validated.normalizedDataUrl });
        uploadDataUrls.push(validated.normalizedDataUrl);
      } catch (err) {
        if (err instanceof UploadValidationError) {
          return { ok: false, error: err.message };
        }
        throw err;
      }
      continue;
    }

    if (!ownedUrlSet.has(trimmed)) {
      return {
        ok: false,
        error: 'Retained image URLs must belong to the existing item',
      };
    }

    if (!extractCloudinaryPublicId(trimmed, expectedCloudName)) {
      return {
        ok: false,
        error: 'Retained image URL must be a valid Cloudinary asset URL',
      };
    }

    imageSlots.push({ kind: 'retained', url: trimmed });
  }

  return { ok: true, data: { imageSlots, uploadDataUrls } };
}

export function validateProductFieldsForUpdate(
  body: Record<string, unknown>
): ValidationResult<ValidatedProductFields> {
  return parseProductCoreFields(body);
}

export function validateCourseFieldsForUpdate(
  body: Record<string, unknown>
): ValidationResult<ValidatedCourseFields> {
  return parseCourseCoreFields(body);
}
