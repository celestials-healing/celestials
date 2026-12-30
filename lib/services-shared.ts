import {
  ASTROLOGY_SERVICE_CATALOG,
  REIKI_SERVICE_CATALOG,
  YOGA_SERVICE_CATALOG,
} from './service-catalog';

export const DEFAULT_ADMIN_SERVICES_LIMIT = 50;
export const MAX_SERVICE_SEARCH_LENGTH = 100;
export const MAX_SERVICE_FILTER_LENGTH = 100;
export const MAX_SERVICE_DURATION_LENGTH = 80;
export const MAX_SERVICE_LEVEL_LENGTH = 60;
export const MAX_SERVICE_FEATURES_COUNT = 20;
export const MAX_SERVICE_FEATURE_LENGTH = 200;
export const MIN_SERVICE_SORT_ORDER = 0;
export const MAX_SERVICE_SORT_ORDER = 100000;

export const SERVICE_PRICING_MODES = ['fixed', 'contact', 'coming_soon'] as const;
export type ServicePricingMode = (typeof SERVICE_PRICING_MODES)[number];

export const SERVICE_CATEGORY_NAMES = ['Reiki', 'Astrology', 'Yoga'] as const;
export type CanonicalServiceCategoryName = (typeof SERVICE_CATEGORY_NAMES)[number];

export const SERVICE_STATUS_FILTERS = ['all', 'active', 'inactive'] as const;
export type ServiceStatusFilter = (typeof SERVICE_STATUS_FILTERS)[number];

