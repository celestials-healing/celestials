import mongoose from 'mongoose';
import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin, type AdminAuthResult } from './auth';
import { enforceCsrfProtection } from './csrf';
import { connectToDatabase } from './mongodb';
import { parsePaginationParams, type PaginationParams } from './pagination';
import { CATALOG_MAX_JSON_BODY_BYTES, parseJsonObjectBody, sanitizeErrorForLog } from './validation';
import { rupeesToPaise, PricingValidationError } from './pricing';
import { MAX_IMAGE_COUNT, UploadValidationError, validateImageUpload } from './image-validation';
import { validateCatalogUpdateImages } from './catalogue-validation';
import {
  CloudinaryUploadError,
  destroyCloudinaryAssets,
  extractCloudinaryPublicIdsFromUrls,
  uploadImagesToCloudinary,
  type AllowedCloudinaryFolder,
  type UploadedCloudinaryAsset,
} from './cloudinary';
import { enforceRateLimits, RATE_LIMIT_POLICIES } from './rate-limit';
import Service, { type IServiceLean } from '@/models/Service';
import Payment from '@/models/Payment';
import PaymentOrder from '@/models/PaymentOrder';
import {
  DEFAULT_ADMIN_SERVICES_LIMIT,
  EMPTY_SERVICES_SUMMARY,
  MAX_SERVICE_DURATION_LENGTH,
  MAX_SERVICE_FEATURES_COUNT,
  MAX_SERVICE_FEATURE_LENGTH,
  MAX_SERVICE_FILTER_LENGTH,
  MAX_SERVICE_LEVEL_LENGTH,
  MAX_SERVICE_SEARCH_LENGTH,
  MAX_SERVICE_SORT_ORDER,
  MIN_SERVICE_SORT_ORDER,
  SERVICE_STATUS_FILTERS,
  escapeRegex,
  findCanonicalServiceCategory,
  findCanonicalServiceSubcategory,
  formatServiceDisplayPrice,
  isValidServicePricingMode,
  mergeServiceCategoryOptions,
  resolveNormalizedPricingMode,
  type ServiceCategoryOption,
  type ServiceItem,
  type ServicePricingMode,
  type ServiceStatusFilter,
  type ServicesSummary,
} from './services-shared';

export * from './services-shared';

export const ADMIN_SERVICES_NO_STORE_HEADER =
  'no-store, no-cache, must-revalidate, private';

export function withServicesNoStore(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', ADMIN_SERVICES_NO_STORE_HEADER);
  return response;
}

const PUBLIC_SERVICE_PATHS = ['/courses', '/Astrology', '/Yoga'] as const;

function revalidatePublicServiceRoutes(): void {
  for (const routePath of PUBLIC_SERVICE_PATHS) {
    try {
      revalidatePath(routePath);
    } catch {
      // Safe no-op when invoked outside Next.js request/static-generation storage (e.g. unit tests)
    }
  }
}

export interface ValidatedServiceFields {
  title: string;
  category: string;
  subcategory: string;
  description: string;
  pricingMode: ServicePricingMode;
  price: number;
  duration: string;
  level: string;
  features: string[];
  sortOrder: number;
  isActive: boolean;
}

export interface ValidatedServiceCreateInput extends ValidatedServiceFields {
  images: string[];
}

export interface ParsedAdminServicesParams {
  pagination: PaginationParams;
  category: string;
  subcategory: string;
  search: string;
  status: ServiceStatusFilter;
}

export type ParseAdminServicesResult =
  | { ok: true; value: ParsedAdminServicesParams }
  | { ok: false; response: NextResponse };

export interface AdminServicesMongoFilter {
  category?: RegExp;
  subcategory?: RegExp;
  isActive?: boolean | { $ne: false };
  $or?: Array<{
    title?: RegExp;
    description?: RegExp;
    category?: RegExp;
    subcategory?: RegExp;
  }>;
}

interface RawServicesSummaryRow {
  totalServices?: unknown;
  activeServices?: unknown;
  inactiveServices?: unknown;
}

interface RawCategoryAggregateRow {
  _id?: {
    category?: unknown;
    subcategory?: unknown;
  };
}

export interface AdminServicesDependencies {
  checkCsrf: (req: NextRequest) => NextResponse | null;
  requireAdminAuth: (req: NextRequest) => Promise<AdminAuthResult>;
  enforceMutationRateLimit: (req: NextRequest, adminUserId: string) => Promise<NextResponse | null>;
  connectDb: () => Promise<unknown>;
  uploadImages: (
    images: string[],
    folder: AllowedCloudinaryFolder
  ) => Promise<UploadedCloudinaryAsset[]>;
  destroyImages: (publicIds: string[]) => Promise<void>;
  getExpectedCloudName: () => string | null;
  fetchSummary: () => Promise<ServicesSummary>;
  fetchDynamicCategories: () => Promise<ServiceCategoryOption[]>;
  fetchPage: (
    filter: AdminServicesMongoFilter,
    pagination: PaginationParams
  ) => Promise<{ services: IServiceLean[]; totalCount: number }>;
  findById: (id: string) => Promise<IServiceLean | null>;
  findDuplicateService?: (input: {
    title: string;
    category: string;
    subcategory: string;
    excludeId?: string;
  }) => Promise<{ _id: unknown } | null>;
  createService: (data: ValidatedServiceFields & { imageUrls: string[] }) => Promise<IServiceLean>;
  updateById: (
    id: string,
    updateFields: Record<string, unknown>
  ) => Promise<IServiceLean | null>;
  deleteById: (id: string) => Promise<IServiceLean | null>;
  hasPaymentReferences: (id: string, catalogId?: string | null) => Promise<boolean>;
}

