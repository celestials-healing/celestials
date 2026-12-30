import type { Model } from 'mongoose';
import {
  SERVICE_CATALOG_ID_INDEX_KEY,
  SERVICE_CATALOG_ID_INDEX_OPTIONS,
  SERVICE_PUBLIC_CATEGORY_INDEX_KEY,
  type IService,
  type IServiceLean,
} from '../models/Service';
import {
  PROTECTED_DB_NAMES,
  SAFE_DISPOSABLE_DB_NAME_RE,
  LOOPBACK_DB_HOSTS,
  extractMongoDbName,
  redactMongoDbIdentity,
} from './disposable-db-guard';
import {
  CENTRALIZED_SERVICES_CATALOG,
  validateCentralizedServiceCatalog,
  type SeedServiceDefinition,
} from './service-seed-catalog';

export const SERVICE_PUBLIC_CATEGORY_INDEX_NAME = 'service_public_category_lookup';

export interface ServiceIndexMetadata {
  name?: string;
  key?: Record<string, unknown>;
  unique?: boolean;
  partialFilterExpression?: Record<string, unknown>;
}

export interface ServiceIndexInspection {
  collectionExists: boolean;
  indexNames: string[];
  hasUniqueCatalogIdIndex: boolean;
  hasPublicCategoryIndex: boolean;
  conflictingCatalogIdIndex: boolean;
  missingRequiredIndexes: string[];
}

export interface ExistingServiceSnapshot {
  _id: string;
  catalogId?: string | null;
  title: string;
  category: string;
  subcategory: string;
  isActive?: boolean;
}

export interface SeedConflictItem {
  catalogId: string;
  title: string;
  category: string;
  subcategory: string;
  matchedIds: string[];
  reason: string;
}

export interface SeedLegacyMatchItem {
  catalogId: string;
  existingRecordId: string;
  title: string;
  category: string;
  subcategory: string;
  reason: string;
}

export interface SeedExistingMatchItem {
  catalogId: string;
  existingRecordId: string;
  title: string;
}

export interface SeedWriteErrorSummary {
  index: number;
  code: number | null;
  message: string;
}

export interface ServiceSeedPreflightReport {
  totalCatalogEntries: number;
  plannedInserts: SeedServiceDefinition[];
  existingIds: SeedExistingMatchItem[];
  legacyMatches: SeedLegacyMatchItem[];
  conflicts: SeedConflictItem[];
  indexStatus: ServiceIndexInspection;
  canApply: boolean;
  blockReasons: string[];
}

export interface ServiceSeedExecutionResult {
  ok: boolean;
  mode: 'dry-run' | 'apply';
  status:
    | 'DRY_RUN_READY'
    | 'DRY_RUN_BLOCKED'
    | 'BLOCKED'
    | 'UP_TO_DATE'
    | 'APPLIED'
    | 'PARTIAL_FAILURE';
  insertedCount: number;
  matchedExistingCount: number;
  writeErrors: SeedWriteErrorSummary[];
  preflight: ServiceSeedPreflightReport;
}

export interface ServiceSeedRepository {
  inspectIndexes: () => Promise<ServiceIndexInspection>;
  listExistingServices: () => Promise<ExistingServiceSnapshot[]>;
  bulkInsertCatalogEntries: (
    entries: readonly SeedServiceDefinition[]
  ) => Promise<{
    upsertedCount: number;
    matchedCount: number;
    writeErrors: SeedWriteErrorSummary[];
  }>;
}

export interface RunServiceSeedOptions {
  apply?: boolean;
  confirmTargetDb?: string;
  expectedTargetDb?: string;
  catalog?: readonly SeedServiceDefinition[];
}

