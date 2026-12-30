import mongoose, { type Model } from 'mongoose';
import type { IPayment } from '../models/Payment';
import type { IPaymentOrder } from '../models/PaymentOrder';
import {
  SERVICE_CATALOG_ID_INDEX_OPTIONS,
  type IService,
  type IServiceLean,
} from '../models/Service';
import {
  LOOPBACK_DB_HOSTS,
  redactMongoDbIdentity,
} from './disposable-db-guard';
import {
  inspectServiceCollectionIndexes,
  type SeedWriteErrorSummary,
  type ServiceIndexInspection,
} from './service-seed';
import {
  CENTRALIZED_SERVICES_CATALOG,
  OBSOLETE_SEED_SERVICE_IDS,
  validateCentralizedServiceCatalog,
  type SeedServiceDefinition,
} from './service-seed-catalog';
import { resolveNormalizedPricingMode } from './services-shared';

export interface ReplacementExistingRecord {
  _id: string;
  catalogId?: string | null;
  title: string;
  category: string;
  subcategory: string;
  description: string;
  duration: string;
  level: string;
  features: string[];
  pricingMode: 'fixed' | 'contact' | 'coming_soon';
  price: number;
  sortOrder: number;
  isActive: boolean;
}

export interface PlannedServiceUpdate {
  existingRecordId: string;
  catalogId: string;
  entry: SeedServiceDefinition;
  changedFields: string[];
}

export interface PlannedObsoleteAction {
  existingRecordId: string;
  catalogId: string;
  title: string;
  action: 'ARCHIVE_OBSOLETE' | 'DELETE_OBSOLETE' | 'ALREADY_ARCHIVED_OBSOLETE';
  referencedByPayments: boolean;
}

export interface ReplacementConflictItem {
  catalogId: string;
  existingIds: string[];
  reason: string;
}

export interface ServiceReplacementPreflight {
  totalCatalogEntries: number;
  plannedInserts: SeedServiceDefinition[];
  plannedUpdates: PlannedServiceUpdate[];
  unchangedCount: number;
  plannedObsoleteArchives: PlannedObsoleteAction[];
  plannedObsoleteDeletes: PlannedObsoleteAction[];
  alreadyArchivedObsoleteCount: number;
  preservedCustomIds: string[];
  legacyCollisions: ReplacementConflictItem[];
  conflicts: ReplacementConflictItem[];
  indexStatus: ServiceIndexInspection;
  canApply: boolean;
  blockReasons: string[];
}

export interface ServiceReplacementExecutionInput {
  inserts: readonly SeedServiceDefinition[];
  updates: readonly PlannedServiceUpdate[];
  archives: readonly PlannedObsoleteAction[];
  deletes: readonly PlannedObsoleteAction[];
}

export interface ServiceReplacementExecutionCounts {
  insertedCount: number;
  updatedCount: number;
  archivedObsoleteCount: number;
  deletedObsoleteCount: number;
  writeErrors: SeedWriteErrorSummary[];
}

export interface ServiceReplacementResult {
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
  updatedCount: number;
  archivedObsoleteCount: number;
  deletedObsoleteCount: number;
  unchangedCount: number;
  preservedCustomCount: number;
  writeErrors: SeedWriteErrorSummary[];
  preflight: ServiceReplacementPreflight;
}

export interface ServiceReplacementRepository {
  inspectIndexes: () => Promise<ServiceIndexInspection>;
  listExistingServices: () => Promise<ReplacementExistingRecord[]>;
  findReferencedServiceKeys: (keys: readonly string[]) => Promise<Set<string>>;
  applyReplacementPlan: (
    input: ServiceReplacementExecutionInput
  ) => Promise<ServiceReplacementExecutionCounts>;
}

export interface RunServiceReplacementOptions {
  apply?: boolean;
  confirmTargetDb?: string;
  expectedTargetDb?: string;
  catalog?: readonly SeedServiceDefinition[];
  obsoleteCatalogIds?: readonly string[];
}