const defaultServicesCsrfCheck = (req: NextRequest): NextResponse | null =>
  enforceCsrfProtection(req, { errorKey: 'error' });

function toNonNegInt(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

export function normalizeServicesSummary(row?: RawServicesSummaryRow): ServicesSummary {
  if (!row) return { ...EMPTY_SERVICES_SUMMARY };
  const totalServices = toNonNegInt(row.totalServices);
  const activeServices = Math.min(totalServices, toNonNegInt(row.activeServices));
  const inactiveServices = Math.min(
    totalServices,
    toNonNegInt(row.inactiveServices ?? Math.max(0, totalServices - activeServices))
  );
  return {
    totalServices,
    activeServices,
    inactiveServices,
  };
}

export function mapServiceDocToItem(doc: IServiceLean): ServiceItem {
  const pricingMode = resolveNormalizedPricingMode(doc.pricingMode, doc.price);
  const price =
    pricingMode === 'fixed' && typeof doc.price === 'number' && Number.isFinite(doc.price)
      ? doc.price
      : 0;
  const duration = typeof doc.duration === 'string' ? doc.duration.trim() : '';
  const level = typeof doc.level === 'string' ? doc.level.trim() : '';
  const features = Array.isArray(doc.features)
    ? doc.features
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
  const catalogId =
    typeof doc.catalogId === 'string' && doc.catalogId.trim()
      ? doc.catalogId.trim()
      : null;
  const sortOrder =
    typeof doc.sortOrder === 'number' && Number.isFinite(doc.sortOrder)
      ? Math.trunc(doc.sortOrder)
      : 0;

  return {
    _id: String(doc._id),
    title: doc.title,
    category: doc.category,
    subcategory: doc.subcategory,
    description: doc.description,
    pricingMode,
    price,
    displayPrice: formatServiceDisplayPrice(pricingMode, price),
    duration,
    level,
    features,
    catalogId,
    sortOrder,
    imageUrls: Array.isArray(doc.imageUrls) ? doc.imageUrls : [],
    isActive: doc.isActive !== false,
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

const defaultDeps: AdminServicesDependencies = {
  checkCsrf: defaultServicesCsrfCheck,
  requireAdminAuth: (req) => requireAdmin(req),
  enforceMutationRateLimit: (_req, adminUserId) =>
    enforceRateLimits([{ ...RATE_LIMIT_POLICIES.ADMIN_UPLOAD_USER, key: adminUserId }], {
      errorKey: 'error',
      exceededMessage: 'Too many service management requests. Please try again later.',
    }),
  connectDb: () => connectToDatabase(),
  uploadImages: (images, folder) => uploadImagesToCloudinary(images, { folder }),
  destroyImages: (publicIds) => destroyCloudinaryAssets(publicIds),
  getExpectedCloudName: () => process.env.CLOUDINARY_CLOUD_NAME?.trim() || null,
  fetchSummary: async () => {
    const rows = await Service.aggregate<RawServicesSummaryRow>([
      {
        $group: {
          _id: null,
          totalServices: { $sum: 1 },
          activeServices: {
            $sum: { $cond: [{ $ne: ['$isActive', false] }, 1, 0] },
          },
          inactiveServices: {
            $sum: { $cond: [{ $eq: ['$isActive', false] }, 1, 0] },
          },
        },
      },
    ]);
    return normalizeServicesSummary(rows[0]);
  },
  fetchDynamicCategories: async () => {
    const rows = await Service.aggregate<RawCategoryAggregateRow>([
      {
        $group: {
          _id: { category: '$category', subcategory: '$subcategory' },
        },
      },
      { $sort: { '_id.category': 1, '_id.subcategory': 1 } },
    ]);

    const grouped = new Map<string, Set<string>>();
    for (const row of rows) {
      const cat = typeof row._id?.category === 'string' ? row._id.category.trim() : '';
      const sub = typeof row._id?.subcategory === 'string' ? row._id.subcategory.trim() : '';
      if (!cat) continue;
      let subs = grouped.get(cat);
      if (!subs) {
        subs = new Set<string>();
        grouped.set(cat, subs);
      }
      if (sub) {
        subs.add(sub);
      }
    }

    return Array.from(grouped.entries()).map(([name, subs]) => ({
      name,
      subcategories: Array.from(subs),
    }));
  },
  fetchPage: async (filter, pagination) => {
    const [services, totalCount] = await Promise.all([
      Service.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .select('-__v')
        .lean<IServiceLean[]>(),
      Service.countDocuments(filter),
    ]);
    return { services, totalCount };
  },
  findById: (id) => Service.findById(id).select('-__v').lean<IServiceLean | null>(),
  findDuplicateService: async ({ title, category, subcategory, excludeId }) => {
    const query: Record<string, unknown> = {
      title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
      category: new RegExp(`^${escapeRegex(category)}$`, 'i'),
      subcategory: new RegExp(`^${escapeRegex(subcategory)}$`, 'i'),
    };
    if (excludeId && mongoose.Types.ObjectId.isValid(excludeId)) {
      query._id = { $ne: new mongoose.Types.ObjectId(excludeId) };
    }
    return Service.findOne(query).select('_id').lean<{ _id: unknown } | null>();
  },
  createService: async (data) => {
    const created = new Service(data);
    await created.save();
    const obj = created.toObject() as unknown as IServiceLean & { __v?: unknown };
    delete obj.__v;
    return obj;
  },
  updateById: (id, updateFields) =>
    Service.findByIdAndUpdate(
      id,
      { $set: updateFields },
      { returnDocument: 'after', runValidators: true }
    )
      .select('-__v')
      .lean<IServiceLean | null>(),
  deleteById: (id) => Service.findByIdAndDelete(id).select('-__v').lean<IServiceLean | null>(),
  hasPaymentReferences: async (id, catalogId) => {
    const idsToCheck = catalogId ? [id, catalogId] : [id];
    const [paymentRef, orderRef] = await Promise.all([
      Payment.exists({ itemId: { $in: idsToCheck } }),
      PaymentOrder.exists({ itemId: { $in: idsToCheck } }),
    ]);
    return Boolean(paymentRef || orderRef);
  },
};

function parseTextField(
  value: unknown,
  label: string,
  minLen: number,
  maxLen: number
): { ok: true; data: string } | { ok: false; error: string } {
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length < minLen) {
    return { ok: false, error: `${label} must be at least ${minLen} characters` };
  }
  if (trimmed.length > maxLen) {
    return { ok: false, error: `${label} cannot exceed ${maxLen} characters` };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, error: `${label} contains invalid characters` };
  }
  return { ok: true, data: trimmed };
}

function parsePriceRupees(
  value: unknown
): { ok: true; data: number } | { ok: false; error: string } {
  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string' && value.trim()) {
    num = Number(value.trim());
  } else {
    return { ok: false, error: 'Service price must be a valid number' };
  }

  try {
    const paise = rupeesToPaise(num, 'Service price');
    return { ok: true, data: paise / 100 };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof PricingValidationError
          ? err.message
          : 'Service price must be greater than zero',
    };
  }
}

