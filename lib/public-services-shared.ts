import {
  DEFAULT_SERVICE_CATEGORIES,
  findCanonicalServiceCategory,
  findCanonicalServiceSubcategory,
  formatServiceDisplayPrice,
  isValidServicePricingMode,
  resolveNormalizedPricingMode,
  type CanonicalServiceCategoryName,
  type ServicePricingMode,
} from './services-shared';

export interface PublicServiceCardItem {
  _id: string;
  catalogId: string | null;
  title: string;
  category: CanonicalServiceCategoryName;
  subcategory: string;
  description: string;
  duration: string;
  level: string;
  features: string[];
  pricingMode: ServicePricingMode;
  price: number;
  displayPrice: string;
  sortOrder: number;
}

export interface PublicServicesLoadResult {
  category: CanonicalServiceCategoryName;
  services: PublicServiceCardItem[];
  ok: boolean;
  errorMessage: string | null;
}

export type PublicServiceCtaAction =
  | {
      kind: 'checkout';
      itemType: 'reiki-service' | 'astrology-service' | 'yoga-service';
      itemId: string;
    }
  | { kind: 'coming_soon' }
  | { kind: 'contact'; isTemporaryCheckoutFallback: boolean };

export interface RawPublicServiceSource {
  _id: { toString(): string } | string;
  catalogId?: unknown;
  title?: unknown;
  category?: unknown;
  subcategory?: unknown;
  description?: unknown;
  duration?: unknown;
  level?: unknown;
  features?: unknown;
  pricingMode?: unknown;
  price?: unknown;
  sortOrder?: unknown;
  isActive?: unknown;
}

/**
 * Normalizes a service record into a serializable public card payload without
 * internal Mongo metadata or image fields. Returns null if inactive or invalid category.
 */
export function normalizePublicServiceItem(
  doc: RawPublicServiceSource,
  expectedCategory?: CanonicalServiceCategoryName
): PublicServiceCardItem | null {
  // Explicitly require boolean `isActive: true` so archived, inactive, or malformed rows never leak.
  if (!doc || doc.isActive !== true) {
    return null;
  }

  const rawCat = typeof doc.category === 'string' ? doc.category.trim() : '';
  const canonicalCatOpt = findCanonicalServiceCategory(rawCat);
  if (!canonicalCatOpt || canonicalCatOpt.name !== rawCat) {
    return null;
  }

  const canonicalCategory = canonicalCatOpt.name as CanonicalServiceCategoryName;
  if (expectedCategory && canonicalCategory !== expectedCategory) {
    return null;
  }

  const rawSub = typeof doc.subcategory === 'string' ? doc.subcategory.trim() : '';
  const canonicalSub = findCanonicalServiceSubcategory(canonicalCatOpt, rawSub);
  if (!canonicalSub || canonicalSub !== rawSub) {
    return null;
  }

  const title = typeof doc.title === 'string' ? doc.title.trim() : '';
  const description = typeof doc.description === 'string' ? doc.description.trim() : '';
  if (!title || !description) {
    return null;
  }

  if (
    'pricingMode' in doc &&
    doc.pricingMode !== undefined &&
    !isValidServicePricingMode(doc.pricingMode)
  ) {
    return null;
  }

  const pricingMode = resolveNormalizedPricingMode(doc.pricingMode, doc.price);
  let price = 0;
  if (pricingMode === 'fixed') {
    if (typeof doc.price !== 'number' || !Number.isFinite(doc.price) || doc.price <= 0) {
      return null;
    }
    price = doc.price;
  }

  const features = Array.isArray(doc.features)
    ? doc.features
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];

  return {
    _id: typeof doc._id === 'string' ? doc._id : doc._id.toString(),
    catalogId:
      typeof doc.catalogId === 'string' && doc.catalogId.trim()
        ? doc.catalogId.trim()
        : null,
    title,
    category: canonicalCategory,
    subcategory: canonicalSub,
    description,
    duration: typeof doc.duration === 'string' ? doc.duration.trim() : '',
    level: typeof doc.level === 'string' ? doc.level.trim() : '',
    features,
    pricingMode,
    price,
    displayPrice: formatServiceDisplayPrice(pricingMode, price),
    sortOrder:
      typeof doc.sortOrder === 'number' && Number.isFinite(doc.sortOrder)
        ? Math.trunc(doc.sortOrder)
        : 0,
  };
}

/**
 * Groups public services into the exact ordered canonical subcategories for a category.
 * Any unexpected legacy subcategory under that category is preserved cleanly without mixing categories.
 */
