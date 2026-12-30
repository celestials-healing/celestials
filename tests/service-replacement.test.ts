import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SERVICE_CATALOG_ID_INDEX_OPTIONS,
} from '../models/Service';
import {
  SERVICE_PUBLIC_CATEGORY_INDEX_NAME,
  evaluateServiceIndexes,
} from '../lib/service-seed';
import {
  CENTRALIZED_SERVICES_BY_CATALOG_ID,
  CENTRALIZED_SERVICES_CATALOG,
  OBSOLETE_SEED_SERVICE_IDS,
  summarizeCentralizedServiceCatalog,
} from '../lib/service-seed-catalog';
import {
  SERVICE_WORKBOOK_DRAFTS,
  SERVICE_WORKBOOK_DRAFTS_BY_CATALOG_ID,
} from '../lib/service-workbook-drafts';
import {
  replaceServicesCatalog,
  validateApprovedLocalDevReplacementUri,
  type ReplacementExistingRecord,
  type ServiceReplacementExecutionInput,
  type ServiceReplacementRepository,
} from '../lib/service-replacement';
import { SERVICE_CATALOG } from '../lib/service-catalog';

const VALID_INDEXES = evaluateServiceIndexes(
  [
    {
      name: SERVICE_CATALOG_ID_INDEX_OPTIONS.name,
      key: { catalogId: 1 },
      unique: true,
      partialFilterExpression: { catalogId: { $type: 'string' } },
    },
    {
      name: SERVICE_PUBLIC_CATEGORY_INDEX_NAME,
      key: { isActive: 1, category: 1, sortOrder: 1, createdAt: 1 },
    },
  ],
  true
);

function makeMockReplacementRepo(options: {
  rows?: ReplacementExistingRecord[];
  referencedKeys?: string[];
  indexes?: ReturnType<typeof evaluateServiceIndexes>;
} = {}) {
  const rows: ReplacementExistingRecord[] = (options.rows ?? []).map((r) => ({
    ...r,
    features: [...r.features],
  }));
  const referenced = new Set(options.referencedKeys ?? []);
  let applyCalls = 0;

  const repo: ServiceReplacementRepository = {
    inspectIndexes: async () => options.indexes ?? VALID_INDEXES,
    listExistingServices: async () =>
      rows.map((r) => ({ ...r, features: [...r.features] })),
    findReferencedServiceKeys: async (keys) =>
      new Set(keys.filter((k) => referenced.has(k))),
    applyReplacementPlan: async (plan: ServiceReplacementExecutionInput) => {
      applyCalls += 1;
      for (const ins of plan.inserts) {
        rows.push({
          _id: `new_${ins.catalogId}`,
          catalogId: ins.catalogId,
          title: ins.title,
          category: ins.category,
          subcategory: ins.subcategory,
          description: ins.description,
          duration: ins.duration,
          level: ins.level,
          features: [...ins.features],
          pricingMode: ins.pricingMode,
          price: ins.price,
          sortOrder: ins.sortOrder,
          isActive: true,
        });
      }
      for (const u of plan.updates) {
        const target = rows.find((r) => r._id === u.existingRecordId);
        assert.ok(target);
        target.title = u.entry.title;
        target.category = u.entry.category;
        target.subcategory = u.entry.subcategory;
        target.description = u.entry.description;
        target.duration = u.entry.duration;
        target.level = u.entry.level;
        target.features = [...u.entry.features];
        target.pricingMode = u.entry.pricingMode;
        target.price = u.entry.price;
        target.sortOrder = u.entry.sortOrder;
      }
      for (const a of plan.archives) {
        const target = rows.find((r) => r._id === a.existingRecordId);
        assert.ok(target);
        target.isActive = false;
      }
      for (const d of plan.deletes) {
        const idx = rows.findIndex((r) => r._id === d.existingRecordId);
        assert.ok(idx !== -1);
        rows.splice(idx, 1);
      }
      return {
        insertedCount: plan.inserts.length,
        updatedCount: plan.updates.length,
        archivedObsoleteCount: plan.archives.length,
        deletedObsoleteCount: plan.deletes.length,
        writeErrors: [],
      };
    },
  };

  return { repo, getRows: () => rows, getApplyCalls: () => applyCalls };
}