function parseOptionalTextField(
  value: unknown,
  label: string,
  maxLen: number
): { ok: true; data: string } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, data: '' };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: `${label} must be a string` };
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLen) {
    return { ok: false, error: `${label} cannot exceed ${maxLen} characters` };
  }
  if (trimmed.includes('\0')) {
    return { ok: false, error: `${label} contains invalid characters` };
  }
  return { ok: true, data: trimmed };
}

function parseFeaturesArray(
  value: unknown
): { ok: true; data: string[] } | { ok: false; error: string } {
  if (value === undefined) {
    return { ok: true, data: [] };
  }
  if (!Array.isArray(value)) {
    return { ok: false, error: 'Highlights (features) must be an array' };
  }
  if (value.length > MAX_SERVICE_FEATURES_COUNT) {
    return {
      ok: false,
      error: `Cannot add more than ${MAX_SERVICE_FEATURES_COUNT} highlights`,
    };
  }
  const cleaned: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (typeof item !== 'string') {
      return { ok: false, error: `Highlight #${i + 1} must be a string` };
    }
    const trimmed = item.trim();
    if (!trimmed) {
      return { ok: false, error: `Highlight #${i + 1} cannot be empty` };
    }
    if (trimmed.length > MAX_SERVICE_FEATURE_LENGTH) {
      return {
        ok: false,
        error: `Highlight #${i + 1} cannot exceed ${MAX_SERVICE_FEATURE_LENGTH} characters`,
      };
    }
    if (trimmed.includes('\0')) {
      return { ok: false, error: `Highlight #${i + 1} contains invalid characters` };
    }
    cleaned.push(trimmed);
  }
  return { ok: true, data: cleaned };
}

function parseSortOrder(
  value: unknown
): { ok: true; data: number } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, data: 0 };
  }
  let num: number;
  if (typeof value === 'number') {
    num = value;
  } else if (typeof value === 'string' && value.trim()) {
    num = Number(value.trim());
  } else {
    return { ok: false, error: 'Display order must be a valid integer' };
  }
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { ok: false, error: 'Display order must be a whole integer' };
  }
  if (num < MIN_SERVICE_SORT_ORDER || num > MAX_SERVICE_SORT_ORDER) {
    return {
      ok: false,
      error: `Display order must be between ${MIN_SERVICE_SORT_ORDER} and ${MAX_SERVICE_SORT_ORDER}`,
    };
  }
  return { ok: true, data: num };
}

