import {
  ASTROLOGY_SERVICE_CATALOG,
  OBSOLETE_SERVICE_CATALOG_IDS,
  REIKI_SERVICE_CATALOG,
  YOGA_SERVICE_CATALOG,
  type CatalogCategoryDefinition,
  type CatalogServiceInput,
  type ExtendedServiceDomain,
} from './service-catalog';
import {
  DEFAULT_SERVICE_CATEGORIES,
  MAX_SERVICE_DURATION_LENGTH,
  MAX_SERVICE_FEATURES_COUNT,
  MAX_SERVICE_FEATURE_LENGTH,
  MAX_SERVICE_LEVEL_LENGTH,
  MAX_SERVICE_SORT_ORDER,
  findCanonicalServiceCategory,
  findCanonicalServiceSubcategory,
  isValidServicePricingMode,
  type CanonicalServiceCategoryName,
  type ServicePricingMode,
} from './services-shared';

export interface SeedServiceDefinition {
  catalogId: string;
  title: string;
  category: CanonicalServiceCategoryName;
  subcategory: string;
  description: string;
  duration: string;
  level: string;
  features: readonly string[];
  pricingMode: ServicePricingMode;
  price: number;
  sortOrder: number;
}

export interface SeedCatalogInventorySummary {
  total: number;
  byCategory: Record<CanonicalServiceCategoryName, number>;
  bySubcategory: Array<{
    category: CanonicalServiceCategoryName;
    subcategory: string;
    count: number;
    fixed: number;
    contact: number;
    comingSoon: number;
  }>;
  byPricingMode: {
    fixed: number;
    contact: number;
    coming_soon: number;
  };
  pricingByCategory: Record<
    CanonicalServiceCategoryName,
    { fixed: number; contact: number; coming_soon: number }
  >;
}

export const EXPECTED_SEED_SERVICE_COUNTS = {
  total: 114,
  categories: {
    Reiki: 38,
    Astrology: 38,
    Yoga: 38,
  } as const satisfies Record<CanonicalServiceCategoryName, number>,
  subcategoriesPerCategory: {
    Reiki: 5,
    Astrology: 5,
    Yoga: 5,
  } as const satisfies Record<CanonicalServiceCategoryName, number>,
} as const;

export const OBSOLETE_SEED_SERVICE_IDS = OBSOLETE_SERVICE_CATALOG_IDS;

const OBJECT_ID_HEX_RE = /^[a-f0-9]{24}$/i;
const STABLE_CATALOG_ID_RE = /^(reiki|astrology|yoga)-[a-z0-9]+-[a-z0-9-]+$/;

function resolveCatalogPricing(input: CatalogServiceInput): {
  pricingMode: ServicePricingMode;
  price: number;
} {
  if (typeof input.price === 'number' && Number.isFinite(input.price) && input.price > 0) {
    if (
      input.displayPrice === 'Contact Us' ||
      input.displayPrice === 'Coming Soon'
    ) {
      throw new Error(
        `Conflicting price (${input.price}) and displayPrice (${input.displayPrice}) for "${input.id}"`
      );
    }
    return { pricingMode: 'fixed', price: input.price };
  }

  if (input.price !== 0) {
    throw new Error(
      `Invalid non-positive price (${String(input.price)}) for "${input.id}"`
    );
  }

  if (input.displayPrice === 'Coming Soon') {
    return { pricingMode: 'coming_soon', price: 0 };
  }

  if (input.displayPrice === 'Contact Us') {
    return { pricingMode: 'contact', price: 0 };
  }

  throw new Error(
    `Unsupported displayPrice "${input.displayPrice}" for zero-priced service "${input.id}"`
  );
}