function normalizeText(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isCatalogIdPartialUniqueIndex(idx: ServiceIndexMetadata): boolean {
  if (!idx.key || typeof idx.key !== 'object') return false;
  const keys = Object.keys(idx.key);
  if (keys.length !== 1 || keys[0] !== 'catalogId' || idx.key.catalogId !== 1) {
    return false;
  }
  if (idx.unique !== true) {
    return false;
  }
  const pfe = idx.partialFilterExpression;
  if (!pfe || typeof pfe !== 'object') {
    return false;
  }
  const catalogFilter = pfe.catalogId as Record<string, unknown> | undefined;
  return Boolean(
    catalogFilter &&
      typeof catalogFilter === 'object' &&
      catalogFilter.$type === 'string'
  );
}

function isConflictingCatalogIdIndex(idx: ServiceIndexMetadata): boolean {
  if (!idx.key || typeof idx.key !== 'object') return false;
  const keys = Object.keys(idx.key);
  if (keys.length !== 1 || keys[0] !== 'catalogId') {
    return false;
  }
  return !isCatalogIdPartialUniqueIndex(idx);
}

function isPublicCategoryLookupIndex(idx: ServiceIndexMetadata): boolean {
  if (!idx.key || typeof idx.key !== 'object') return false;
  const entries = Object.entries(idx.key);
  return (
    entries.length === 4 &&
    entries[0][0] === 'isActive' &&
    entries[0][1] === 1 &&
    entries[1][0] === 'category' &&
    entries[1][1] === 1 &&
    entries[2][0] === 'sortOrder' &&
    entries[2][1] === 1 &&
    entries[3][0] === 'createdAt' &&
    entries[3][1] === 1
  );
}

export function evaluateServiceIndexes(
  indexes: readonly ServiceIndexMetadata[],
  collectionExists = true
): ServiceIndexInspection {
  const indexNames = indexes
    .map((idx) => (typeof idx.name === 'string' ? idx.name : ''))
    .filter(Boolean);

  const hasUniqueCatalogIdIndex = indexes.some(isCatalogIdPartialUniqueIndex);
  const hasPublicCategoryIndex = indexes.some(isPublicCategoryLookupIndex);
  const conflictingCatalogIdIndex = indexes.some(isConflictingCatalogIdIndex);

  const missingRequiredIndexes: string[] = [];
  if (!hasUniqueCatalogIdIndex) {
    missingRequiredIndexes.push(SERVICE_CATALOG_ID_INDEX_OPTIONS.name);
  }
  if (!hasPublicCategoryIndex) {
    missingRequiredIndexes.push(SERVICE_PUBLIC_CATEGORY_INDEX_NAME);
  }

  return {
    collectionExists,
    indexNames,
    hasUniqueCatalogIdIndex,
    hasPublicCategoryIndex,
    conflictingCatalogIdIndex,
    missingRequiredIndexes,
  };
}

/**
 * Inspects indexes on a Service collection without calling syncIndexes() or mutating anything.
 */
export async function inspectServiceCollectionIndexes(
  serviceModel: Model<IService>
): Promise<ServiceIndexInspection> {
  try {
    const rawIndexes = (await serviceModel.collection.indexes()) as ServiceIndexMetadata[];
    return evaluateServiceIndexes(rawIndexes, true);
  } catch (error) {
    const errObj = error as { codeName?: string; code?: number };
    if (errObj?.codeName === 'NamespaceNotFound' || errObj?.code === 26) {
      return evaluateServiceIndexes([], false);
    }
    throw error;
  }
}

/**
 * Creates only the required explicit Service indexes via collection.createIndex().
 * Never calls syncIndexes() and never drops existing indexes.
 * Use ONLY against approved targets or isolated disposable test databases.
 */
export async function ensureServiceSeedIndexes(
  serviceModel: Model<IService>
): Promise<ServiceIndexInspection> {
  await serviceModel.collection.createIndex(
    SERVICE_CATALOG_ID_INDEX_KEY,
    SERVICE_CATALOG_ID_INDEX_OPTIONS
  );
  await serviceModel.collection.createIndex(SERVICE_PUBLIC_CATEGORY_INDEX_KEY, {
    name: SERVICE_PUBLIC_CATEGORY_INDEX_NAME,
  });
  return inspectServiceCollectionIndexes(serviceModel);
}

/**
 * Validates target database URI for seed CLI / isolated runs.
 * During this phase, refuses protected names (`celestials`, `production`, `admin`, `local`, `config`),
 * non-loopback hosts, mongodb+srv://, credentials, multi-host strings, and query parameters.
 */
export function validateSeedTargetUri(
  rawUri: unknown,
  options: {
    requireDisposableName?: boolean;
    primaryEnvUri?: string;
  } = {}
):
  | { ok: true; uri: string; dbName: string; host: string; redacted: string }
  | { ok: false; reason: string } {
  if (typeof rawUri !== 'string') {
    return { ok: false, reason: 'Target MongoDB URI must be a non-empty string' };
  }

  const trimmed = rawUri.trim();
  if (!trimmed || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return { ok: false, reason: 'Target MongoDB URI is empty or contains invalid characters' };
  }

  if (trimmed.toLowerCase().startsWith('mongodb+srv://')) {
    return { ok: false, reason: 'mongodb+srv:// URIs are blocked for this phase' };
  }

  const schemeEnd = trimmed.indexOf('://');
  if (schemeEnd === -1) {
    return { ok: false, reason: 'Target URI must include mongodb:// protocol' };
  }

  const afterScheme = trimmed.slice(schemeEnd + 3);
  const authority = afterScheme.split(/[/?#]/, 1)[0] || '';
  if (authority.includes(',') || authority.includes('@')) {
    return {
      ok: false,
      reason: 'Target URI must specify a single loopback host without embedded credentials',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Target URI is malformed' };
  }

  if (parsed.protocol !== 'mongodb:') {
    return { ok: false, reason: 'Target URI must use mongodb:// protocol' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Target URI must not contain embedded credentials' };
  }

  if (parsed.search || parsed.hash) {
    return { ok: false, reason: 'Target URI must not contain query parameters or fragments' };
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_DB_HOSTS.has(host)) {
    return { ok: false, reason: 'Target URI must target a loopback MongoDB host only' };
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (!dbName || dbName.includes('/') || !/^[a-zA-Z0-9_-]+$/.test(dbName)) {
    return { ok: false, reason: 'Target database name is missing or invalid' };
  }

  const lowerDb = dbName.toLowerCase();
  if (
    PROTECTED_DB_NAMES.has(lowerDb) ||
    ['prod', 'production', 'staging', 'celestials2', 'admin', 'local', 'config'].some(
      (token) => lowerDb === token || lowerDb.includes(token)
    )
  ) {
    return {
      ok: false,
      reason: `Database "${dbName}" is protected and cannot be targeted`,
    };
  }

  if (options.requireDisposableName !== false && !SAFE_DISPOSABLE_DB_NAME_RE.test(dbName)) {
    return {
      ok: false,
      reason: 'Target database name must match disposable prefix celestials_temp_test_[a-z0-9_]+',
    };
  }

  if (options.primaryEnvUri) {
    const primaryDb = extractMongoDbName(options.primaryEnvUri);
    if (primaryDb && primaryDb.toLowerCase() === lowerDb) {
      return {
        ok: false,
        reason: 'Target database must not match MONGODB_URI database',
      };
    }
  }

  return {
    ok: true,
    uri: trimmed,
    dbName,
    host,
    redacted: redactMongoDbIdentity(trimmed),
  };
}

export function createMongooseServiceSeedRepository(
  serviceModel: Model<IService>
): ServiceSeedRepository {
  return {
    inspectIndexes: () => inspectServiceCollectionIndexes(serviceModel),
    listExistingServices: async () => {
      const docs = await serviceModel
        .find({})
        .select('_id catalogId title category subcategory isActive')
        .lean<IServiceLean[]>();
      return docs.map((doc) => ({
        _id: String(doc._id),
        catalogId: typeof doc.catalogId === 'string' ? doc.catalogId : null,
        title: doc.title,
        category: doc.category,
        subcategory: doc.subcategory,
        isActive: doc.isActive !== false,
      }));
    },
    bulkInsertCatalogEntries: async (entries) => {
      if (entries.length === 0) {
        return { upsertedCount: 0, matchedCount: 0, writeErrors: [] };
      }

      const ops = entries.map((entry) => ({
        updateOne: {
          filter: { catalogId: entry.catalogId },
          update: {
            $setOnInsert: {
              catalogId: entry.catalogId,
              title: entry.title,
              category: entry.category,
              subcategory: entry.subcategory,
              description: entry.description,
              duration: entry.duration,
              level: entry.level,
              features: [...entry.features],
              pricingMode: entry.pricingMode,
              price: entry.price,
              sortOrder: entry.sortOrder,
              isActive: true,
              imageUrls: [],
            },
          },
          upsert: true,
        },
      }));

      try {
        const res = await serviceModel.collection.bulkWrite(ops, { ordered: false });
        return {
          upsertedCount: res.upsertedCount ?? 0,
          matchedCount: res.matchedCount ?? 0,
          writeErrors: [],
        };
      } catch (error) {
        const bulkErr = error as {
          result?: {
            nUpserted?: number;
            upsertedCount?: number;
            nMatched?: number;
            matchedCount?: number;
          };
          writeErrors?: Array<{ index?: number; code?: number; errmsg?: string; message?: string }>;
        };
        if (bulkErr && Array.isArray(bulkErr.writeErrors)) {
          const writeErrors: SeedWriteErrorSummary[] = bulkErr.writeErrors.map((we) => ({
            index: typeof we.index === 'number' ? we.index : -1,
            code: typeof we.code === 'number' ? we.code : null,
            message:
              typeof we.errmsg === 'string'
                ? we.errmsg
                : typeof we.message === 'string'
                  ? we.message
                  : 'Bulk write error',
          }));
          return {
            upsertedCount:
              bulkErr.result?.upsertedCount ?? bulkErr.result?.nUpserted ?? 0,
            matchedCount:
              bulkErr.result?.matchedCount ?? bulkErr.result?.nMatched ?? 0,
            writeErrors,
          };
        }
        throw error;
      }
    },
  };
}

export async function runServiceSeedPreflight(
  repo: ServiceSeedRepository,
  catalog: readonly SeedServiceDefinition[] = CENTRALIZED_SERVICES_CATALOG
): Promise<ServiceSeedPreflightReport> {
  validateCentralizedServiceCatalog(catalog);

  const [indexStatus, existing] = await Promise.all([
    repo.inspectIndexes(),
    repo.listExistingServices(),
  ]);

  const byCatalogId = new Map<string, ExistingServiceSnapshot[]>();
  const byTcs = new Map<string, ExistingServiceSnapshot[]>();

  for (const row of existing) {
    const cid = typeof row.catalogId === 'string' ? row.catalogId.trim() : '';
    if (cid) {
      const bucket = byCatalogId.get(cid) ?? [];
      bucket.push(row);
      byCatalogId.set(cid, bucket);
    }

    const tcsKey = `${normalizeText(row.category)}::${normalizeText(row.subcategory)}::${normalizeText(row.title)}`;
    const tcsBucket = byTcs.get(tcsKey) ?? [];
    tcsBucket.push(row);
    byTcs.set(tcsKey, tcsBucket);
  }

  const plannedInserts: SeedServiceDefinition[] = [];
  const existingIds: SeedExistingMatchItem[] = [];
  const legacyMatches: SeedLegacyMatchItem[] = [];
  const conflicts: SeedConflictItem[] = [];

  for (const entry of catalog) {
    const catMatches = byCatalogId.get(entry.catalogId) ?? [];
    const tcsKey = `${normalizeText(entry.category)}::${normalizeText(entry.subcategory)}::${normalizeText(entry.title)}`;
    const tcsMatches = byTcs.get(tcsKey) ?? [];

    if (catMatches.length > 1) {
      conflicts.push({
        catalogId: entry.catalogId,
        title: entry.title,
        category: entry.category,
        subcategory: entry.subcategory,
        matchedIds: catMatches.map((m) => m._id),
        reason: `Multiple existing records share catalogId "${entry.catalogId}"`,
      });
      continue;
    }

    if (catMatches.length === 1) {
      const matched = catMatches[0];
      const conflictingTcs = tcsMatches.filter((m) => m._id !== matched._id);
      if (conflictingTcs.length > 0) {
        conflicts.push({
          catalogId: entry.catalogId,
          title: entry.title,
          category: entry.category,
          subcategory: entry.subcategory,
          matchedIds: [matched._id, ...conflictingTcs.map((m) => m._id)],
          reason:
            'Matched catalogId exists, but another separate record shares the same title, category, and subcategory',
        });
        continue;
      }

      existingIds.push({
        catalogId: entry.catalogId,
        existingRecordId: matched._id,
        title: entry.title,
      });
      continue;
    }

    // catMatches.length === 0
    if (tcsMatches.length > 1) {
      conflicts.push({
        catalogId: entry.catalogId,
        title: entry.title,
        category: entry.category,
        subcategory: entry.subcategory,
        matchedIds: tcsMatches.map((m) => m._id),
        reason:
          'Multiple existing records share the same normalized title, category, and subcategory without matching catalogId',
      });
      continue;
    }

    if (tcsMatches.length === 1) {
      const legacy = tcsMatches[0];
      const legacyCid =
        typeof legacy.catalogId === 'string' ? legacy.catalogId.trim() : '';
      if (legacyCid && legacyCid !== entry.catalogId) {
        conflicts.push({
          catalogId: entry.catalogId,
          title: entry.title,
          category: entry.category,
          subcategory: entry.subcategory,
          matchedIds: [legacy._id],
          reason: `Existing record has mismatched catalogId "${legacyCid}" for the same title, category, and subcategory`,
        });
        continue;
      }

      legacyMatches.push({
        catalogId: entry.catalogId,
        existingRecordId: legacy._id,
        title: entry.title,
        category: entry.category,
        subcategory: entry.subcategory,
        reason:
          'Existing matching record found without catalogId; left unchanged under fail-closed legacy handling',
      });
      continue;
    }

    plannedInserts.push(entry);
  }

  const blockReasons: string[] = [];
  if (indexStatus.conflictingCatalogIdIndex) {
    blockReasons.push(
      'Conflicting catalogId index detected without required partial unique filter expression.'
    );
  }
  if (!indexStatus.hasUniqueCatalogIdIndex) {
    blockReasons.push(
      `Missing required unique partial index "${SERVICE_CATALOG_ID_INDEX_OPTIONS.name}".`
    );
  }
  if (conflicts.length > 0) {
    blockReasons.push(`${conflicts.length} conflict(s) detected during preflight.`);
  }
  if (legacyMatches.length > 0) {
    blockReasons.push(
      `${legacyMatches.length} legacy title match(es) without catalogId detected (fail-closed).`
    );
  }

  return {
    totalCatalogEntries: catalog.length,
    plannedInserts,
    existingIds,
    legacyMatches,
    conflicts,
    indexStatus,
    canApply: blockReasons.length === 0,
    blockReasons,
  };
}

/**
 * Safely seeds the centralized 119-service catalog using dry-run-first + fail-closed semantics.
 * Insert-only ($setOnInsert); never overwrites, deletes, or links legacy records automatically.
 */
export async function seedServices(
  repo: ServiceSeedRepository,
  options: RunServiceSeedOptions = {}
): Promise<ServiceSeedExecutionResult> {
  const apply = options.apply === true;
  const catalog = options.catalog ?? CENTRALIZED_SERVICES_CATALOG;
  const preflight = await runServiceSeedPreflight(repo, catalog);

  if (!apply) {
    return {
      ok: preflight.canApply,
      mode: 'dry-run',
      status: preflight.canApply ? 'DRY_RUN_READY' : 'DRY_RUN_BLOCKED',
      insertedCount: 0,
      matchedExistingCount: preflight.existingIds.length,
      writeErrors: [],
      preflight,
    };
  }

  if (options.expectedTargetDb && options.confirmTargetDb !== options.expectedTargetDb) {
    return {
      ok: false,
      mode: 'apply',
      status: 'BLOCKED',
      insertedCount: 0,
      matchedExistingCount: preflight.existingIds.length,
      writeErrors: [],
      preflight: {
        ...preflight,
        canApply: false,
        blockReasons: [
          ...preflight.blockReasons,
          'Apply mode requires explicit matching target database confirmation (--confirm-target=<dbName>).',
        ],
      },
    };
  }

  if (!preflight.canApply) {
    return {
      ok: false,
      mode: 'apply',
      status: 'BLOCKED',
      insertedCount: 0,
      matchedExistingCount: preflight.existingIds.length,
      writeErrors: [],
      preflight,
    };
  }

  if (preflight.plannedInserts.length === 0) {
    return {
      ok: true,
      mode: 'apply',
      status: 'UP_TO_DATE',
      insertedCount: 0,
      matchedExistingCount: preflight.existingIds.length,
      writeErrors: [],
      preflight,
    };
  }

  const bulkResult = await repo.bulkInsertCatalogEntries(preflight.plannedInserts);
  const hasErrors = bulkResult.writeErrors.length > 0;

  return {
    ok: !hasErrors,
    mode: 'apply',
    status: hasErrors ? 'PARTIAL_FAILURE' : 'APPLIED',
    insertedCount: bulkResult.upsertedCount,
    matchedExistingCount: preflight.existingIds.length + bulkResult.matchedCount,
    writeErrors: bulkResult.writeErrors,
    preflight,
  };
}