function validateCanonicalCategoryAndSubcategory(
  rawCategory: unknown,
  rawSubcategory: unknown
): { ok: true; category: string; subcategory: string } | { ok: false; error: string } {
  const catRes = parseTextField(rawCategory, 'Category', 2, MAX_SERVICE_FILTER_LENGTH);
  if (!catRes.ok) return catRes;

  const subRes = parseTextField(rawSubcategory, 'Subcategory', 2, MAX_SERVICE_FILTER_LENGTH);
  if (!subRes.ok) return subRes;

  const canonicalCategory = findCanonicalServiceCategory(catRes.data);
  if (!canonicalCategory) {
    return {
      ok: false,
      error: 'Category must be one of: Reiki, Astrology, Yoga',
    };
  }

  const canonicalSubcategory = findCanonicalServiceSubcategory(
    canonicalCategory,
    subRes.data
  );
  if (!canonicalSubcategory) {
    return {
      ok: false,
      error: `Subcategory "${subRes.data}" does not belong to category "${canonicalCategory.name}"`,
    };
  }

  return {
    ok: true,
    category: canonicalCategory.name,
    subcategory: canonicalSubcategory,
  };
}

function resolvePricingModeAndPrice(input: {
  rawPricingMode: unknown;
  hasPricingModeField: boolean;
  rawPrice: unknown;
  hasPriceField: boolean;
  existingMode?: ServicePricingMode;
  existingPrice?: number;
}): { ok: true; pricingMode: ServicePricingMode; price: number } | { ok: false; error: string } {
  let pricingMode: ServicePricingMode;
  if (input.hasPricingModeField && input.rawPricingMode !== undefined) {
    if (!isValidServicePricingMode(input.rawPricingMode)) {
      return {
        ok: false,
        error: 'pricingMode must be one of: fixed, contact, coming_soon',
      };
    }
    pricingMode = input.rawPricingMode;
  } else if (input.existingMode) {
    pricingMode = input.existingMode;
  } else {
    pricingMode = 'fixed';
  }

  if (pricingMode === 'fixed') {
    if (input.hasPriceField) {
      const priceRes = parsePriceRupees(input.rawPrice);
      if (!priceRes.ok) return priceRes;
      return { ok: true, pricingMode, price: priceRes.data };
    }
    if (
      input.existingMode === 'fixed' &&
      typeof input.existingPrice === 'number' &&
      Number.isFinite(input.existingPrice) &&
      input.existingPrice > 0
    ) {
      const preserved = parsePriceRupees(input.existingPrice);
      if (!preserved.ok) return preserved;
      return { ok: true, pricingMode, price: preserved.data };
    }
    return {
      ok: false,
      error: 'Service price must be greater than zero for Fixed Price services',
    };
  }

  // Contact Us and Coming Soon services cannot have a purchasable positive price
  if (
    input.hasPriceField &&
    input.rawPrice !== undefined &&
    input.rawPrice !== null &&
    input.rawPrice !== ''
  ) {
    const numericPrice =
      typeof input.rawPrice === 'number'
        ? input.rawPrice
        : typeof input.rawPrice === 'string' && input.rawPrice.trim()
          ? Number(input.rawPrice.trim())
          : NaN;
    if (!Number.isFinite(numericPrice) || numericPrice !== 0) {
      return {
        ok: false,
        error: 'Purchasable price is not allowed for Contact Us or Coming Soon services',
      };
    }
  }

  return { ok: true, pricingMode, price: 0 };
}

export function validateServiceCoreFields(
  body: Record<string, unknown>
): { ok: true; data: ValidatedServiceFields } | { ok: false; error: string } {
  if ('catalogId' in body && body.catalogId !== undefined) {
    return {
      ok: false,
      error: 'catalogId is system-managed and cannot be set or modified',
    };
  }

  const titleRes = parseTextField(body.title, 'Service title', 2, 200);
  if (!titleRes.ok) return titleRes;

  const catSubRes = validateCanonicalCategoryAndSubcategory(body.category, body.subcategory);
  if (!catSubRes.ok) return catSubRes;

  const descRes = parseTextField(body.description, 'Description', 2, 10000);
  if (!descRes.ok) return descRes;

  const pricingRes = resolvePricingModeAndPrice({
    rawPricingMode: body.pricingMode,
    hasPricingModeField: 'pricingMode' in body,
    rawPrice: body.price,
    hasPriceField: 'price' in body,
  });
  if (!pricingRes.ok) return pricingRes;

  const durationRes = parseOptionalTextField(
    body.duration,
    'Duration',
    MAX_SERVICE_DURATION_LENGTH
  );
  if (!durationRes.ok) return durationRes;

  const levelRes = parseOptionalTextField(
    body.level,
    'Badge / level',
    MAX_SERVICE_LEVEL_LENGTH
  );
  if (!levelRes.ok) return levelRes;

  const featuresRes = parseFeaturesArray(body.features);
  if (!featuresRes.ok) return featuresRes;

  const sortOrderRes = parseSortOrder(body.sortOrder);
  if (!sortOrderRes.ok) return sortOrderRes;

  let isActive = true;
  if ('isActive' in body && body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      return { ok: false, error: 'isActive must be a boolean' };
    }
    isActive = body.isActive;
  }

  return {
    ok: true,
    data: {
      title: titleRes.data,
      category: catSubRes.category,
      subcategory: catSubRes.subcategory,
      description: descRes.data,
      pricingMode: pricingRes.pricingMode,
      price: pricingRes.price,
      duration: durationRes.data,
      level: levelRes.data,
      features: featuresRes.data,
      sortOrder: sortOrderRes.data,
      isActive,
    },
  };
}