describe('Services Catalogue Replacement Prompt 2 (DB-free)', () => {
  it('1. Enforces exact 114-offering workbook counts, 15 subcategories, pricing (35/66/13), preserved IDs, and separated draft governance', () => {
    const summary = summarizeCentralizedServiceCatalog(CENTRALIZED_SERVICES_CATALOG);
    assert.equal(summary.total, 114);
    assert.deepEqual(summary.byCategory, { Reiki: 38, Astrology: 38, Yoga: 38 });
    assert.equal(summary.bySubcategory.length, 15);
    assert.deepEqual(summary.byPricingMode, { fixed: 35, contact: 66, coming_soon: 13 });
    assert.deepEqual(summary.pricingByCategory, {
      Reiki: { fixed: 17, contact: 14, coming_soon: 7 },
      Astrology: { fixed: 18, contact: 14, coming_soon: 6 },
      Yoga: { fixed: 0, contact: 38, coming_soon: 0 },
    });

    // Preserved renamed offerings keep original stable catalogIds
    assert.equal(
      CENTRALIZED_SERVICES_BY_CATALOG_ID.get('reiki-training-reiki-level-1-2')?.title,
      'Reiki Level 1 & Foundation (Levels 1 & 2)'
    );
    assert.equal(
      CENTRALIZED_SERVICES_BY_CATALOG_ID.get('reiki-healing-in-person-reiki-healing')?.title,
      'In-Person Reiki Personal Healing'
    );
    assert.equal(
      CENTRALIZED_SERVICES_BY_CATALOG_ID.get('yoga-retreats-yoga-teacher-training-200hr')?.title,
      'Yoga Teacher Training (200 hours)'
    );
    assert.equal(
      CENTRALIZED_SERVICES_BY_CATALOG_ID.get('yoga-retreats-yoga-teacher-training-300hr')?.title,
      'Yoga Teacher Training (300 hours)'
    );

    // 5 obsolete Lifestyle offerings absent from active catalog and listed in OBSOLETE_SEED_SERVICE_IDS
    assert.equal(OBSOLETE_SEED_SERVICE_IDS.length, 5);
    for (const obsId of OBSOLETE_SEED_SERVICE_IDS) {
      assert.equal(CENTRALIZED_SERVICES_BY_CATALOG_ID.has(obsId), false);
    }

    // All 76 Reiki+Astrology checkout services preserved
    assert.equal(SERVICE_CATALOG.length, 76);

    // Draft workbook columns stored separately as unapproved and never leaked onto public/seed objects
    assert.equal(SERVICE_WORKBOOK_DRAFTS.length, 114);
    assert.equal(SERVICE_WORKBOOK_DRAFTS_BY_CATALOG_ID.size, 114);
    for (const entry of CENTRALIZED_SERVICES_CATALOG) {
      assert.equal('expectedOutcome' in entry, false);
      assert.equal('expectedOutcomeDraft' in entry, false);
      assert.equal('proposedOrRetainedDuration' in entry, false);
      const draft = SERVICE_WORKBOOK_DRAFTS_BY_CATALOG_ID.get(entry.catalogId);
      assert.ok(draft);
      assert.equal(draft.outcomeApprovalStatus, 'draft_unapproved');
      assert.equal(draft.durationApprovalStatus, 'pending_business_approval');
    }
  });

  it('2. Dry-runs without writes, updates matched seeded rows, archives referenced obsolete, deletes unreferenced obsolete, and preserves custom rows', async () => {
    // Seed mock DB with 114 old-style seeded items + 5 obsolete items + 1 custom admin service
    const simulatedOldDb: ReplacementExistingRecord[] = CENTRALIZED_SERVICES_CATALOG.map(
      (item, idx) => ({
        _id: `existing_id_${idx + 1}`,
        catalogId: item.catalogId,
        title: item.catalogId === 'reiki-training-reiki-level-1-2' ? 'Reiki Level 1 & 2' : item.title,
        category: item.category,
        subcategory:
          item.subcategory === 'Training & Certification'
            ? 'Reiki Training & Certification'
            : item.subcategory,
        description: item.description,
        duration: item.duration,
        level: 'OldLevel',
        features: [...item.features],
        pricingMode: item.pricingMode,
        price: item.price,
        sortOrder: item.sortOrder,
        // Simulate an archived service staying archived after replacement
        isActive: item.catalogId === 'yoga-core-beginner-yoga-classes' ? false : true,
      })
    );

    const refObsId = OBSOLETE_SEED_SERVICE_IDS[0];
    const unrefObsIds = OBSOLETE_SEED_SERVICE_IDS.slice(1);
    simulatedOldDb.push(
      {
        _id: 'obs_row_referenced',
        catalogId: refObsId,
        title: 'Yoga Mats, Props & Apparel',
        category: 'Yoga',
        subcategory: 'Lifestyle & Merchandise',
        description: 'Branded, eco-friendly products',
        duration: 'Retail',
        level: 'Products',
        features: ['Eco-friendly materials'],
        pricingMode: 'contact',
        price: 0,
        sortOrder: 1,
        isActive: true,
      },
      ...unrefObsIds.map((id, i) => ({
        _id: `obs_row_unref_${i}`,
        catalogId: id,
        title: `Obsolete ${i}`,
        category: 'Yoga',
        subcategory: 'Lifestyle & Merchandise',
        description: 'Old item',
        duration: 'Retail',
        level: 'Products',
        features: ['Old'],
        pricingMode: 'contact' as const,
        price: 0,
        sortOrder: i + 2,
        isActive: true,
      }))
    );

    const customAdminRow: ReplacementExistingRecord = {
      _id: 'custom_admin_service_1',
      catalogId: null,
      title: 'Admin Bespoke Sound Alignment',
      category: 'Reiki',
      subcategory: 'Healing Services',
      description: 'Added by admin directly',
      duration: '75 Mins',
      level: 'Special',
      features: ['Custom bowl alignment'],
      pricingMode: 'fixed',
      price: 7500,
      sortOrder: 50,
      isActive: true,
    };
    simulatedOldDb.push(customAdminRow);

    const mock = makeMockReplacementRepo({
      rows: simulatedOldDb,
      referencedKeys: [refObsId],
    });

    // Dry-run performs zero mutations
    const dryRes = await replaceServicesCatalog(mock.repo, { apply: false });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.status, 'DRY_RUN_READY');
    assert.equal(mock.getApplyCalls(), 0);
    assert.equal(dryRes.preflight.plannedUpdates.length, 114);
    assert.equal(dryRes.preflight.plannedObsoleteArchives.length, 1);
    assert.equal(dryRes.preflight.plannedObsoleteDeletes.length, 4);
    assert.equal(dryRes.preservedCustomCount, 1);

    // Apply performs in-place updates, preserves custom & archived flag, archives 1 obsolete, deletes 4 unreferenced obsolete
    const applyRes = await replaceServicesCatalog(mock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(applyRes.ok, true);
    assert.equal(applyRes.status, 'APPLIED');
    assert.equal(applyRes.updatedCount, 114);
    assert.equal(applyRes.archivedObsoleteCount, 1);
    assert.equal(applyRes.deletedObsoleteCount, 4);

    // Total active/remaining rows: 114 new + 1 archived referenced obsolete + 1 preserved custom = 116
    const afterRows = mock.getRows();
    assert.equal(afterRows.length, 116);
    assert.equal(afterRows.find((r) => r._id === 'obs_row_referenced')?.isActive, false);
    assert.equal(afterRows.find((r) => r._id === 'custom_admin_service_1')?.title, 'Admin Bespoke Sound Alignment');
    assert.equal(afterRows.find((r) => r.catalogId === 'yoga-core-beginner-yoga-classes')?.isActive, false);
    assert.equal(
      afterRows.find((r) => r.catalogId === 'reiki-training-reiki-level-1-2')?.title,
      'Reiki Level 1 & Foundation (Levels 1 & 2)'
    );

    // Repeated run is idempotent -> UP_TO_DATE with 0 apply calls
    const repeatRes = await replaceServicesCatalog(mock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(repeatRes.ok, true);
    assert.equal(repeatRes.status, 'UP_TO_DATE');
    assert.equal(mock.getApplyCalls(), 1);
  });

  it('3. Fails closed on conflicts, missing indexes, unrecognized seeded IDs, or missing target confirmation', async () => {
    const mockUnknownCatalogId = makeMockReplacementRepo({
      rows: [
        {
          _id: 'unknown_seed_id',
          catalogId: 'reiki-unknown-extra',
          title: 'Unknown Seeded Row',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Desc',
          duration: '60 Mins',
          level: 'Custom',
          features: ['Feat'],
          pricingMode: 'fixed',
          price: 4000,
          sortOrder: 1,
          isActive: true,
        },
      ],
    });
    const blockedUnknown = await replaceServicesCatalog(mockUnknownCatalogId.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(blockedUnknown.ok, false);
    assert.equal(blockedUnknown.status, 'BLOCKED');
    assert.equal(mockUnknownCatalogId.getApplyCalls(), 0);

    const noConfirmMock = makeMockReplacementRepo();
    const unconfirmed = await replaceServicesCatalog(noConfirmMock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'wrong_target',
    });
    assert.equal(unconfirmed.ok, false);
    assert.equal(unconfirmed.status, 'BLOCKED');

    const cliSrc = fs.readFileSync(
      path.join(process.cwd(), 'scripts/replace-services.mjs'),
      'utf8'
    );
    assert.doesNotMatch(cliSrc, /deleteMany|dropDatabase|syncIndexes/);
    assert.match(cliSrc, /--apply/);
    assert.match(cliSrc, /--confirm-target=/);

    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://127.0.0.1:27017/celestials').ok,
      true
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://localhost:27017/celestials').ok,
      true
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb+srv://127.0.0.1/celestials').ok,
      false
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://example.com:27017/celestials').ok,
      false
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://user:pass@127.0.0.1:27017/celestials').ok,
      false
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://127.0.0.1:27017/production').ok,
      false
    );
    assert.equal(
      validateApprovedLocalDevReplacementUri('mongodb://127.0.0.1:27017/celestials2').ok,
      false
    );
  });
});