function norm(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function featuresEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function computeChangedApprovedFields(
  existing: ReplacementExistingRecord,
  target: SeedServiceDefinition
): string[] {
  const changed: string[] = [];
  if (existing.title !== target.title) changed.push('title');
  if (existing.category !== target.category) changed.push('category');
  if (existing.subcategory !== target.subcategory) changed.push('subcategory');
  if (existing.description !== target.description) changed.push('description');
  if (existing.duration !== target.duration) changed.push('duration');
  if (existing.level !== target.level) changed.push('level');
  if (!featuresEqual(existing.features, target.features)) changed.push('features');
  if (existing.pricingMode !== target.pricingMode) changed.push('pricingMode');
  if (existing.price !== target.price) changed.push('price');
  if (existing.sortOrder !== target.sortOrder) changed.push('sortOrder');
  return changed;
}

export function createMongooseServiceReplacementRepository(
  serviceModel: Model<IService>,
  paymentModel: Model<IPayment>,
  paymentOrderModel: Model<IPaymentOrder>
): ServiceReplacementRepository {
  return {
    inspectIndexes: () => inspectServiceCollectionIndexes(serviceModel),
    listExistingServices: async () => {
      const docs = await serviceModel
        .find({})
        .select(
          '_id catalogId title category subcategory description duration level features pricingMode price sortOrder isActive'
        )
        .lean<IServiceLean[]>();
      return docs.map((doc) => {
        const pricingMode = resolveNormalizedPricingMode(doc.pricingMode, doc.price);
        const price =
          pricingMode === 'fixed' &&
          typeof doc.price === 'number' &&
          Number.isFinite(doc.price)
            ? doc.price
            : 0;
        const features = Array.isArray(doc.features)
          ? doc.features
              .filter((f): f is string => typeof f === 'string')
              .map((f) => f.trim())
              .filter(Boolean)
          : [];
        return {
          _id: String(doc._id),
          catalogId: typeof doc.catalogId === 'string' && doc.catalogId.trim() ? doc.catalogId.trim() : null,
          title: typeof doc.title === 'string' ? doc.title.trim() : '',
          category: typeof doc.category === 'string' ? doc.category.trim() : '',
          subcategory: typeof doc.subcategory === 'string' ? doc.subcategory.trim() : '',
          description: typeof doc.description === 'string' ? doc.description.trim() : '',
          duration: typeof doc.duration === 'string' ? doc.duration.trim() : '',
          level: typeof doc.level === 'string' ? doc.level.trim() : '',
          features,
          pricingMode,
          price,
          sortOrder:
            typeof doc.sortOrder === 'number' && Number.isFinite(doc.sortOrder)
              ? Math.trunc(doc.sortOrder)
              : 0,
          isActive: doc.isActive !== false,
        };
      });
    },
    findReferencedServiceKeys: async (keys) => {
      const trimmed = Array.from(new Set(keys.map((k) => k.trim()).filter(Boolean)));
      if (trimmed.length === 0) return new Set<string>();
      const [payIds, orderIds] = await Promise.all([
        paymentModel.distinct('itemId', { itemId: { $in: trimmed } }),
        paymentOrderModel.distinct('itemId', { itemId: { $in: trimmed } }),
      ]);
      const referenced = new Set<string>();
      for (const val of [...payIds, ...orderIds]) {
        if (typeof val === 'string' && val.trim()) {
          referenced.add(val.trim());
        }
      }
      return referenced;
    },
    applyReplacementPlan: async ({ inserts, updates, archives, deletes }) => {
      let insertedCount = 0;
      let updatedCount = 0;
      let archivedObsoleteCount = 0;
      let deletedObsoleteCount = 0;
      const writeErrors: SeedWriteErrorSummary[] = [];

      if (inserts.length > 0 || updates.length > 0 || archives.length > 0) {
        const bulkOps: Array<Parameters<typeof serviceModel.collection.bulkWrite>[0][number]> = [];

        for (const entry of inserts) {
          bulkOps.push({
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
          });
        }

        for (const u of updates) {
          bulkOps.push({
            updateOne: {
              filter: {
                _id: new mongoose.Types.ObjectId(u.existingRecordId),
                catalogId: u.catalogId,
              },
              update: {
                $set: {
                  title: u.entry.title,
                  category: u.entry.category,
                  subcategory: u.entry.subcategory,
                  description: u.entry.description,
                  duration: u.entry.duration,
                  level: u.entry.level,
                  features: [...u.entry.features],
                  pricingMode: u.entry.pricingMode,
                  price: u.entry.price,
                  sortOrder: u.entry.sortOrder,
                },
              },
            },
          });
        }

        for (const a of archives) {
          bulkOps.push({
            updateOne: {
              filter: {
                _id: new mongoose.Types.ObjectId(a.existingRecordId),
                catalogId: a.catalogId,
              },
              update: { $set: { isActive: false } },
            },
          });
        }

        try {
          const res = await serviceModel.collection.bulkWrite(bulkOps, { ordered: true });
          insertedCount = res.upsertedCount ?? 0;
          updatedCount = updates.length;
          archivedObsoleteCount = archives.length;
        } catch (error) {
          const bulkErr = error as {
            writeErrors?: Array<{ index?: number; code?: number; errmsg?: string; message?: string }>;
          };
          if (bulkErr && Array.isArray(bulkErr.writeErrors)) {
            for (const we of bulkErr.writeErrors) {
              writeErrors.push({
                index: typeof we.index === 'number' ? we.index : -1,
                code: typeof we.code === 'number' ? we.code : null,
                message:
                  typeof we.errmsg === 'string'
                    ? we.errmsg
                    : typeof we.message === 'string'
                      ? we.message
                      : 'Bulk write error',
              });
            }
            return {
              insertedCount,
              updatedCount,
              archivedObsoleteCount,
              deletedObsoleteCount,
              writeErrors,
            };
          }
          throw error;
        }
      }

      // Delete unreferenced obsolete offerings individually after re-checking BOTH
      // Payment and PaymentOrder references immediately before each deletion.
      for (const d of deletes) {
        const lookupKeys = Array.from(
          new Set([d.existingRecordId, d.catalogId].map((v) => v.trim()).filter(Boolean))
        );
        const objId = new mongoose.Types.ObjectId(d.existingRecordId);

        try {
          const [paymentRef, paymentOrderRef] = await Promise.all([
            paymentModel.exists({ itemId: { $in: lookupKeys } }),
            paymentOrderModel.exists({ itemId: { $in: lookupKeys } }),
          ]);

          if (paymentRef || paymentOrderRef) {
            const archiveRes = await serviceModel.updateOne(
              { _id: objId, catalogId: d.catalogId },
              { $set: { isActive: false } }
            );
            if ((archiveRes.matchedCount ?? 0) > 0) {
              archivedObsoleteCount += 1;
            }
            continue;
          }

          const delRes = await serviceModel.deleteOne({
            _id: objId,
            catalogId: d.catalogId,
          });
          deletedObsoleteCount += delRes.deletedCount ?? 0;
        } catch (error) {
          writeErrors.push({
            index: -1,
            code: null,
            message: error instanceof Error ? error.message : 'Obsolete delete/archive failure',
          });
        }
      }

      return {
        insertedCount,
        updatedCount,
        archivedObsoleteCount,
        deletedObsoleteCount,
        writeErrors,
      };
    },
  };
}

export async function runServiceReplacementPreflight(
  repo: ServiceReplacementRepository,
  catalog: readonly SeedServiceDefinition[] = CENTRALIZED_SERVICES_CATALOG,
  obsoleteCatalogIds: readonly string[] = OBSOLETE_SEED_SERVICE_IDS
): Promise<ServiceReplacementPreflight> {
  validateCentralizedServiceCatalog(catalog);

  const catalogIdsSet = new Set(catalog.map((c) => c.catalogId));
  for (const obsId of obsoleteCatalogIds) {
    if (catalogIdsSet.has(obsId)) {
      throw new Error(`Obsolete ID "${obsId}" overlaps with active catalog entries`);
    }
  }
  const obsoleteSet = new Set(obsoleteCatalogIds);

  const [indexStatus, existing] = await Promise.all([
    repo.inspectIndexes(),
    repo.listExistingServices(),
  ]);

  const byCatalogId = new Map<string, ReplacementExistingRecord[]>();
  const customWithoutCatalogId: ReplacementExistingRecord[] = [];
  const conflicts: ReplacementConflictItem[] = [];

  for (const row of existing) {
    if (row.catalogId) {
      const bucket = byCatalogId.get(row.catalogId) ?? [];
      bucket.push(row);
      byCatalogId.set(row.catalogId, bucket);
    } else {
      customWithoutCatalogId.push(row);
    }
  }

  for (const [cid, rows] of byCatalogId.entries()) {
    if (rows.length > 1) {
      conflicts.push({
        catalogId: cid,
        existingIds: rows.map((r) => r._id),
        reason: `Multiple records share catalogId "${cid}"`,
      });
    } else if (!catalogIdsSet.has(cid) && !obsoleteSet.has(cid)) {
      conflicts.push({
        catalogId: cid,
        existingIds: rows.map((r) => r._id),
        reason: `Unrecognized catalogId "${cid}" exists in database (neither active nor marked obsolete)`,
      });
    }
  }

  // Track target (category, subcategory, title) claims to guard custom records & duplicates
  const plannedInserts: SeedServiceDefinition[] = [];
  const plannedUpdates: PlannedServiceUpdate[] = [];
  let unchangedCount = 0;

  // Map normalized target key -> claimed existingId (or 'NEW')
  const claimedTcs = new Map<string, { existingId: string; catalogId: string }>();

  for (const entry of catalog) {
    const tcsKey = `${norm(entry.category)}::${norm(entry.subcategory)}::${norm(entry.title)}`;
    const matches = byCatalogId.get(entry.catalogId) ?? [];

    if (matches.length > 1) {
      continue; // already flagged in conflicts
    }

    if (matches.length === 0) {
      claimedTcs.set(tcsKey, { existingId: 'NEW_INSERT', catalogId: entry.catalogId });
      plannedInserts.push(entry);
      continue;
    }

    const row = matches[0];
    claimedTcs.set(tcsKey, { existingId: row._id, catalogId: entry.catalogId });
    const changedFields = computeChangedApprovedFields(row, entry);
    if (changedFields.length === 0) {
      unchangedCount += 1;
    } else {
      plannedUpdates.push({
        existingRecordId: row._id,
        catalogId: entry.catalogId,
        entry,
        changedFields,
      });
    }
  }

  // Evaluate custom admin services without catalogId: preserve unless colliding with target T/C/S
  const preservedCustomIds: string[] = [];
  const legacyCollisions: ReplacementConflictItem[] = [];

  for (const customRow of customWithoutCatalogId) {
    const tcsKey = `${norm(customRow.category)}::${norm(customRow.subcategory)}::${norm(customRow.title)}`;
    const claim = claimedTcs.get(tcsKey);
    if (claim) {
      legacyCollisions.push({
        catalogId: claim.catalogId,
        existingIds: [customRow._id],
        reason: `Unseeded record "${customRow.title}" (no catalogId) collides with target (${customRow.category} -> ${customRow.subcategory}); review before replacement`,
      });
    } else {
      preservedCustomIds.push(customRow._id);
    }
  }

  // Evaluate obsolete seeded records in DB and check Payment / PaymentOrder references before deleting
  const presentObsoleteRows: ReplacementExistingRecord[] = [];
  const obsoleteLookupKeys: string[] = [];
  for (const obsId of obsoleteCatalogIds) {
    const rows = byCatalogId.get(obsId) ?? [];
    if (rows.length === 1) {
      presentObsoleteRows.push(rows[0]);
      obsoleteLookupKeys.push(rows[0]._id, obsId);
    }
  }

  const referencedKeys = await repo.findReferencedServiceKeys(obsoleteLookupKeys);
  const plannedObsoleteArchives: PlannedObsoleteAction[] = [];
  const plannedObsoleteDeletes: PlannedObsoleteAction[] = [];
  let alreadyArchivedObsoleteCount = 0;

  for (const obsRow of presentObsoleteRows) {
    const obsCatalogId = obsRow.catalogId!;
    const isReferenced =
      referencedKeys.has(obsRow._id) || referencedKeys.has(obsCatalogId);

    if (isReferenced) {
      if (obsRow.isActive) {
        plannedObsoleteArchives.push({
          existingRecordId: obsRow._id,
          catalogId: obsCatalogId,
          title: obsRow.title,
          action: 'ARCHIVE_OBSOLETE',
          referencedByPayments: true,
        });
      } else {
        alreadyArchivedObsoleteCount += 1;
      }
    } else {
      plannedObsoleteDeletes.push({
        existingRecordId: obsRow._id,
        catalogId: obsCatalogId,
        title: obsRow.title,
        action: 'DELETE_OBSOLETE',
        referencedByPayments: false,
      });
    }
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
    blockReasons.push(`${conflicts.length} catalogue conflict(s) detected.`);
  }
  if (legacyCollisions.length > 0) {
    blockReasons.push(
      `${legacyCollisions.length} unseeded title/category/subcategory collision(s) detected.`
    );
  }

  return {
    totalCatalogEntries: catalog.length,
    plannedInserts,
    plannedUpdates,
    unchangedCount,
    plannedObsoleteArchives,
    plannedObsoleteDeletes,
    alreadyArchivedObsoleteCount,
    preservedCustomIds,
    legacyCollisions,
    conflicts,
    indexStatus,
    canApply: blockReasons.length === 0,
    blockReasons,
  };
}

export function validateApprovedLocalDevReplacementUri(
  rawUri: unknown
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
    return { ok: false, reason: 'mongodb+srv:// URIs are blocked for local replacement' };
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
    return { ok: false, reason: 'Approved local replacement allows loopback hosts only' };
  }

  const dbName = parsed.pathname.replace(/^\/+/, '');
  if (dbName !== 'celestials') {
    return {
      ok: false,
      reason: 'Approved local replacement target database must be exactly "celestials"',
    };
  }

  return {
    ok: true,
    uri: trimmed,
    dbName,
    host,
    redacted: redactMongoDbIdentity(trimmed),
  };
}