export function validateServiceUpdateFields(
  body: Record<string, unknown>,
  existing: IServiceLean
): { ok: true; data: ValidatedServiceFields } | { ok: false; error: string } {
  if ('catalogId' in body && body.catalogId !== undefined) {
    return {
      ok: false,
      error: 'catalogId is system-managed and cannot be modified',
    };
  }

  const normalizedExisting = mapServiceDocToItem(existing);

  const titleRes =
    'title' in body && body.title !== undefined
      ? parseTextField(body.title, 'Service title', 2, 200)
      : { ok: true as const, data: normalizedExisting.title };
  if (!titleRes.ok) return titleRes;

  const rawCategory =
    'category' in body && body.category !== undefined
      ? body.category
      : normalizedExisting.category;
  const rawSubcategory =
    'subcategory' in body && body.subcategory !== undefined
      ? body.subcategory
      : normalizedExisting.subcategory;

  if (typeof rawCategory !== 'string' || typeof rawSubcategory !== 'string') {
    return { ok: false, error: 'Category and subcategory must be strings' };
  }

  const categoryUnchanged =
    rawCategory.trim().toLowerCase() === normalizedExisting.category.trim().toLowerCase();
  const subcategoryUnchanged =
    rawSubcategory.trim().toLowerCase() === normalizedExisting.subcategory.trim().toLowerCase();

  let nextCategory = normalizedExisting.category;
  let nextSubcategory = normalizedExisting.subcategory;

  if (!categoryUnchanged || !subcategoryUnchanged) {
    const catSubRes = validateCanonicalCategoryAndSubcategory(rawCategory, rawSubcategory);
    if (!catSubRes.ok) return catSubRes;
    nextCategory = catSubRes.category;
    nextSubcategory = catSubRes.subcategory;
  } else {
    // Normalize canonical casing when matching a canonical category/subcategory,
    // while preserving existing legacy custom pairs so old rows remain editable.
    const canonicalCat = findCanonicalServiceCategory(rawCategory);
    const canonicalSub = canonicalCat
      ? findCanonicalServiceSubcategory(canonicalCat, rawSubcategory)
      : null;
    if (canonicalCat && canonicalSub) {
      nextCategory = canonicalCat.name;
      nextSubcategory = canonicalSub;
    }
  }

  const descRes =
    'description' in body && body.description !== undefined
      ? parseTextField(body.description, 'Description', 2, 10000)
      : { ok: true as const, data: normalizedExisting.description };
  if (!descRes.ok) return descRes;

  const pricingRes = resolvePricingModeAndPrice({
    rawPricingMode: body.pricingMode,
    hasPricingModeField: 'pricingMode' in body && body.pricingMode !== undefined,
    rawPrice: body.price,
    hasPriceField: 'price' in body && body.price !== undefined,
    existingMode: normalizedExisting.pricingMode,
    existingPrice: normalizedExisting.price,
  });
  if (!pricingRes.ok) return pricingRes;

  const durationRes =
    'duration' in body
      ? parseOptionalTextField(body.duration, 'Duration', MAX_SERVICE_DURATION_LENGTH)
      : { ok: true as const, data: normalizedExisting.duration };
  if (!durationRes.ok) return durationRes;

  const levelRes =
    'level' in body
      ? parseOptionalTextField(body.level, 'Badge / level', MAX_SERVICE_LEVEL_LENGTH)
      : { ok: true as const, data: normalizedExisting.level };
  if (!levelRes.ok) return levelRes;

  const featuresRes =
    'features' in body && body.features !== undefined
      ? parseFeaturesArray(body.features)
      : { ok: true as const, data: normalizedExisting.features };
  if (!featuresRes.ok) return featuresRes;

  const sortOrderRes =
    'sortOrder' in body && body.sortOrder !== undefined
      ? parseSortOrder(body.sortOrder)
      : { ok: true as const, data: normalizedExisting.sortOrder };
  if (!sortOrderRes.ok) return sortOrderRes;

  let isActive = normalizedExisting.isActive;
  if ('isActive' in body && body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') {
      return { ok: false, error: 'isActive must be a boolean' };
    }
    isActive = body.isActive;
  }

  return {
    ok: true,
    data: {
      title: titleRes.data,
      category: nextCategory,
      subcategory: nextSubcategory,
      description: descRes.data,
      pricingMode: pricingRes.pricingMode,
      price: pricingRes.price,
      duration: durationRes.data,
      level: levelRes.data,
      features: featuresRes.data,
      sortOrder: sortOrderRes.data,
      isActive,
    },
  };
}