function buildDomainEntries(
  domain: ExtendedServiceDomain,
  categoryName: CanonicalServiceCategoryName,
  catalog: Record<string, CatalogCategoryDefinition>
): SeedServiceDefinition[] {
  const entries: SeedServiceDefinition[] = [];

  for (const [subKey, categoryDef] of Object.entries(catalog)) {
    categoryDef.services.forEach((service, index) => {
      const { pricingMode, price } = resolveCatalogPricing(service);
      const expectedPrefix = `${domain}-${subKey}-`;
      if (!service.id.startsWith(expectedPrefix)) {
        throw new Error(
          `Service "${service.id}" does not start with expected prefix "${expectedPrefix}"`
        );
      }

      entries.push({
        catalogId: service.id,
        title: service.name,
        category: categoryName,
        subcategory: categoryDef.title,
        description: service.description,
        duration: service.duration,
        level: service.level,
        features: [...service.features],
        pricingMode,
        price,
        sortOrder: index + 1,
      });
    });
  }

  return entries;
}

export const CENTRALIZED_SERVICES_CATALOG: readonly SeedServiceDefinition[] = [
  ...buildDomainEntries('reiki', 'Reiki', REIKI_SERVICE_CATALOG),
  ...buildDomainEntries('astrology', 'Astrology', ASTROLOGY_SERVICE_CATALOG),
  ...buildDomainEntries('yoga', 'Yoga', YOGA_SERVICE_CATALOG),
];

export const CENTRALIZED_SERVICES_BY_CATALOG_ID: ReadonlyMap<string, SeedServiceDefinition> =
  new Map(CENTRALIZED_SERVICES_CATALOG.map((item) => [item.catalogId, item]));

export function summarizeCentralizedServiceCatalog(
  catalog: readonly SeedServiceDefinition[] = CENTRALIZED_SERVICES_CATALOG
): SeedCatalogInventorySummary {
  const byCategory: Record<CanonicalServiceCategoryName, number> = {
    Reiki: 0,
    Astrology: 0,
    Yoga: 0,
  };
  const pricingByCategory: Record<
    CanonicalServiceCategoryName,
    { fixed: number; contact: number; coming_soon: number }
  > = {
    Reiki: { fixed: 0, contact: 0, coming_soon: 0 },
    Astrology: { fixed: 0, contact: 0, coming_soon: 0 },
    Yoga: { fixed: 0, contact: 0, coming_soon: 0 },
  };
  const byPricingMode = { fixed: 0, contact: 0, coming_soon: 0 };
  const subMap = new Map<
    string,
    {
      category: CanonicalServiceCategoryName;
      subcategory: string;
      count: number;
      fixed: number;
      contact: number;
      comingSoon: number;
    }
  >();

  for (const item of catalog) {
    byCategory[item.category] = (byCategory[item.category] ?? 0) + 1;
    byPricingMode[item.pricingMode] += 1;
    pricingByCategory[item.category][item.pricingMode] += 1;

    const subBucketKey = `${item.category}::${item.subcategory}`;
    let bucket = subMap.get(subBucketKey);
    if (!bucket) {
      bucket = {
        category: item.category,
        subcategory: item.subcategory,
        count: 0,
        fixed: 0,
        contact: 0,
        comingSoon: 0,
      };
      subMap.set(subBucketKey, bucket);
    }
    bucket.count += 1;
    if (item.pricingMode === 'fixed') bucket.fixed += 1;
    if (item.pricingMode === 'contact') bucket.contact += 1;
    if (item.pricingMode === 'coming_soon') bucket.comingSoon += 1;
  }

  return {
    total: catalog.length,
    byCategory,
    bySubcategory: Array.from(subMap.values()),
    byPricingMode,
    pricingByCategory,
  };
}

/**
 * Pure, database-free validation utility confirming structural, pricing, category/subcategory,
 * identifier, feature-order, and safety invariants across the centralized 114-service catalogue.
 * Fails loudly with actionable errors on any mismatch.
 */