/**
 * Controlled catalogue replacement engine:
 * - Dry-run by default with zero DB mutations.
 * - Matches by exact existing `catalogId`, updates in place preserving `_id`/`catalogId`/`createdAt`/`isActive`.
 * - Checks Payment/PaymentOrder references before deleting obsolete offerings (archives if referenced).
 * - Preserves custom admin services untouched and fails closed on conflicts or missing confirmation.
 */
export async function replaceServicesCatalog(
  repo: ServiceReplacementRepository,
  options: RunServiceReplacementOptions = {}
): Promise<ServiceReplacementResult> {
  const apply = options.apply === true;
  const catalog = options.catalog ?? CENTRALIZED_SERVICES_CATALOG;
  const obsoleteIds = options.obsoleteCatalogIds ?? OBSOLETE_SEED_SERVICE_IDS;
  const preflight = await runServiceReplacementPreflight(repo, catalog, obsoleteIds);

  if (!apply) {
    return {
      ok: preflight.canApply,
      mode: 'dry-run',
      status: preflight.canApply ? 'DRY_RUN_READY' : 'DRY_RUN_BLOCKED',
      insertedCount: 0,
      updatedCount: 0,
      archivedObsoleteCount: 0,
      deletedObsoleteCount: 0,
      unchangedCount: preflight.unchangedCount,
      preservedCustomCount: preflight.preservedCustomIds.length,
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
      updatedCount: 0,
      archivedObsoleteCount: 0,
      deletedObsoleteCount: 0,
      unchangedCount: preflight.unchangedCount,
      preservedCustomCount: preflight.preservedCustomIds.length,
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
      updatedCount: 0,
      archivedObsoleteCount: 0,
      deletedObsoleteCount: 0,
      unchangedCount: preflight.unchangedCount,
      preservedCustomCount: preflight.preservedCustomIds.length,
      writeErrors: [],
      preflight,
    };
  }

  const totalPlannedMutations =
    preflight.plannedInserts.length +
    preflight.plannedUpdates.length +
    preflight.plannedObsoleteArchives.length +
    preflight.plannedObsoleteDeletes.length;

  if (totalPlannedMutations === 0) {
    return {
      ok: true,
      mode: 'apply',
      status: 'UP_TO_DATE',
      insertedCount: 0,
      updatedCount: 0,
      archivedObsoleteCount: 0,
      deletedObsoleteCount: 0,
      unchangedCount: preflight.unchangedCount,
      preservedCustomCount: preflight.preservedCustomIds.length,
      writeErrors: [],
      preflight,
    };
  }

  const execRes = await repo.applyReplacementPlan({
    inserts: preflight.plannedInserts,
    updates: preflight.plannedUpdates,
    archives: preflight.plannedObsoleteArchives,
    deletes: preflight.plannedObsoleteDeletes,
  });

  const hasErrors = execRes.writeErrors.length > 0;
  return {
    ok: !hasErrors,
    mode: 'apply',
    status: hasErrors ? 'PARTIAL_FAILURE' : 'APPLIED',
    insertedCount: execRes.insertedCount,
    updatedCount: execRes.updatedCount,
    archivedObsoleteCount: execRes.archivedObsoleteCount,
    deletedObsoleteCount: execRes.deletedObsoleteCount,
    unchangedCount: preflight.unchangedCount,
    preservedCustomCount: preflight.preservedCustomIds.length,
    writeErrors: execRes.writeErrors,
    preflight,
  };
}