export function validateServiceCreatePayload(
  body: Record<string, unknown>
): { ok: true; data: ValidatedServiceCreateInput } | { ok: false; error: string } {
  const core = validateServiceCoreFields(body);
  if (!core.ok) return core;

  const rawImages = body.images;
  if (rawImages !== undefined && !Array.isArray(rawImages)) {
    return { ok: false, error: 'images must be an array' };
  }
  const imageInputs = Array.isArray(rawImages) ? rawImages : [];
  if (imageInputs.length > MAX_IMAGE_COUNT) {
    return { ok: false, error: `Cannot upload more than ${MAX_IMAGE_COUNT} images at once` };
  }

  try {
    const images: string[] = imageInputs.map((item) => validateImageUpload(item).normalizedDataUrl);
    return {
      ok: true,
      data: {
        ...core.data,
        images,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof UploadValidationError ? err.message : 'Invalid image upload',
    };
  }
}

export function parseAdminServicesParams(
  searchParams: URLSearchParams
): ParseAdminServicesResult {
  const paginationResult = parsePaginationParams(searchParams, {
    defaultLimit: DEFAULT_ADMIN_SERVICES_LIMIT,
  });
  if (!paginationResult.ok) {
    return paginationResult;
  }

  const rawCategory = (searchParams.get('category') ?? '').trim();
  const rawSubcategory = (searchParams.get('subcategory') ?? '').trim();
  const rawSearch = (searchParams.get('search') ?? '').trim();
  const rawStatusParam = (searchParams.get('status') ?? 'all').trim();
  const rawStatus = rawStatusParam === 'archived' ? 'inactive' : rawStatusParam;

  if (rawCategory.length > MAX_SERVICE_FILTER_LENGTH || rawCategory.includes('\0')) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid category filter parameter' },
        { status: 400 }
      ),
    };
  }

  if (rawSubcategory.length > MAX_SERVICE_FILTER_LENGTH || rawSubcategory.includes('\0')) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid subcategory filter parameter' },
        { status: 400 }
      ),
    };
  }

  if (rawSubcategory && !rawCategory) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Subcategory filter requires a category' },
        { status: 400 }
      ),
    };
  }

  if (rawSearch.length > MAX_SERVICE_SEARCH_LENGTH || rawSearch.includes('\0')) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          message: `Search query must not exceed ${MAX_SERVICE_SEARCH_LENGTH} characters`,
        },
        { status: 400 }
      ),
    };
  }

  if (!(SERVICE_STATUS_FILTERS as readonly string[]).includes(rawStatus)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid status parameter' },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    value: {
      pagination: paginationResult.value,
      category: rawCategory,
      subcategory: rawSubcategory,
      search: rawSearch,
      status: rawStatus as ServiceStatusFilter,
    },
  };
}

export function buildAdminServicesMongoFilter(
  params: Pick<ParsedAdminServicesParams, 'category' | 'subcategory' | 'search' | 'status'>
): AdminServicesMongoFilter {
  const filter: AdminServicesMongoFilter = {};

  if (params.category) {
    filter.category = new RegExp(`^${escapeRegex(params.category)}$`, 'i');
    if (params.subcategory) {
      filter.subcategory = new RegExp(`^${escapeRegex(params.subcategory)}$`, 'i');
    }
  }

  if (params.status === 'active') {
    filter.isActive = { $ne: false };
  } else if (params.status === 'inactive') {
    filter.isActive = false;
  }

  if (params.search) {
    const safePattern = new RegExp(escapeRegex(params.search), 'i');
    filter.$or = [
      { title: safePattern },
      { description: safePattern },
      { category: safePattern },
      { subcategory: safePattern },
    ];
  }

  return filter;
}

export async function handleGetAdminServices(
  request: NextRequest,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminServicesDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withServicesNoStore(auth.response);
    }

    const { searchParams } = new URL(request.url);
    const parsedResult = parseAdminServicesParams(searchParams);
    if (!parsedResult.ok) {
      return withServicesNoStore(parsedResult.response);
    }

    const { pagination, category, subcategory, search, status } = parsedResult.value;
    const filter = buildAdminServicesMongoFilter({ category, subcategory, search, status });

    await deps.connectDb();

    const [{ services, totalCount }, summary, dynamicCategories] = await Promise.all([
      deps.fetchPage(filter, pagination),
      deps.fetchSummary(),
      deps.fetchDynamicCategories(),
    ]);

    return withServicesNoStore(
      NextResponse.json(
        {
          success: true,
          services: services.map(mapServiceDocToItem),
          categories: mergeServiceCategoryOptions(dynamicCategories),
          summary,
          pagination: {
            page: pagination.page,
            limit: pagination.limit,
            totalCount,
            totalPages: Math.ceil(totalCount / pagination.limit),
          },
        },
        { status: 200 }
      )
    );
  } catch (error) {
    console.error(
      'Admin services fetch error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withServicesNoStore(
      NextResponse.json(
        { success: false, message: 'Failed to load services' },
        { status: 500 }
      )
    );
  }
}