export function validateCentralizedServiceCatalog(
  catalog: readonly SeedServiceDefinition[] = CENTRALIZED_SERVICES_CATALOG
): SeedCatalogInventorySummary {
  const errors: string[] = [];
  const seenCatalogIds = new Set<string>();
  const seenTitleCatSub = new Set<string>();
  const sortOrdersBySubcategory = new Map<string, number[]>();

  if (catalog.length !== EXPECTED_SEED_SERVICE_COUNTS.total) {
    errors.push(
      `Expected ${EXPECTED_SEED_SERVICE_COUNTS.total} total services, found ${catalog.length}.`
    );
  }

  for (let i = 0; i < catalog.length; i += 1) {
    const item = catalog[i] as SeedServiceDefinition & Record<string, unknown>;
    const label = `entry[${i}] (${item?.catalogId || item?.title || 'unknown'})`;

    if ('imageUrls' in item || 'images' in item) {
      errors.push(`${label}: unexpected image field present on centralized service definition.`);
    }

    if (typeof item.catalogId !== 'string' || !item.catalogId.trim()) {
      errors.push(`${label}: catalogId must be a non-empty string.`);
    } else {
      if (OBJECT_ID_HEX_RE.test(item.catalogId)) {
        errors.push(`${label}: catalogId must not be a MongoDB ObjectId.`);
      }
      if (!STABLE_CATALOG_ID_RE.test(item.catalogId)) {
        errors.push(
          `${label}: catalogId "${item.catalogId}" must match "<domain>-<subcategory>-<slug>".`
        );
      }
      if (seenCatalogIds.has(item.catalogId)) {
        errors.push(`${label}: duplicate catalogId "${item.catalogId}".`);
      }
      seenCatalogIds.add(item.catalogId);
    }

    const catOpt = findCanonicalServiceCategory(item.category);
    if (!catOpt || catOpt.name !== item.category) {
      errors.push(`${label}: invalid canonical category "${String(item.category)}".`);
    } else {
      const expectedPrefix = `${catOpt.name.toLowerCase()}-`;
      if (!item.catalogId.startsWith(expectedPrefix)) {
        errors.push(
          `${label}: catalogId "${item.catalogId}" does not match category "${catOpt.name}".`
        );
      }

      const canonicalSub = findCanonicalServiceSubcategory(catOpt, item.subcategory);
      if (!canonicalSub || canonicalSub !== item.subcategory) {
        errors.push(
          `${label}: subcategory "${String(item.subcategory)}" does not belong to "${catOpt.name}".`
        );
      }
    }

    const trimmedTitle = typeof item.title === 'string' ? item.title.trim() : '';
    if (trimmedTitle.length < 2 || trimmedTitle.length > 200 || trimmedTitle !== item.title) {
      errors.push(`${label}: title must be a trimmed string between 2 and 200 characters.`);
    }

    const dupKey = `${item.category}::${item.subcategory}::${trimmedTitle.toLowerCase()}`;
    if (seenTitleCatSub.has(dupKey)) {
      errors.push(
        `${label}: duplicate title "${trimmedTitle}" within "${item.category} -> ${item.subcategory}".`
      );
    }
    seenTitleCatSub.add(dupKey);

    const trimmedDesc = typeof item.description === 'string' ? item.description.trim() : '';
    if (trimmedDesc.length < 2 || trimmedDesc.length > 10000 || trimmedDesc !== item.description) {
      errors.push(`${label}: description must be a trimmed string between 2 and 10000 characters.`);
    }

    if (
      typeof item.duration !== 'string' ||
      !item.duration.trim() ||
      item.duration.trim().length > MAX_SERVICE_DURATION_LENGTH
    ) {
      errors.push(`${label}: duration must be a non-empty string <= ${MAX_SERVICE_DURATION_LENGTH} chars.`);
    }

    if (
      typeof item.level !== 'string' ||
      !item.level.trim() ||
      item.level.trim().length > MAX_SERVICE_LEVEL_LENGTH
    ) {
      errors.push(`${label}: level must be a non-empty string <= ${MAX_SERVICE_LEVEL_LENGTH} chars.`);
    }

    if (!Array.isArray(item.features) || item.features.length === 0) {
      errors.push(`${label}: features must be a non-empty array.`);
    } else if (item.features.length > MAX_SERVICE_FEATURES_COUNT) {
      errors.push(`${label}: features cannot exceed ${MAX_SERVICE_FEATURES_COUNT} items.`);
    } else {
      item.features.forEach((feat, fIdx) => {
        if (
          typeof feat !== 'string' ||
          !feat.trim() ||
          feat.trim().length > MAX_SERVICE_FEATURE_LENGTH
        ) {
          errors.push(`${label}: feature[${fIdx}] is empty or exceeds ${MAX_SERVICE_FEATURE_LENGTH} chars.`);
        }
      });
    }

    if (!isValidServicePricingMode(item.pricingMode)) {
      errors.push(`${label}: invalid pricingMode "${String(item.pricingMode)}".`);
    } else if (item.pricingMode === 'fixed') {
      if (
        typeof item.price !== 'number' ||
        !Number.isFinite(item.price) ||
        item.price <= 0 ||
        Math.abs(item.price * 100 - Math.round(item.price * 100)) > 1e-6
      ) {
        errors.push(`${label}: fixed pricingMode requires a positive finite INR price.`);
      }
    } else if (item.price !== 0) {
      errors.push(`${label}: ${item.pricingMode} pricingMode must have normalized price 0.`);
    }

    if (
      typeof item.sortOrder !== 'number' ||
      !Number.isInteger(item.sortOrder) ||
      item.sortOrder < 1 ||
      item.sortOrder > MAX_SERVICE_SORT_ORDER
    ) {
      errors.push(`${label}: sortOrder must be an integer >= 1.`);
    } else {
      const bucketKey = `${item.category}::${item.subcategory}`;
      const orders = sortOrdersBySubcategory.get(bucketKey) ?? [];
      orders.push(item.sortOrder);
      sortOrdersBySubcategory.set(bucketKey, orders);
    }
  }

  for (const [bucketKey, orders] of sortOrdersBySubcategory.entries()) {
    for (let idx = 0; idx < orders.length; idx += 1) {
      if (orders[idx] !== idx + 1) {
        errors.push(
          `Subcategory "${bucketKey}" sortOrder sequence expected ${idx + 1} at position ${idx}, got ${orders[idx]}.`
        );
        break;
      }
    }
  }

  const summary = summarizeCentralizedServiceCatalog(catalog);

  for (const catName of ['Reiki', 'Astrology', 'Yoga'] as const) {
    if (summary.byCategory[catName] !== EXPECTED_SEED_SERVICE_COUNTS.categories[catName]) {
      errors.push(
        `Category "${catName}" expected ${EXPECTED_SEED_SERVICE_COUNTS.categories[catName]} services, found ${summary.byCategory[catName]}.`
      );
    }

    const expectedSubCount = EXPECTED_SEED_SERVICE_COUNTS.subcategoriesPerCategory[catName];
    const actualSubEntries = summary.bySubcategory.filter((s) => s.category === catName);
    if (actualSubEntries.length !== expectedSubCount) {
      errors.push(
        `Category "${catName}" expected ${expectedSubCount} subcategories, found ${actualSubEntries.length}.`
      );
    }

    const configuredSubs =
      DEFAULT_SERVICE_CATEGORIES.find((d) => d.name === catName)?.subcategories ?? [];
    for (const sub of configuredSubs) {
      if (!actualSubEntries.some((entry) => entry.subcategory === sub)) {
        errors.push(`Missing configured subcategory "${sub}" under "${catName}".`);
      }
    }
  }

  if (summary.byPricingMode.contact + summary.byPricingMode.coming_soon + summary.byPricingMode.fixed !== catalog.length) {
    errors.push('Pricing mode totals do not sum to total catalog length.');
  }

  if (errors.length > 0) {
    throw new Error(`Centralized service catalog validation failed:\n- ${errors.join('\n- ')}`);
  }

  return summary;
}
