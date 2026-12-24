import { apiClient } from '@/lib/api-client';
import type { Product as AdminProductItem } from '@/app/types/product';
import type { Product as AdminCourseItem } from '@/app/types/product2';

export const ADMIN_IMAGE_MAX_COUNT = 10;
export const ADMIN_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const ADMIN_ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ADMIN_CATEGORY_OPTIONS = ['Reiki', 'Astrology', 'Yoga'] as const;

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit
) => Promise<Response>;

export type AdminApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string };

export interface ProductMutationPayload {
  name: string;
  description: string;
  deliveryInfo: string;
  onSale: 'Yes' | 'No';
  price: number;
  priceDrop: number;
  fields: string[];
  images: string[];
}

export interface CourseMutationPayload {
  title: string;
  description: string;
  bulletPoints: string[];
  originalPrice: number;
  discountedPrice: number;
  fields: string[];
  images: string[];
}

type JsonRecord = Record<string, unknown>;

async function parseJsonSafe(res: Response): Promise<JsonRecord | null> {
  try {
    const parsed: unknown = await res.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as JsonRecord;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Formats an actionable error message from a backend API response so admins see
 * specific validation, permission, rate-limit, or conflict (HTTP 409) explanations.
 */
export function formatAdminApiError(
  status: number,
  body: JsonRecord | null,
  fallback: string
): { error: string; code?: string } {
  const code = typeof body?.code === 'string' ? body.code : undefined;
  const serverMessage =
    typeof body?.error === 'string' && body.error.trim()
      ? body.error.trim()
      : typeof body?.message === 'string' && body.message.trim()
        ? body.message.trim()
        : '';

  if (status === 401) {
    return {
      error: serverMessage || 'Your session has expired. Please log in again as an administrator.',
      code,
    };
  }
  if (status === 403) {
    return {
      error: serverMessage || 'Administrator permission is required for this action.',
      code,
    };
  }
  if (status === 409) {
    return {
      error:
        serverMessage ||
        'This item is referenced by existing payment or order records and cannot be permanently deleted. Archive it instead.',
      code: code ?? 'ITEM_REFERENCED_BY_PAYMENTS',
    };
  }
  if (status === 429) {
    return {
      error: serverMessage || 'Too many requests. Please wait a moment and try again.',
      code,
    };
  }

  return {
    error: serverMessage || `${fallback} (HTTP ${status})`,
    code,
  };
}

function normalizeProductItem(raw: JsonRecord): AdminProductItem {
  return {
    _id: String(raw._id ?? ''),
    name: typeof raw.name === 'string' ? raw.name : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    deliveryInfo: typeof raw.deliveryInfo === 'string' ? raw.deliveryInfo : '',
    onSale: raw.onSale === 'Yes' ? 'Yes' : 'No',
    priceDrop: typeof raw.priceDrop === 'number' ? raw.priceDrop : 0,
    price: typeof raw.price === 'number' ? raw.price : 0,
    imageUrls: Array.isArray(raw.imageUrls)
      ? raw.imageUrls.filter((u): u is string => typeof u === 'string')
      : [],
    fields: Array.isArray(raw.fields)
      ? raw.fields.filter((f): f is string => typeof f === 'string')
      : [],
    isArchived: raw.isArchived === true,
    archivedAt:
      typeof raw.archivedAt === 'string'
        ? raw.archivedAt
        : raw.archivedAt instanceof Date
          ? raw.archivedAt.toISOString()
          : null,
  };
}

function normalizeCourseItem(raw: JsonRecord): AdminCourseItem {
  return {
    _id: String(raw._id ?? ''),
    title: typeof raw.title === 'string' ? raw.title : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    imageUrls: Array.isArray(raw.imageUrls)
      ? raw.imageUrls.filter((u): u is string => typeof u === 'string')
      : [],
    bulletPoints: Array.isArray(raw.bulletPoints)
      ? raw.bulletPoints.filter((b): b is string => typeof b === 'string')
      : [],
    fields: Array.isArray(raw.fields)
      ? raw.fields.filter((f): f is string => typeof f === 'string')
      : [],
    originalPrice: typeof raw.originalPrice === 'number' ? raw.originalPrice : undefined,
    discountedPrice:
      typeof raw.discountedPrice === 'number' ? raw.discountedPrice : undefined,
    isArchived: raw.isArchived === true,
    archivedAt:
      typeof raw.archivedAt === 'string'
        ? raw.archivedAt
        : raw.archivedAt instanceof Date
          ? raw.archivedAt.toISOString()
          : null,
  };
}

/**
 * Fetches all products (both published and archived) across paginated pages.
 */
export async function fetchAllAdminProducts(
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminProductItem[]>> {
  const allProducts: AdminProductItem[] = [];
  const maxPages = 20;

  try {
    for (let page = 1; page <= maxPages; page++) {
      const res = await fetchImpl(
        `/api/products/all?includeArchived=true&limit=100&page=${page}`,
        {
          method: 'GET',
          credentials: 'include',
          headers: apiClient.getAuthHeaders(),
          cache: 'no-store',
        }
      );
      const body = await parseJsonSafe(res);
      if (!res.ok) {
        const formatted = formatAdminApiError(res.status, body, 'Failed to load products');
        return { ok: false, status: res.status, ...formatted };
      }

      const items = Array.isArray(body?.products) ? body.products : [];
      for (const item of items) {
        if (item && typeof item === 'object') {
          allProducts.push(normalizeProductItem(item as JsonRecord));
        }
      }

      const pagination = body?.pagination as { totalPages?: unknown } | undefined;
      const totalPages =
        typeof pagination?.totalPages === 'number' && pagination.totalPages > 0
          ? pagination.totalPages
          : 1;
      if (page >= totalPages || items.length === 0) {
        break;
      }
    }

    return { ok: true, status: 200, data: allProducts };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error while loading products. Please try again.',
    };
  }
}

/**
 * Fetches all courses (both published and archived) across paginated pages.
 */
export async function fetchAllAdminCourses(
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminCourseItem[]>> {
  const allCourses: AdminCourseItem[] = [];
  const maxPages = 20;

  try {
    for (let page = 1; page <= maxPages; page++) {
      const res = await fetchImpl(
        `/api/courses?includeArchived=true&limit=100&page=${page}`,
        {
          method: 'GET',
          credentials: 'include',
          headers: apiClient.getAuthHeaders(),
          cache: 'no-store',
        }
      );
      const body = await parseJsonSafe(res);
      if (!res.ok) {
        const formatted = formatAdminApiError(res.status, body, 'Failed to load courses');
        return { ok: false, status: res.status, ...formatted };
      }

      const items = Array.isArray(body?.courses) ? body.courses : [];
      for (const item of items) {
        if (item && typeof item === 'object') {
          allCourses.push(normalizeCourseItem(item as JsonRecord));
        }
      }

      const pagination = body?.pagination as { totalPages?: unknown } | undefined;
      const totalPages =
        typeof pagination?.totalPages === 'number' && pagination.totalPages > 0
          ? pagination.totalPages
          : 1;
      if (page >= totalPages || items.length === 0) {
        break;
      }
    }

    return { ok: true, status: 200, data: allCourses };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error while loading courses. Please try again.',
    };
  }
}

export async function fetchAdminProductById(
  id: string,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminProductItem>> {
  try {
    const res = await fetchImpl(
      `/api/products/${encodeURIComponent(id)}?includeArchived=true`,
      {
        method: 'GET',
        credentials: 'include',
        headers: apiClient.getAuthHeaders(),
        cache: 'no-store',
      }
    );
    const body = await parseJsonSafe(res);
    if (!res.ok || !body?.product || typeof body.product !== 'object') {
      const formatted = formatAdminApiError(res.status, body, 'Failed to load product');
      return { ok: false, status: res.status, ...formatted };
    }
    return {
      ok: true,
      status: res.status,
      data: normalizeProductItem(body.product as JsonRecord),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error while loading product details.',
    };
  }
}

export async function fetchAdminCourseById(
  id: string,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminCourseItem>> {
  try {
    const res = await fetchImpl(
      `/api/courses/${encodeURIComponent(id)}?includeArchived=true`,
      {
        method: 'GET',
        credentials: 'include',
        headers: apiClient.getAuthHeaders(),
        cache: 'no-store',
      }
    );
    const body = await parseJsonSafe(res);
    if (!res.ok || !body?.course || typeof body.course !== 'object') {
      const formatted = formatAdminApiError(res.status, body, 'Failed to load course');
      return { ok: false, status: res.status, ...formatted };
    }
    return {
      ok: true,
      status: res.status,
      data: normalizeCourseItem(body.course as JsonRecord),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Network error while loading course details.',
    };
  }
}

async function sendJsonMutation<T>(
  url: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  payload: unknown,
  extractData: (body: JsonRecord | null) => T,
  fallbackError: string,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<T>> {
  try {
    const res = await fetchImpl(url, {
      method,
      credentials: 'include',
      headers: apiClient.getAuthHeaders(payload !== undefined),
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
    });
    const body = await parseJsonSafe(res);
    if (!res.ok) {
      const formatted = formatAdminApiError(res.status, body, fallbackError);
      return { ok: false, status: res.status, ...formatted };
    }

    return { ok: true, status: res.status, data: extractData(body) };
  } catch {
    return {
      ok: false,
      status: 0,
      error: `${fallbackError} (network error).`,
    };
  }
}

export async function createAdminProduct(
  payload: ProductMutationPayload,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminProductItem>> {
  return sendJsonMutation(
    '/api/products/add',
    'POST',
    payload,
    (body) => normalizeProductItem((body?.product as JsonRecord) ?? {}),
    'Failed to create product',
    fetchImpl
  );
}

export async function updateAdminProduct(
  id: string,
  payload: ProductMutationPayload,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminProductItem>> {
  return sendJsonMutation(
    `/api/products/${encodeURIComponent(id)}`,
    'PATCH',
    payload,
    (body) => normalizeProductItem((body?.product as JsonRecord) ?? {}),
    'Failed to update product',
    fetchImpl
  );
}

export async function setAdminProductArchiveState(
  id: string,
  action: 'archive' | 'restore',
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminProductItem>> {
  return sendJsonMutation(
    `/api/products/${encodeURIComponent(id)}`,
    'PATCH',
    { action },
    (body) => normalizeProductItem((body?.product as JsonRecord) ?? {}),
    action === 'archive' ? 'Failed to archive product' : 'Failed to restore product',
    fetchImpl
  );
}

export async function deleteAdminProduct(
  id: string,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<{ deletedId: string; message: string }>> {
  return sendJsonMutation(
    `/api/products/${encodeURIComponent(id)}`,
    'DELETE',
    undefined,
    (body) => ({
      deletedId: typeof body?.deletedId === 'string' ? body.deletedId : id,
      message:
        typeof body?.message === 'string'
          ? body.message
          : 'Product permanently deleted',
    }),
    'Failed to delete product',
    fetchImpl
  );
}

export async function createAdminCourse(
  payload: CourseMutationPayload,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminCourseItem>> {
  return sendJsonMutation(
    '/api/courses/add',
    'POST',
    payload,
    (body) => normalizeCourseItem((body?.course as JsonRecord) ?? {}),
    'Failed to create course',
    fetchImpl
  );
}

export async function updateAdminCourse(
  id: string,
  payload: CourseMutationPayload,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminCourseItem>> {
  return sendJsonMutation(
    `/api/courses/${encodeURIComponent(id)}`,
    'PATCH',
    payload,
    (body) => normalizeCourseItem((body?.course as JsonRecord) ?? {}),
    'Failed to update course',
    fetchImpl
  );
}

export async function setAdminCourseArchiveState(
  id: string,
  action: 'archive' | 'restore',
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<AdminCourseItem>> {
  return sendJsonMutation(
    `/api/courses/${encodeURIComponent(id)}`,
    'PATCH',
    { action },
    (body) => normalizeCourseItem((body?.course as JsonRecord) ?? {}),
    action === 'archive' ? 'Failed to archive course' : 'Failed to restore course',
    fetchImpl
  );
}

export async function deleteAdminCourse(
  id: string,
  fetchImpl: FetchLike = fetch
): Promise<AdminApiResult<{ deletedId: string; message: string }>> {
  return sendJsonMutation(
    `/api/courses/${encodeURIComponent(id)}`,
    'DELETE',
    undefined,
    (body) => ({
      deletedId: typeof body?.deletedId === 'string' ? body.deletedId : id,
      message:
        typeof body?.message === 'string'
          ? body.message
          : 'Course permanently deleted',
    }),
    'Failed to delete course',
    fetchImpl
  );
}

/**
 * Validates newly chosen browser image files before converting to data URIs.
 */
export function validateSelectedImageFiles(
  selectedFiles: Array<{ name: string; type: string; size: number }>,
  existingRetainedCount: number
): string | null {
  if (existingRetainedCount + selectedFiles.length > ADMIN_IMAGE_MAX_COUNT) {
    return `You can attach up to ${ADMIN_IMAGE_MAX_COUNT} images per item.`;
  }

  const allowedTypes: readonly string[] = ADMIN_ACCEPTED_IMAGE_TYPES;
  for (const file of selectedFiles) {
    if (!allowedTypes.includes(file.type)) {
      return `"${file.name}" is not a supported image format. Only JPEG, PNG, and WebP images are allowed.`;
    }
    if (file.size <= 0) {
      return `"${file.name}" is empty.`;
    }
    if (file.size > ADMIN_IMAGE_MAX_BYTES) {
      return `"${file.name}" exceeds the 5 MB per-image upload limit.`;
    }
  }

  return null;
}

export async function readFilesAsDataUrls(files: File[]): Promise<string[]> {
  return Promise.all(
    files.map(
      (file) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.readAsDataURL(file);
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              resolve(reader.result);
            } else {
              reject(new Error(`Failed to read "${file.name}"`));
            }
          };
          reader.onerror = () => reject(new Error(`Failed to read "${file.name}"`));
        })
    )
  );
}