export async function handleCreateAdminService(
  request: NextRequest,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminServicesDependencies = { ...defaultDeps, ...overrides };
  let uploadedAssets: UploadedCloudinaryAsset[] = [];

  try {
    const csrfError = deps.checkCsrf(request);
    if (csrfError) {
      return withServicesNoStore(csrfError);
    }

    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withServicesNoStore(auth.response);
    }

    const rateLimitRes = await deps.enforceMutationRateLimit(request, auth.user.id);
    if (rateLimitRes) {
      return withServicesNoStore(rateLimitRes);
    }

    const parsedBody = await parseJsonObjectBody(request, {
      errorKey: 'error',
      maxBytes: CATALOG_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return withServicesNoStore(parsedBody.response);
    }

    const validated = validateServiceCreatePayload(parsedBody.data);
    if (!validated.ok) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: validated.error }, { status: 400 })
      );
    }

    await deps.connectDb();

    const duplicateChecker =
      overrides.findDuplicateService ??
      (overrides.createService ? undefined : defaultDeps.findDuplicateService);
    if (duplicateChecker) {
      const existingDup = await duplicateChecker({
        title: validated.data.title,
        category: validated.data.category,
        subcategory: validated.data.subcategory,
      });
      if (existingDup) {
        return withServicesNoStore(
          NextResponse.json(
            {
              success: false,
              error: 'A service with this title, category, and subcategory already exists.',
              code: 'DUPLICATE_SERVICE',
            },
            { status: 409 }
          )
        );
      }
    }

    if (validated.data.images.length > 0) {
      uploadedAssets = await deps.uploadImages(validated.data.images, 'services');
    }

    const saved = await deps.createService({
      title: validated.data.title,
      category: validated.data.category,
      subcategory: validated.data.subcategory,
      description: validated.data.description,
      pricingMode: validated.data.pricingMode,
      price: validated.data.price,
      duration: validated.data.duration,
      level: validated.data.level,
      features: validated.data.features,
      sortOrder: validated.data.sortOrder,
      isActive: validated.data.isActive,
      imageUrls: uploadedAssets.map((asset) => asset.secureUrl),
    });

    revalidatePublicServiceRoutes();

    return withServicesNoStore(
      NextResponse.json(
        { success: true, service: mapServiceDocToItem(saved) },
        { status: 201 }
      )
    );
  } catch (error) {
    if (uploadedAssets.length > 0) {
      await deps.destroyImages(uploadedAssets.map((asset) => asset.publicId));
    }
    if (error instanceof UploadValidationError) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: error.message }, { status: 400 })
      );
    }
    if (error instanceof CloudinaryUploadError) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: error.message }, { status: 502 })
      );
    }
    console.error('Error adding service:', sanitizeErrorForLog(error, { omitMessage: true }));
    return withServicesNoStore(
      NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 })
    );
  }
}

export async function handleGetAdminServiceById(
  request: NextRequest,
  id: string | undefined,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminServicesDependencies = { ...defaultDeps, ...overrides };

  try {
    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return withServicesNoStore(auth.response);
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: 'Invalid service ID' }, { status: 400 })
      );
    }

    await deps.connectDb();
    const doc = await deps.findById(id);
    if (!doc) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 })
      );
    }

    return withServicesNoStore(
      NextResponse.json({ success: true, service: mapServiceDocToItem(doc) }, { status: 200 })
    );
  } catch (error) {
    console.error('Error fetching service:', sanitizeErrorForLog(error));
    return withServicesNoStore(
      NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 })
    );
  }
}

export async function handleUpdateAdminService(
  request: NextRequest,
  id: string | undefined,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  return withServicesNoStore(
    await handleUpdateAdminServiceInner(request, id, overrides)
  );
}