export function groupPublicServicesBySubcategory(
  category: CanonicalServiceCategoryName,
  services: readonly PublicServiceCardItem[]
): Map<string, PublicServiceCardItem[]> {
  const grouped = new Map<string, PublicServiceCardItem[]>();
  const categoryDef = DEFAULT_SERVICE_CATEGORIES.find(
    (entry) => entry.name === category
  );

  if (categoryDef) {
    for (const sub of categoryDef.subcategories) {
      grouped.set(sub, []);
    }
  }

  for (const service of services) {
    if (service.category !== category) continue;
    const matchedSub =
      (categoryDef &&
        findCanonicalServiceSubcategory(categoryDef, service.subcategory)) ??
      service.subcategory;
    const bucket = grouped.get(matchedSub) ?? [];
    bucket.push(service);
    grouped.set(matchedSub, bucket);
  }

  return grouped;
}

const SERVICE_CATEGORY_TO_ITEM_TYPE: Record<
  CanonicalServiceCategoryName,
  'reiki-service' | 'astrology-service' | 'yoga-service'
> = {
  Reiki: 'reiki-service',
  Astrology: 'astrology-service',
  Yoga: 'yoga-service',
};

/**
 * Determines public CTA behaviour:
 * - Active fixed-price Reiki, Astrology, and Yoga services with valid positive INR price use CheckoutButton
 *   (preserving historical catalogId where present, or MongoDB _id for newly created services).
 * - Coming Soon never triggers payment.
 * - Contact Us uses Contact Us enquiry flow (never Razorpay checkout).
 * - Invalid fixed-price records never display Buy Now.
 */
export function resolvePublicServiceCtaAction(
  service: Pick<PublicServiceCardItem, 'category' | 'pricingMode' | 'price' | 'catalogId'> & {
    _id?: string;
    isActive?: boolean;
  }
): PublicServiceCtaAction {
  if ('isActive' in service && service.isActive !== true) {
    return { kind: 'contact', isTemporaryCheckoutFallback: false };
  }

  if (service.pricingMode === 'coming_soon') {
    return { kind: 'coming_soon' };
  }

  if (
    service.pricingMode === 'fixed' &&
    typeof service.price === 'number' &&
    Number.isFinite(service.price) &&
    service.price > 0
  ) {
    const itemType = SERVICE_CATEGORY_TO_ITEM_TYPE[service.category];
    const checkoutItemId =
      typeof service.catalogId === 'string' && service.catalogId.trim()
        ? service.catalogId.trim()
        : service._id;
    if (itemType && checkoutItemId) {
      return {
        kind: 'checkout',
        itemType,
        itemId: checkoutItemId,
      };
    }
  }

  return { kind: 'contact', isTemporaryCheckoutFallback: false };
}

function normalizeBadgeComparisonLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\bhrs?\b/g, 'hour')
    .replace(/\bhours\b/g, 'hour')
    .replace(/\bmins?\b/g, 'minute')
    .replace(/\bminutes\b/g, 'minute')
    .replace(/[-_\s]+/g, ' ')
    .trim();
}

/**
 * Returns the level badge label to display on a public service card,
 * hiding empty values and suppressing legacy duration strings stored in `level`
 * so duration renders only under the price.
 */
export function resolvePublicServiceLevelBadge(
  level: string,
  duration: string
): string {
  const trimmedLevel = typeof level === 'string' ? level.trim() : '';
  if (!trimmedLevel) {
    return '';
  }

  const trimmedDuration = typeof duration === 'string' ? duration.trim() : '';
  if (
    trimmedDuration &&
    normalizeBadgeComparisonLabel(trimmedLevel) ===
      normalizeBadgeComparisonLabel(trimmedDuration)
  ) {
    return '';
  }

  return trimmedLevel;
}

const CONTACT_GENERIC_PER_UNIT_REGEX =
  /^per\s+(?:class|session)(?:\s*\/\s*(?:class|session))?$/i;

/**
 * Returns the duration text displayed beneath the price on a public card,
 * omitting generic "Per Class" / "Per Session" unit labels on Contact Us cards.
 */
export function resolvePublicServiceDurationLabel(
  duration: string,
  pricingMode: ServicePricingMode
): string {
  const trimmedDuration = typeof duration === 'string' ? duration.trim() : '';
  if (!trimmedDuration) {
    return '';
  }

  if (
    pricingMode === 'contact' &&
    CONTACT_GENERIC_PER_UNIT_REGEX.test(trimmedDuration)
  ) {
    return '';
  }

  return trimmedDuration;
}
