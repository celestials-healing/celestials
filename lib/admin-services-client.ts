import { apiClient } from '@/lib/api-client';
import {
  formatAdminApiError,
  type AdminApiResult,
  type FetchLike,
} from '@/lib/admin-catalogue-client';
import {
  buildAdminServicesQueryString,
  type AdminServicesQueryState,
  type ServiceCategoryOption,
  type ServiceItem,
  type ServicePricingMode,
  type ServicesPagination,
  type ServicesSummary,
} from '@/lib/services-shared';

export interface ServiceMutationPayload {
  title?: string;
  category?: string;
  subcategory?: string;
  description?: string;
  pricingMode?: ServicePricingMode;
  price?: number;
  duration?: string;
  level?: string;
  features?: string[];
  sortOrder?: number;
  isActive?: boolean;
  images?: string[];
}

export interface AdminServicesListResponse {
  services: ServiceItem[];
  categories: ServiceCategoryOption[];
  summary: ServicesSummary;
  pagination: ServicesPagination;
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

export async function fetchAdminServices(
  query: Partial<AdminServicesQueryState>,
  options?: { signal?: AbortSignal; fetchFn?: FetchLike }
): Promise<AdminApiResult<AdminServicesListResponse>> {
  const fetcher = options?.fetchFn ?? fetch;
  const qs = buildAdminServicesQueryString(query);
  const res = await fetcher(`/api/services?${qs}`, {
    credentials: 'include',
    headers: apiClient.getAuthHeaders(),
    cache: 'no-store',
    signal: options?.signal,
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || body?.success !== true || !Array.isArray(body.services)) {
    const formatted = formatAdminApiError(res.status, body, 'Failed to load services');
    return { ok: false, status: res.status, ...formatted };
  }

  return {
    ok: true,
    status: res.status,
    data: {
      services: body.services as ServiceItem[],
      categories: Array.isArray(body.categories)
        ? (body.categories as ServiceCategoryOption[])
        : [],
      summary: (body.summary as ServicesSummary) ?? {
        totalServices: body.services.length,
        activeServices: 0,
        inactiveServices: 0,
      },
      pagination: (body.pagination as ServicesPagination) ?? {
        page: query.page ?? 1,
        limit: query.limit ?? 50,
        totalCount: body.services.length,
        totalPages: 1,
      },
    },
  };
}

export async function createAdminService(
  payload: ServiceMutationPayload,
  fetchFn: FetchLike = fetch
): Promise<AdminApiResult<ServiceItem>> {
  const res = await fetchFn('/api/services', {
    method: 'POST',
    credentials: 'include',
    headers: apiClient.getAuthHeaders(true),
    body: JSON.stringify(payload),
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || body?.success !== true || !body.service) {
    const formatted = formatAdminApiError(res.status, body, 'Failed to create service');
    return { ok: false, status: res.status, ...formatted };
  }

  return { ok: true, status: res.status, data: body.service as ServiceItem };
}

export async function updateAdminService(
  id: string,
  payload: ServiceMutationPayload,
  fetchFn: FetchLike = fetch
): Promise<AdminApiResult<ServiceItem>> {
  const res = await fetchFn(`/api/services/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: apiClient.getAuthHeaders(true),
    body: JSON.stringify(payload),
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || body?.success !== true || !body.service) {
    const formatted = formatAdminApiError(res.status, body, 'Failed to update service');
    return { ok: false, status: res.status, ...formatted };
  }

  return { ok: true, status: res.status, data: body.service as ServiceItem };
}

export async function setAdminServiceActiveState(
  id: string,
  isActive: boolean,
  fetchFn: FetchLike = fetch
): Promise<AdminApiResult<ServiceItem>> {
  const res = await fetchFn(`/api/services/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: apiClient.getAuthHeaders(true),
    body: JSON.stringify({ isActive }),
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || body?.success !== true || !body.service) {
    const formatted = formatAdminApiError(res.status, body, 'Failed to update service status');
    return { ok: false, status: res.status, ...formatted };
  }

  return { ok: true, status: res.status, data: body.service as ServiceItem };
}

export async function deleteAdminService(
  id: string,
  fetchFn: FetchLike = fetch
): Promise<AdminApiResult<{ deletedId: string }>> {
  const res = await fetchFn(`/api/services/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
    headers: apiClient.getAuthHeaders(),
  });

  const body = await parseJsonSafe(res);
  if (!res.ok || body?.success !== true) {
    const formatted = formatAdminApiError(res.status, body, 'Failed to delete service');
    return { ok: false, status: res.status, ...formatted };
  }

  return {
    ok: true,
    status: res.status,
    data: { deletedId: typeof body.deletedId === 'string' ? body.deletedId : id },
  };
}