export interface ServiceItem {
  _id: string;
  title: string;
  category: string;
  subcategory: string;
  description: string;
  pricingMode: ServicePricingMode;
  price: number;
  displayPrice: string;
  duration: string;
  level: string;
  features: string[];
  catalogId: string | null;
  sortOrder: number;
  imageUrls: string[];
  isActive: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ServiceCategoryOption {
  name: string;
  subcategories: string[];
}

export interface ServicesSummary {
  totalServices: number;
  activeServices: number;
  inactiveServices: number;
}

export interface ServicesPagination {
  page: number;
  limit: number;
  totalCount: number;
  totalPages: number;
}

export interface AdminServicesQueryState {
  category: string;
  subcategory: string;
  search: string;
  status: ServiceStatusFilter;
  page: number;
  limit: number;
}

export const EMPTY_SERVICES_SUMMARY: ServicesSummary = {
  totalServices: 0,
  activeServices: 0,
  inactiveServices: 0,
};

export const DEFAULT_ADMIN_SERVICES_QUERY: AdminServicesQueryState = {
  category: '',
  subcategory: '',
  search: '',
  status: 'all',
  page: 1,
  limit: DEFAULT_ADMIN_SERVICES_LIMIT,
};

export const DEFAULT_SERVICE_CATEGORIES: readonly ServiceCategoryOption[] = [
  {
    name: 'Reiki',
    subcategories: Object.values(REIKI_SERVICE_CATALOG).map((entry) => entry.title),
  },
  {
    name: 'Astrology',
    subcategories: Object.values(ASTROLOGY_SERVICE_CATALOG).map((entry) => entry.title),
  },
  {
    name: 'Yoga',
    subcategories: Object.values(YOGA_SERVICE_CATALOG).map((entry) => entry.title),
  },
];

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidServicePricingMode(value: unknown): value is ServicePricingMode {
  return (
    typeof value === 'string' &&
    (SERVICE_PRICING_MODES as readonly string[]).includes(value)
  );
}

/**
 * Resolves pricing mode with legacy fallback when older DB documents lack `pricingMode`.
 */
export function resolveNormalizedPricingMode(
  pricingMode: unknown,
  price: unknown
): ServicePricingMode {
  if (isValidServicePricingMode(pricingMode)) {
    return pricingMode;
  }
  return typeof price === 'number' && Number.isFinite(price) && price > 0
    ? 'fixed'
    : 'contact';
}

export function formatServiceDisplayPrice(
  pricingMode: ServicePricingMode,
  price: number
): string {
  if (pricingMode === 'coming_soon') {
    return 'Coming Soon';
  }
  if (pricingMode === 'contact') {
    return 'Contact Us';
  }
  const safePrice =
    typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : 0;
  return `₹${safePrice.toLocaleString('en-IN')}`;
}

export function findCanonicalServiceCategory(
  category: string
): ServiceCategoryOption | null {
  const normalized = category.trim().toLowerCase();
  if (!normalized) return null;
  return (
    DEFAULT_SERVICE_CATEGORIES.find(
      (entry) => entry.name.toLowerCase() === normalized
    ) ?? null
  );
}

export function findCanonicalServiceSubcategory(
  categoryOption: ServiceCategoryOption,
  subcategory: string
): string | null {
  const normalized = subcategory.trim().toLowerCase();
  if (!normalized) return null;
  return (
    categoryOption.subcategories.find(
      (sub) => sub.toLowerCase() === normalized
    ) ?? null
  );
}

export function getServicePricingModeLabel(mode: ServicePricingMode): string {
  switch (mode) {
    case 'fixed':
      return 'Fixed Price';
    case 'contact':
      return 'Contact Us';
    case 'coming_soon':
      return 'Coming Soon';
  }
}

/**
 * Merges configured service categories/subcategories with dynamic entries persisted
 * in the Services collection (case-insensitive deduplication, preserving insertion order).
 */
export function mergeServiceCategoryOptions(
  dynamicOptions: readonly ServiceCategoryOption[] = [],
  baseOptions: readonly ServiceCategoryOption[] = DEFAULT_SERVICE_CATEGORIES
): ServiceCategoryOption[] {
  const byCategoryKey = new Map<string, { name: string; subcategories: Map<string, string> }>();

  const addEntry = (catName: string, subs: readonly string[]) => {
    const trimmedCat = catName.trim();
    if (!trimmedCat) return;
    const catKey = trimmedCat.toLowerCase();
    let bucket = byCategoryKey.get(catKey);
    if (!bucket) {
      bucket = { name: trimmedCat, subcategories: new Map<string, string>() };
      byCategoryKey.set(catKey, bucket);
    }
    for (const sub of subs) {
      const trimmedSub = sub.trim();
      if (!trimmedSub) continue;
      const subKey = trimmedSub.toLowerCase();
      if (!bucket.subcategories.has(subKey)) {
        bucket.subcategories.set(subKey, trimmedSub);
      }
    }
  };

  for (const base of baseOptions) {
    addEntry(base.name, base.subcategories);
  }
  for (const dyn of dynamicOptions) {
    addEntry(dyn.name, dyn.subcategories);
  }

  return Array.from(byCategoryKey.values()).map((entry) => ({
    name: entry.name,
    subcategories: Array.from(entry.subcategories.values()),
  }));
}

export function buildAdminServicesQueryString(
  state: Partial<AdminServicesQueryState>
): string {
  const params = new URLSearchParams();
  const page = state.page && state.page >= 1 ? state.page : 1;
  const limit = state.limit && state.limit >= 1 ? state.limit : DEFAULT_ADMIN_SERVICES_LIMIT;

  params.set('page', String(page));
  params.set('limit', String(limit));

  const category = typeof state.category === 'string' ? state.category.trim() : '';
  const subcategory = typeof state.subcategory === 'string' ? state.subcategory.trim() : '';
  const search = typeof state.search === 'string' ? state.search.trim() : '';
  const status = state.status && SERVICE_STATUS_FILTERS.includes(state.status)
    ? state.status
    : 'all';

  if (category) {
    params.set('category', category);
    if (subcategory) {
      params.set('subcategory', subcategory);
    }
  }
  if (search) {
    params.set('search', search);
  }
  if (status !== 'all') {
    params.set('status', status);
  }

  return params.toString();
}
