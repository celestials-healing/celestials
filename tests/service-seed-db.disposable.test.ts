/**
 * Isolated Disposable MongoDB Integration Tests for Services Seeding (Prompt 4).
 *
 * SAFETY GUARD:
 * Runs ONLY when explicitly opted-in via:
 *   - CELESTIALS_RUN_DISPOSABLE_DB_TESTS=1
 *   - DISPOSABLE_MONGODB_URI=mongodb://127.0.0.1:27017/celestials_temp_test_...
 * Refuses protected/dev/prod database names, mongodb+srv://, remote hosts, credentials,
 * multi-host URIs, and pre-populated databases. Always drops only the disposable test DB.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { type Connection, type Model } from 'mongoose';
import {
  SERVICE_CATALOG_ID_INDEX_OPTIONS,
  ServiceSchema,
  type IService,
  type IServiceLean,
} from '../models/Service';
import {
  isSafeToDropDisposableDatabase,
  resolveDisposableTestExecutionConfig,
} from '../lib/disposable-db-guard';
import { CENTRALIZED_SERVICES_CATALOG } from '../lib/service-seed-catalog';
import {
  SERVICE_PUBLIC_CATEGORY_INDEX_NAME,
  createMongooseServiceSeedRepository,
  ensureServiceSeedIndexes,
  inspectServiceCollectionIndexes,
  seedServices,
  validateSeedTargetUri,
} from '../lib/service-seed';

const GUARD = resolveDisposableTestExecutionConfig(process.env);

describe(
  'Services Management Prompt 4 — Isolated Disposable MongoDB Seed Integration',
  { skip: !GUARD.enabled },
  () => {
    if (!GUARD.enabled) {
      return;
    }
    let createdSafely = false;
    let conn: Connection;
    let ServiceModel: Model<IService>;

    before(async () => {
      assert.match(GUARD.dbName, /^celestials_temp_test_/);

      conn = await mongoose.createConnection(GUARD.uri).asPromise();
      const db = conn.db;
      assert.ok(db, 'Expected active MongoDB db handle');

      const existingCollections = await db.listCollections().toArray();
      assert.equal(
        existingCollections.length,
        0,
        `Refusing to run against non-empty disposable DB (${GUARD.redacted})`
      );

      createdSafely = true;
      ServiceModel = conn.model<IService>('Service', ServiceSchema);
    });

    after(async () => {
      if (!conn) return;
      const connectedDbName = conn.name || '';
      const connectedHost = conn.host || '';
      const canDrop = GUARD.enabled && isSafeToDropDisposableDatabase({
        createdSafely,
        readyState: conn.readyState,
        connectedDbName,
        connectedHost,
        expectedDbName: GUARD.dbName,
      });

      assert.equal(canDrop, true, 'Refusing unsafe disposable DB cleanup');
      await conn.dropDatabase();

      // Verify cleanup removed all collections inside the disposable DB
      const afterCollections = await conn.db!.listCollections().toArray();
      assert.equal(afterCollections.length, 0);

      await conn.close();
    });

    it('1-10. Provisions explicit indexes, dry-runs safely, seeds 114 services idempotently, and preserves admin edits & inactive status', async () => {
      const repo = createMongooseServiceSeedRepository(ServiceModel);

      // Before index creation: apply is blocked and collection has 0 documents
      const blockedBeforeIdx = await seedServices(repo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(blockedBeforeIdx.ok, false);
      assert.equal(blockedBeforeIdx.status, 'BLOCKED');
      assert.equal(await ServiceModel.countDocuments({}), 0);

      // Explicit index provisioning (no syncIndexes)
      const indexStatus = await ensureServiceSeedIndexes(ServiceModel);
      assert.equal(indexStatus.hasUniqueCatalogIdIndex, true);
      assert.equal(indexStatus.hasPublicCategoryIndex, true);
      assert.equal(indexStatus.conflictingCatalogIdIndex, false);
      assert.ok(indexStatus.indexNames.includes(SERVICE_CATALOG_ID_INDEX_OPTIONS.name));
      assert.ok(indexStatus.indexNames.includes(SERVICE_PUBLIC_CATEGORY_INDEX_NAME));

      // Dry-run performs zero writes
      const dryRun = await seedServices(repo, { apply: false });
      assert.equal(dryRun.ok, true);
      assert.equal(dryRun.status, 'DRY_RUN_READY');
      assert.equal(dryRun.preflight.plannedInserts.length, 114);
      assert.equal(await ServiceModel.countDocuments({}), 0);

      // First seed apply inserts exact 114 records
      const firstApply = await seedServices(repo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(firstApply.ok, true);
      assert.equal(firstApply.status, 'APPLIED');
      assert.equal(firstApply.insertedCount, 114);
      assert.equal(await ServiceModel.countDocuments({}), 114);

      // Verify category counts (38, 38, 38) and all 15 subcategory counts
      assert.equal(await ServiceModel.countDocuments({ category: 'Reiki' }), 38);
      assert.equal(await ServiceModel.countDocuments({ category: 'Astrology' }), 38);
      assert.equal(await ServiceModel.countDocuments({ category: 'Yoga' }), 38);

      const subCounts = await ServiceModel.aggregate<{
        _id: { category: string; subcategory: string };
        count: number;
      }>([
        { $group: { _id: { category: '$category', subcategory: '$subcategory' }, count: { $sum: 1 } } },
      ]);
      assert.equal(subCounts.length, 15);

      const subMap = Object.fromEntries(
        subCounts.map((row) => [`${row._id.category}::${row._id.subcategory}`, row.count])
      );
      assert.deepEqual(subMap, {
        'Reiki::Training & Certification': 7,
        'Reiki::Healing Services': 10,
        'Reiki::Holistic & Integrative Services': 7,
        'Reiki::Specialized Reiki Programs': 7,
        'Reiki::Digital & Global Services': 7,
        'Astrology::Core Consultations': 8,
        'Astrology::Specialized Astrology Services': 10,
        'Astrology::Digital Services': 6,
        'Astrology::Spiritual & Related Services': 8,
        'Astrology::Premium & Membership Services': 6,
        'Yoga::Core Yoga Classes': 9,
        'Yoga::Specialized & Therapeutic Yoga': 9,
        'Yoga::Holistic & Mindfulness': 6,
        'Yoga::Digital & Hybrid Services': 7,
        'Yoga::Retreats & Certifications': 7,
      });

      // Verify edited descriptions and inactive status survive a second seed run
      await ServiceModel.updateOne(
        { catalogId: 'reiki-training-reiki-level-1-2' },
        { $set: { description: 'Custom admin edited Reiki description', price: 49999 } }
      );
      await ServiceModel.updateOne(
        { catalogId: 'yoga-core-beginner-yoga-classes' },
        { $set: { isActive: false } }
      );

      const secondApply = await seedServices(repo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(secondApply.ok, true);
      assert.equal(secondApply.status, 'UP_TO_DATE');
      assert.equal(secondApply.insertedCount, 0);
      assert.equal(await ServiceModel.countDocuments({}), 114);

      const editedDoc = await ServiceModel.findOne({
        catalogId: 'reiki-training-reiki-level-1-2',
      }).lean<IServiceLean | null>();
      assert.equal(editedDoc?.description, 'Custom admin edited Reiki description');
      assert.equal(editedDoc?.price, 49999);

      const inactiveDoc = await ServiceModel.findOne({
        catalogId: 'yoga-core-beginner-yoga-classes',
      }).lean<IServiceLean | null>();
      assert.equal(inactiveDoc?.isActive, false);

      // Multiple admin-created documents without catalogId remain valid under partial unique index
      const adminDoc1 = await ServiceModel.create({
        title: 'Custom Admin Service A',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Created without catalogId',
        pricingMode: 'fixed',
        price: 2500,
        isActive: true,
      });
      const adminDoc2 = await ServiceModel.create({
        title: 'Custom Admin Service B',
        category: 'Yoga',
        subcategory: 'Core Yoga Classes',
        description: 'Created without catalogId 2',
        pricingMode: 'contact',
        price: 0,
        isActive: true,
      });
      assert.ok(adminDoc1._id);
      assert.ok(adminDoc2._id);

      // Direct duplicate catalogId insert is rejected by MongoDB partial unique index (E11000)
      await assert.rejects(
        () =>
          ServiceModel.collection.insertOne({
            catalogId: 'reiki-training-reiki-level-1-2',
            title: 'Duplicate Attempt',
            category: 'Reiki',
            subcategory: 'Training & Certification',
            description: 'Should fail on unique index',
            pricingMode: 'fixed',
            price: 1000,
            isActive: true,
          }),
        (err: unknown) => {
          const code = (err as { code?: number })?.code;
          return code === 11000;
        }
      );

      // Clean up custom admin test docs so count remains exact if inspected next
      await ServiceModel.deleteMany({ _id: { $in: [adminDoc1._id, adminDoc2._id] } });
    });

    it('11-12. Reports legacy matches without automatic mutation and blocks unsafe conflicting data', async () => {
      const LegacyServiceModel = conn.model<IService>(
        'ServiceLegacyIsolated',
        ServiceSchema,
        'services_legacy_isolated'
      );
      await ensureServiceSeedIndexes(LegacyServiceModel);

      const firstEntry = CENTRALIZED_SERVICES_CATALOG[0];
      await LegacyServiceModel.create({
        title: firstEntry.title,
        category: firstEntry.category,
        subcategory: firstEntry.subcategory,
        description: 'Manually entered pre-seed service',
        pricingMode: 'fixed',
        price: 19999,
        isActive: false,
      });

      const legacyRepo = createMongooseServiceSeedRepository(LegacyServiceModel);
      const dryLegacy = await seedServices(legacyRepo, { apply: false });
      assert.equal(dryLegacy.status, 'DRY_RUN_BLOCKED');
      assert.equal(dryLegacy.preflight.legacyMatches.length, 1);

      const applyLegacy = await seedServices(legacyRepo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(applyLegacy.ok, false);
      assert.equal(applyLegacy.status, 'BLOCKED');
      assert.equal(await LegacyServiceModel.countDocuments({}), 1);

      const legacyAfter = await LegacyServiceModel.findOne({}).lean<IServiceLean | null>();
      assert.equal(legacyAfter?.description, 'Manually entered pre-seed service');
      assert.equal(legacyAfter?.catalogId, undefined);

      // Conflict case: same title/category/subcategory claimed by a mismatched catalogId
      await LegacyServiceModel.create({
        catalogId: 'reiki-training-conflicting-id',
        title: CENTRALIZED_SERVICES_CATALOG[1].title,
        category: CENTRALIZED_SERVICES_CATALOG[1].category,
        subcategory: CENTRALIZED_SERVICES_CATALOG[1].subcategory,
        description: 'Conflicting record',
        pricingMode: 'fixed',
        price: 55000,
        isActive: true,
      });

      const conflictRes = await seedServices(legacyRepo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(conflictRes.ok, false);
      assert.equal(conflictRes.status, 'BLOCKED');
      assert.equal(conflictRes.preflight.conflicts.length, 1);
    });

    it('13. Concurrent seed executions do not create duplicate catalogId records under required unique index', async () => {
      const ConcurrentServiceModel = conn.model<IService>(
        'ServiceConcurrentIsolated',
        ServiceSchema,
        'services_concurrent_isolated'
      );
      const inspected = await ensureServiceSeedIndexes(ConcurrentServiceModel);
      assert.equal(inspected.hasUniqueCatalogIdIndex, true);

      const repo1 = createMongooseServiceSeedRepository(ConcurrentServiceModel);
      const repo2 = createMongooseServiceSeedRepository(ConcurrentServiceModel);

      const [r1, r2] = await Promise.all([
        seedServices(repo1, {
          apply: true,
          expectedTargetDb: GUARD.dbName,
          confirmTargetDb: GUARD.dbName,
        }),
        seedServices(repo2, {
          apply: true,
          expectedTargetDb: GUARD.dbName,
          confirmTargetDb: GUARD.dbName,
        }),
      ]);

      // Neither call may silently leave duplicates in MongoDB
      const totalDocs = await ConcurrentServiceModel.countDocuments({});
      assert.equal(totalDocs, 114);
      assert.equal(r1.insertedCount + r2.insertedCount, 114);

      const distinctCatalogIds = await ConcurrentServiceModel.distinct('catalogId');
      assert.equal(distinctCatalogIds.length, 114);

      // Index inspection reflects expected metadata on non-empty collection
      const meta = await inspectServiceCollectionIndexes(ConcurrentServiceModel);
      assert.equal(meta.collectionExists, true);
      assert.equal(meta.hasUniqueCatalogIdIndex, true);
    });

    it('14-15. Target guard rejects protected databases even when disposable tests are active', () => {
      for (const protectedName of ['celestials', 'production', 'admin', 'local', 'config']) {
        const res = validateSeedTargetUri(`mongodb://127.0.0.1:27017/${protectedName}`, {
          requireDisposableName: false,
        });
        assert.equal(res.ok, false, `Expected ${protectedName} to be rejected`);
      }
    });
  }
);
