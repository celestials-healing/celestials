import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isSafeToDropDisposableDatabase,
  validateDisposableDbUri,
} from '../lib/disposable-db-guard';
import { SERVICE_CATALOG_ID_INDEX_OPTIONS } from '../models/Service';
import { SERVICE_CATALOG } from '../lib/service-catalog';
import {
  CENTRALIZED_SERVICES_CATALOG,
  validateCentralizedServiceCatalog,
} from '../lib/service-seed-catalog';
import {
  SERVICE_PUBLIC_CATEGORY_INDEX_NAME,
  evaluateServiceIndexes,
  seedServices,
  validateSeedTargetUri,
  type ExistingServiceSnapshot,
  type ServiceIndexInspection,
  type ServiceSeedRepository,
} from '../lib/service-seed';

function makeMockRepo(options: {
  existing?: ExistingServiceSnapshot[];
  indexes?: ServiceIndexInspection;
  bulkErrorAtIndex?: number;
} = {}) {
  const rows: ExistingServiceSnapshot[] = [...(options.existing ?? [])];
  let bulkCalls = 0;

  const indexes: ServiceIndexInspection =
    options.indexes ??
    evaluateServiceIndexes(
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

  const repo: ServiceSeedRepository = {
    inspectIndexes: async () => indexes,
    listExistingServices: async () => rows.map((r) => ({ ...r })),
    bulkInsertCatalogEntries: async (entries) => {
      bulkCalls += 1;
      if (typeof options.bulkErrorAtIndex === 'number') {
        return {
          upsertedCount: Math.max(0, entries.length - 1),
          matchedCount: 0,
          writeErrors: [
            {
              index: options.bulkErrorAtIndex,
              code: 11000,
              message: 'E11000 duplicate key error',
            },
          ],
        };
      }

      let upsertedCount = 0;
      let matchedCount = 0;
      for (const entry of entries) {
        const exists = rows.some((r) => r.catalogId === entry.catalogId);
        if (exists) {
          matchedCount += 1;
        } else {
          rows.push({
            _id: `mock_${rows.length + 1}`,
            catalogId: entry.catalogId,
            title: entry.title,
            category: entry.category,
            subcategory: entry.subcategory,
            isActive: true,
          });
          upsertedCount += 1;
        }
      }
      return { upsertedCount, matchedCount, writeErrors: [] };
    },
  };

  return {
    repo,
    getRows: () => rows,
    getBulkCalls: () => bulkCalls,
  };
}

describe('Services Management Prompt 4 — Safe Seed Engine & Target Guards (DB-free)', () => {
  it('1. Dry run performs zero writes and plans 114 inserts on empty target', async () => {
    const mock = makeMockRepo();
    const res = await seedServices(mock.repo, { apply: false });

    assert.equal(mock.getBulkCalls(), 0);
    assert.equal(mock.getRows().length, 0);
    assert.equal(res.mode, 'dry-run');
    assert.equal(res.status, 'DRY_RUN_READY');
    assert.equal(res.ok, true);
    assert.equal(res.insertedCount, 0);
    assert.equal(res.preflight.totalCatalogEntries, 114);
    assert.equal(res.preflight.plannedInserts.length, 114);
    assert.equal(res.preflight.existingIds.length, 0);
    assert.equal(res.preflight.legacyMatches.length, 0);
    assert.equal(res.preflight.conflicts.length, 0);
  });

  it('2. First apply inserts 114, second apply plans/inserts 0 and leaves admin edits & inactive status untouched', async () => {
    const mock = makeMockRepo();
    const first = await seedServices(mock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(first.ok, true);
    assert.equal(first.status, 'APPLIED');
    assert.equal(first.insertedCount, 114);
    assert.equal(mock.getRows().length, 114);

    // Simulate admin edit of title + deactivation of another seeded row
    mock.getRows()[0].title = 'Reiki Level 1 & Foundation (Admin Renamed)';
    mock.getRows()[1].isActive = false;

    const secondDry = await seedServices(mock.repo, { apply: false });
    assert.equal(secondDry.preflight.plannedInserts.length, 0);
    assert.equal(secondDry.preflight.existingIds.length, 114);

    const secondApply = await seedServices(mock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(secondApply.ok, true);
    assert.equal(secondApply.status, 'UP_TO_DATE');
    assert.equal(secondApply.insertedCount, 0);
    assert.equal(mock.getBulkCalls(), 1);
    assert.equal(mock.getRows()[0].title, 'Reiki Level 1 & Foundation (Admin Renamed)');
    assert.equal(mock.getRows()[1].isActive, false);
  });

  it('3. Reports legacy title matches and blocks apply (fail-closed) without modifying legacy rows', async () => {
    const target = CENTRALIZED_SERVICES_CATALOG[0];
    const mock = makeMockRepo({
      existing: [
        {
          _id: 'legacy_row_1',
          catalogId: null,
          title: target.title.toLowerCase(),
          category: target.category,
          subcategory: target.subcategory,
          isActive: false,
        },
      ],
    });

    const dry = await seedServices(mock.repo, { apply: false });
    assert.equal(dry.status, 'DRY_RUN_BLOCKED');
    assert.equal(dry.preflight.legacyMatches.length, 1);
    assert.equal(dry.preflight.legacyMatches[0].existingRecordId, 'legacy_row_1');

    const applyRes = await seedServices(mock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(applyRes.ok, false);
    assert.equal(applyRes.status, 'BLOCKED');
    assert.equal(mock.getBulkCalls(), 0);
    assert.equal(mock.getRows().length, 1);
    assert.equal(mock.getRows()[0].catalogId, null);
  });

  it('4. Detects conflicts (duplicate catalogId / mismatched identity / duplicate legacy) and blocks apply', async () => {
    const target = CENTRALIZED_SERVICES_CATALOG[0];
    const dupCatalogMock = makeMockRepo({
      existing: [
        {
          _id: 'dup_1',
          catalogId: target.catalogId,
          title: target.title,
          category: target.category,
          subcategory: target.subcategory,
        },
        {
          _id: 'dup_2',
          catalogId: target.catalogId,
          title: target.title,
          category: target.category,
          subcategory: target.subcategory,
        },
      ],
    });

    const res1 = await seedServices(dupCatalogMock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(res1.ok, false);
    assert.equal(res1.status, 'BLOCKED');
    assert.equal(res1.preflight.conflicts.length, 1);
    assert.equal(dupCatalogMock.getBulkCalls(), 0);

    // Same title/category/subcategory claimed by a different catalogId
    const mismatchMock = makeMockRepo({
      existing: [
        {
          _id: 'mismatch_1',
          catalogId: 'reiki-training-other-id',
          title: target.title,
          category: target.category,
          subcategory: target.subcategory,
        },
      ],
    });
    const res2 = await seedServices(mismatchMock.repo, { apply: false });
    assert.equal(res2.status, 'DRY_RUN_BLOCKED');
    assert.equal(res2.preflight.conflicts.length, 1);
  });

  it('5. Blocks apply when required partial unique index is missing or conflicting, and reports partial bulkWrite errors', async () => {
    const missingIndexMock = makeMockRepo({
      indexes: evaluateServiceIndexes([], true),
    });

    const blockedRes = await seedServices(missingIndexMock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(blockedRes.ok, false);
    assert.equal(blockedRes.status, 'BLOCKED');
    assert.equal(missingIndexMock.getBulkCalls(), 0);

    // Conflicting non-unique catalogId index blocks apply
    const badIdxMock = makeMockRepo({
      indexes: evaluateServiceIndexes(
        [{ name: 'catalogId_1', key: { catalogId: 1 }, unique: false }],
        true
      ),
    });
    assert.equal((await seedServices(badIdxMock.repo, { apply: false })).preflight.indexStatus.conflictingCatalogIdIndex, true);
    assert.equal(
      (
        await seedServices(badIdxMock.repo, {
          apply: true,
          expectedTargetDb: 'celestials_temp_test_mock',
          confirmTargetDb: 'celestials_temp_test_mock',
        })
      ).status,
      'BLOCKED'
    );

    // Missing confirmation blocks apply
    const unconfirmedMock = makeMockRepo();
    const unconfirmedRes = await seedServices(unconfirmedMock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'wrong_db_name',
    });
    assert.equal(unconfirmedRes.ok, false);
    assert.equal(unconfirmedRes.status, 'BLOCKED');
    assert.equal(unconfirmedMock.getBulkCalls(), 0);

    // Partial bulk write error is reported honestly as PARTIAL_FAILURE
    const partialMock = makeMockRepo({ bulkErrorAtIndex: 3 });
    const partialRes = await seedServices(partialMock.repo, {
      apply: true,
      expectedTargetDb: 'celestials_temp_test_mock',
      confirmTargetDb: 'celestials_temp_test_mock',
    });
    assert.equal(partialRes.ok, false);
    assert.equal(partialRes.status, 'PARTIAL_FAILURE');
    assert.equal(partialRes.writeErrors.length, 1);
  });

  it('6. Rejects unsafe/protected database targets and validates catalog invariants cleanly', () => {
    const forbiddenUris = [
      'mongodb://127.0.0.1:27017/celestials',
      'mongodb://127.0.0.1:27017/celestials2',
      'mongodb://127.0.0.1:27017/production',
      'mongodb://127.0.0.1:27017/admin',
      'mongodb://127.0.0.1:27017/local',
      'mongodb://127.0.0.1:27017/config',
      'mongodb+srv://cluster.mongodb.net/celestials_temp_test_x',
      'mongodb://remote.example.com:27017/celestials_temp_test_x',
      'mongodb://user:pass@127.0.0.1:27017/celestials_temp_test_x',
      'mongodb://127.0.0.1:27017,localhost:27018/celestials_temp_test_x',
      'mongodb://127.0.0.1:27017/celestials_temp_test_x?retryWrites=true',
      'mongodb://127.0.0.1:27017/celestials_temp_test_admin',
    ];

    for (const uri of forbiddenUris) {
      assert.equal(validateSeedTargetUri(uri).ok, false, `Should reject seed URI: ${uri}`);
      assert.equal(validateDisposableDbUri(uri).ok, false, `Should reject disposable URI: ${uri}`);
    }

    const okTarget = validateSeedTargetUri(
      'mongodb://127.0.0.1:27017/celestials_temp_test_services_seed_1',
      { primaryEnvUri: 'mongodb://127.0.0.1:27017/celestials' }
    );
    assert.equal(okTarget.ok, true);

    assert.equal(
      isSafeToDropDisposableDatabase({
        createdSafely: true,
        readyState: 1,
        connectedDbName: 'celestials',
        connectedHost: '127.0.0.1',
        expectedDbName: 'celestials',
      }),
      false
    );

    // Confirm catalog integrity & untouched 76-item checkout catalog
    const summary = validateCentralizedServiceCatalog(CENTRALIZED_SERVICES_CATALOG);
    assert.equal(summary.total, 114);
    assert.equal(SERVICE_CATALOG.length, 76);

    const seedCliSrc = fs.readFileSync(
      path.join(process.cwd(), 'scripts/seed-services.mjs'),
      'utf8'
    );
    assert.doesNotMatch(seedCliSrc, /deleteMany|dropDatabase|syncIndexes/);
    assert.match(seedCliSrc, /--apply/);
    assert.match(seedCliSrc, /--confirm-target=/);
  });
});
