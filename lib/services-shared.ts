import {
  ASTROLOGY_SERVICE_CATALOG,
  REIKI_SERVICE_CATALOG,
} from './service-catalog';

export const DEFAULT_ADMIN_SERVICES_LIMIT = 50;
export const MAX_SERVICE_SEARCH_LENGTH = 100;
export const MAX_SERVICE_FILTER_LENGTH = 100;

export const SERVICE_STATUS_FILTERS = ['all', 'active', 'inactive'] as const;
export type ServiceStatusFilter = (typeof SERVICE_STATUS_FILTERS)[number];

export interface ServiceItem {
  _id: string;
  title: string;
  category: string;
  subcategory: string;
  description: string;
  price: number;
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
    subcategories: [
      'Core Yoga Teaching',
      'Specialized & Therapeutic',
      'Holistic & Mindfulness',
      'Digital & Hybrid Services',
      'Retreats & Certifications',
      'Lifestyle & Merchandise',
    ],
  },
];

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
