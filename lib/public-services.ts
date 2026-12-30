import { connectToDatabase } from '@/lib/mongodb';
import Service from '@/models/Service';
import {
  findCanonicalServiceCategory,
  type CanonicalServiceCategoryName,
} from './services-shared';
import {
  normalizePublicServiceItem,
  type PublicServiceCardItem,
  type PublicServicesLoadResult,
  type RawPublicServiceSource,
} from './public-services-shared';
import { sanitizeErrorForLog } from './validation';

export * from './public-services-shared';

interface RawSortableServiceSource extends RawPublicServiceSource {
  createdAt?: Date | string;
}

export interface PublicServicesLoaderDeps {
  connectDb: () => Promise<unknown>;
  findActiveByCategory: (
    category: CanonicalServiceCategoryName
  ) => Promise<RawSortableServiceSource[]>;
}

const defaultDeps: PublicServicesLoaderDeps = {
  connectDb: () => connectToDatabase(),
  findActiveByCategory: (category) =>
    Service.find({
      isActive: true,
      category,
    })
      .sort({ sortOrder: 1, createdAt: 1, _id: 1 })
      .select(
        '_id catalogId title category subcategory description duration level features pricingMode price sortOrder isActive createdAt'
      )
      .lean<RawSortableServiceSource[]>(),
};

function toTimestampMs(value: Date | string | undefined): number {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Loads active services for a single canonical category (`Reiki`, `Astrology`, or `Yoga`)
 * directly from MongoDB on the server in a single indexed query matching `service_public_category_lookup`.
 * Fails gracefully without exposing raw database errors or returning stale fallback items.
 */
export async function getPublicServicesByCategory(
  category: CanonicalServiceCategoryName,
  overrides: Partial<PublicServicesLoaderDeps> = {}
): Promise<PublicServicesLoadResult> {
  const deps: PublicServicesLoaderDeps = { ...defaultDeps, ...overrides };

  const canonicalCategory = findCanonicalServiceCategory(category)?.name as
    | CanonicalServiceCategoryName
    | undefined;
  if (!canonicalCategory || canonicalCategory !== category) {
    return {
      category,
      services: [],
      ok: false,
      errorMessage: 'Unsupported service category requested.',
    };
  }

  try {
    await deps.connectDb();
    const rawDocs = await deps.findActiveByCategory(canonicalCategory);

    const normalizedWithMeta: Array<{
      item: PublicServiceCardItem;
      createdAtMs: number;
    }> = [];

    for (const doc of rawDocs) {
      const normalized = normalizePublicServiceItem(doc, category);
      if (!normalized) continue;
      normalizedWithMeta.push({
        item: normalized,
        createdAtMs: toTimestampMs(doc.createdAt),
      });
    }

    normalizedWithMeta.sort((a, b) => {
      if (a.item.sortOrder !== b.item.sortOrder) {
        return a.item.sortOrder - b.item.sortOrder;
      }
      if (a.createdAtMs !== b.createdAtMs) {
        return a.createdAtMs - b.createdAtMs;
      }
      return a.item._id.localeCompare(b.item._id);
    });

    return {
      category,
      services: normalizedWithMeta.map((entry) => entry.item),
      ok: true,
      errorMessage: null,
    };
  } catch (error) {
    console.error(
      `Error fetching public ${category} services:`,
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return {
      category,
      services: [],
      ok: false,
      errorMessage:
        'Unable to load services right now. Please refresh the page or contact us for assistance.',
    };
  }
}
