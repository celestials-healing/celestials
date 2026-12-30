/**
 * Isolated Disposable MongoDB Integration Tests for Controlled Catalogue Replacement (Prompt 2).
 *
 * SAFETY GUARD:
 * Runs ONLY when explicitly opted-in via:
 *   - CELESTIALS_RUN_DISPOSABLE_DB_TESTS=1
 *   - DISPOSABLE_MONGODB_URI=mongodb://127.0.0.1:27017/celestials_temp_test_...
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose, { type Connection, type Model } from 'mongoose';
import {
  isSafeToDropDisposableDatabase,
  resolveDisposableTestExecutionConfig,
} from '../lib/disposable-db-guard';
import { PaymentSchema, type IPayment } from '../models/Payment';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import { ServiceSchema, type IService, type IServiceLean } from '../models/Service';
import { ensureServiceSeedIndexes } from '../lib/service-seed';
import {
  CENTRALIZED_SERVICES_CATALOG,
  OBSOLETE_SEED_SERVICE_IDS,
} from '../lib/service-seed-catalog';
import {
  createMongooseServiceReplacementRepository,
  replaceServicesCatalog,
} from '../lib/service-replacement';

const GUARD = resolveDisposableTestExecutionConfig(process.env);

describe(
  'Services Catalogue Replacement Prompt 2 — Isolated Disposable MongoDB Integration',
  { skip: !GUARD.enabled },
  () => {
    if (!GUARD.enabled) return;

    let createdSafely = false;
    let conn: Connection;
    let ServiceModel: Model<IService>;
    let PaymentModel: Model<IPayment>;
    let PaymentOrderModel: Model<IPaymentOrder>;

    before(async () => {
      assert.match(GUARD.dbName, /^celestials_temp_test_/);
      conn = await mongoose.createConnection(GUARD.uri).asPromise();
      const db = conn.db;
      assert.ok(db);
      const existingCollections = await db.listCollections().toArray();
      assert.equal(existingCollections.length, 0);
      createdSafely = true;

      ServiceModel = conn.model<IService>('Service', ServiceSchema);
      PaymentModel = conn.model<IPayment>('Payment', PaymentSchema);
      PaymentOrderModel = conn.model<IPaymentOrder>('PaymentOrder', PaymentOrderSchema);
      await ensureServiceSeedIndexes(ServiceModel);
    });

    after(async () => {
      if (!conn) return;
      assert.equal(
        isSafeToDropDisposableDatabase({
          createdSafely,
          readyState: conn.readyState,
          connectedDbName: conn.name || '',
          connectedHost: conn.host || '',
          expectedDbName: GUARD.dbName,
        }),
        true
      );
      await conn.dropDatabase();
      await conn.close();
    });

    it('replaces superseded 119 seeded catalogue with 114 offerings, archives payment-referenced obsolete row, deletes unreferenced obsolete rows, and preserves custom rows + _id/createdAt', async () => {
      // Seed simulated prior 119 records (using old names/subcategories for a subset + all 5 obsolete rows)
      const oldSeedDocs = CENTRALIZED_SERVICES_CATALOG.map((item) => ({
        catalogId: item.catalogId,
        title:
          item.catalogId === 'reiki-training-reiki-level-1-2'
            ? 'Reiki Level 1 & 2'
            : item.title,
        category: item.category,
        subcategory:
          item.category === 'Reiki' && item.subcategory === 'Training & Certification'
            ? 'Reiki Training & Certification'
            : item.subcategory,
        description: item.description,
        duration: item.duration,
        level: 'OldFormat',
        features: [...item.features],
        pricingMode: item.pricingMode,
        price: item.price,
        sortOrder: item.sortOrder,
        isActive: item.catalogId === 'reiki-digital-online-reiki-attunements' ? false : true,
        imageUrls: [],
      }));

      for (let i = 0; i < OBSOLETE_SEED_SERVICE_IDS.length; i += 1) {
        oldSeedDocs.push({
          catalogId: OBSOLETE_SEED_SERVICE_IDS[i],
          title: `Legacy Yoga Lifestyle ${i + 1}`,
          category: 'Yoga',
          subcategory: 'Lifestyle & Merchandise',
          description: 'Obsolete lifestyle item',
          duration: 'Retail',
          level: 'Products',
          features: ['Old highlight'],
          pricingMode: 'contact',
          price: 0,
          sortOrder: i + 1,
          isActive: true,
          imageUrls: [],
        });
      }

      await ServiceModel.insertMany(oldSeedDocs);
      const customDoc = await ServiceModel.create({
        title: 'Admin Created Custom Retreat',
        category: 'Yoga',
        subcategory: 'Retreats & Certifications',
        description: 'Unrelated custom admin record',
        pricingMode: 'contact',
        price: 0,
        isActive: true,
      });

      const originalLevel1Doc = await ServiceModel.findOne({
        catalogId: 'reiki-training-reiki-level-1-2',
      }).lean<IServiceLean | null>();
      assert.ok(originalLevel1Doc);

      // Reference only 1 obsolete item in PaymentOrder
      const refObsCatalogId = OBSOLETE_SEED_SERVICE_IDS[0];
      await PaymentOrderModel.create({
        orderId: 'order_obs_ref_1',
        userId: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
        userEmail: 'seeker@example.com',
        itemType: 'reiki-service',
        itemId: refObsCatalogId,
        amountPaise: 10000,
        amountRupees: 100,
        currency: 'INR',
        status: 'PAID',
      });

      const repo = createMongooseServiceReplacementRepository(
        ServiceModel,
        PaymentModel,
        PaymentOrderModel
      );

      // 1. Dry-run makes zero mutations
      const dry = await replaceServicesCatalog(repo, { apply: false });
      assert.equal(dry.ok, true);
      assert.equal(dry.status, 'DRY_RUN_READY');
      assert.equal(await ServiceModel.countDocuments({}), 120);

      // 2. Apply updates 114, archives 1 referenced obsolete, deletes 4 unreferenced obsolete, preserves custom
      const applied = await replaceServicesCatalog(repo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(applied.ok, true);
      assert.equal(applied.status, 'APPLIED');
      assert.equal(applied.updatedCount, 114);
      assert.equal(applied.archivedObsoleteCount, 1);
      assert.equal(applied.deletedObsoleteCount, 4);
      assert.equal(applied.preservedCustomCount, 1);

      const updatedLevel1 = await ServiceModel.findOne({
        catalogId: 'reiki-training-reiki-level-1-2',
      }).lean<IServiceLean | null>();
      assert.ok(updatedLevel1);
      assert.equal(String(updatedLevel1._id), String(originalLevel1Doc._id));
      assert.equal(updatedLevel1.title, 'Reiki Level 1 & Foundation (Levels 1 & 2)');
      assert.equal(updatedLevel1.subcategory, 'Training & Certification');
      assert.equal(updatedLevel1.level, 'Certification');
      assert.equal(
        new Date(updatedLevel1.createdAt!).getTime(),
        new Date(originalLevel1Doc.createdAt!).getTime()
      );

      // Archived seeded item stays inactive
      const archivedSeeded = await ServiceModel.findOne({
        catalogId: 'reiki-digital-online-reiki-attunements',
      }).lean<IServiceLean | null>();
      assert.equal(archivedSeeded?.isActive, false);

      // Obsolete referenced row archived; unreferenced deleted; custom untouched
      assert.equal(
        (await ServiceModel.findOne({ catalogId: refObsCatalogId }).lean<IServiceLean | null>())?.isActive,
        false
      );
      assert.equal(
        await ServiceModel.countDocuments({ catalogId: { $in: OBSOLETE_SEED_SERVICE_IDS.slice(1) } }),
        0
      );
      assert.equal(
        (await ServiceModel.findById(customDoc._id).lean<IServiceLean | null>())?.title,
        'Admin Created Custom Retreat'
      );

      // 3. Repeated apply is strictly idempotent -> UP_TO_DATE
      const repeat = await replaceServicesCatalog(repo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(repeat.ok, true);
      assert.equal(repeat.status, 'UP_TO_DATE');
      assert.equal(await ServiceModel.countDocuments({}), 116);
    });
  }
);