async function handleUpdateAdminServiceInner(
  request: NextRequest,
  id: string | undefined,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminServicesDependencies = { ...defaultDeps, ...overrides };
  let uploadedAssets: UploadedCloudinaryAsset[] = [];

  try {
    const csrfError = deps.checkCsrf(request);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimitRes = await deps.enforceMutationRateLimit(request, auth.user.id);
    if (rateLimitRes) {
      return rateLimitRes;
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, error: 'Invalid service ID' }, { status: 400 });
    }

    const parsedBody = await parseJsonObjectBody(request, {
      errorKey: 'error',
      maxBytes: CATALOG_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const bodyKeys = Object.keys(parsedBody.data);
    // Support status-only active/inactive toggle without requiring full payload re-entry
    if (bodyKeys.length === 1 && bodyKeys[0] === 'isActive') {
      if (typeof parsedBody.data.isActive !== 'boolean') {
        return NextResponse.json(
          { success: false, error: 'isActive must be a boolean' },
          { status: 400 }
        );
      }

      await deps.connectDb();
      const toggled = await deps.updateById(id, { isActive: parsedBody.data.isActive });
      if (!toggled) {
        return NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 });
      }
      revalidatePublicServiceRoutes();
      return NextResponse.json(
        { success: true, service: mapServiceDocToItem(toggled) },
        { status: 200 }
      );
    }

    await deps.connectDb();
    const existing = await deps.findById(id);
    if (!existing) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 })
      );
    }

    const validatedFields = validateServiceUpdateFields(parsedBody.data, existing);
    if (!validatedFields.ok) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: validatedFields.error }, { status: 400 })
      );
    }

    const duplicateChecker =
      overrides.findDuplicateService ??
      (overrides.findById || overrides.updateById
        ? undefined
        : defaultDeps.findDuplicateService);
    if (duplicateChecker) {
      const duplicateMatch = await duplicateChecker({
        title: validatedFields.data.title,
        category: validatedFields.data.category,
        subcategory: validatedFields.data.subcategory,
        excludeId: id,
      });
      if (duplicateMatch) {
        return withServicesNoStore(
          NextResponse.json(
            {
              success: false,
              error: 'A service with this title, category, and subcategory already exists.',
              code: 'DUPLICATE_SERVICE',
            },
            { status: 409 }
          )
        );
      }
    }

    const existingImageUrls = Array.isArray(existing.imageUrls) ? existing.imageUrls : [];
    const expectedCloudName = deps.getExpectedCloudName();
    const rawImages = parsedBody.data.images === undefined ? existingImageUrls : parsedBody.data.images;

    const validatedImages = validateCatalogUpdateImages(
      rawImages,
      existingImageUrls,
      expectedCloudName
    );
    if (!validatedImages.ok) {
      return NextResponse.json({ success: false, error: validatedImages.error }, { status: 400 });
    }

    if (validatedImages.data.uploadDataUrls.length > 0) {
      uploadedAssets = await deps.uploadImages(validatedImages.data.uploadDataUrls, 'services');
    }

    const retainedUrls: string[] = [];
    const nextImageUrls: string[] = [];
    let uploadIdx = 0;

    for (const slot of validatedImages.data.imageSlots) {
      if (slot.kind === 'retained') {
        retainedUrls.push(slot.url);
        nextImageUrls.push(slot.url);
      } else {
        const asset = uploadedAssets[uploadIdx++];
        if (!asset) {
          throw new Error('Uploaded service image count mismatch');
        }
        nextImageUrls.push(asset.secureUrl);
      }
    }

    const updated = await deps.updateById(id, {
      title: validatedFields.data.title,
      category: validatedFields.data.category,
      subcategory: validatedFields.data.subcategory,
      description: validatedFields.data.description,
      pricingMode: validatedFields.data.pricingMode,
      price: validatedFields.data.price,
      duration: validatedFields.data.duration,
      level: validatedFields.data.level,
      features: validatedFields.data.features,
      sortOrder: validatedFields.data.sortOrder,
      isActive: validatedFields.data.isActive,
      imageUrls: nextImageUrls,
    });

    if (!updated) {
      if (uploadedAssets.length > 0) {
        await deps.destroyImages(uploadedAssets.map((asset) => asset.publicId));
      }
      return NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 });
    }

    const retainedSet = new Set(retainedUrls);
    const removedUrls = existingImageUrls.filter((url) => !retainedSet.has(url));
    const removedPublicIds = extractCloudinaryPublicIdsFromUrls(removedUrls, expectedCloudName);
    if (removedPublicIds.length > 0) {
      await deps.destroyImages(removedPublicIds);
    }

    revalidatePublicServiceRoutes();

    return withServicesNoStore(
      NextResponse.json(
        { success: true, service: mapServiceDocToItem(updated) },
        { status: 200 }
      )
    );
  } catch (error) {
    if (uploadedAssets.length > 0) {
      await deps.destroyImages(uploadedAssets.map((asset) => asset.publicId));
    }
    if (error instanceof UploadValidationError) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: error.message }, { status: 400 })
      );
    }
    if (error instanceof CloudinaryUploadError) {
      return withServicesNoStore(
        NextResponse.json({ success: false, error: error.message }, { status: 502 })
      );
    }
    console.error('Error updating service:', sanitizeErrorForLog(error, { omitMessage: true }));
    return withServicesNoStore(
      NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 })
    );
  }
}

export async function handleDeleteAdminService(
  request: NextRequest,
  id: string | undefined,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  return withServicesNoStore(
    await handleDeleteAdminServiceInner(request, id, overrides)
  );
}

async function handleDeleteAdminServiceInner(
  request: NextRequest,
  id: string | undefined,
  overrides: Partial<AdminServicesDependencies> = {}
): Promise<NextResponse> {
  const deps: AdminServicesDependencies = { ...defaultDeps, ...overrides };

  try {
    const csrfError = deps.checkCsrf(request);
    if (csrfError) {
      return csrfError;
    }

    const auth = await deps.requireAdminAuth(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const rateLimitRes = await deps.enforceMutationRateLimit(request, auth.user.id);
    if (rateLimitRes) {
      return rateLimitRes;
    }

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ success: false, error: 'Invalid service ID' }, { status: 400 });
    }

    await deps.connectDb();

    const existing = await deps.findById(id);
    if (!existing) {
      return NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 });
    }

    const referenced = await deps.hasPaymentReferences(id, existing.catalogId ?? null);
    if (referenced) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Cannot permanently delete this service because it is referenced by existing payment or order records. Mark it inactive instead.',
          code: 'ITEM_REFERENCED_BY_PAYMENTS',
        },
        { status: 409 }
      );
    }

    const deleted = await deps.deleteById(id);
    if (!deleted) {
      return NextResponse.json({ success: false, error: 'Service not found' }, { status: 404 });
    }

    const publicIdsToDestroy = extractCloudinaryPublicIdsFromUrls(
      deleted.imageUrls ?? existing.imageUrls,
      deps.getExpectedCloudName()
    );
    if (publicIdsToDestroy.length > 0) {
      await deps.destroyImages(publicIdsToDestroy);
    }

    revalidatePublicServiceRoutes();

    return withServicesNoStore(
      NextResponse.json(
        {
          success: true,
          message: 'Service permanently deleted',
          deletedId: id,
        },
        { status: 200 }
      )
    );
  } catch (error) {
    console.error('Error deleting service:', sanitizeErrorForLog(error, { omitMessage: true }));
    return withServicesNoStore(
      NextResponse.json({ success: false, error: 'Internal Server Error' }, { status: 500 })
    );
  }
}
