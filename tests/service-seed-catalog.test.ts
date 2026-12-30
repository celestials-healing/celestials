import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ASTROLOGY_SERVICE_CATALOG,
  REIKI_SERVICE_CATALOG,
  SERVICE_CATALOG,
  SERVICE_CATALOG_BY_ID,
  YOGA_SERVICE_CATALOG,
} from '../lib/service-catalog';
import {
  CENTRALIZED_SERVICES_BY_CATALOG_ID,
  CENTRALIZED_SERVICES_CATALOG,
  EXPECTED_SEED_SERVICE_COUNTS,
  summarizeCentralizedServiceCatalog,
  validateCentralizedServiceCatalog,
} from '../lib/service-seed-catalog';

const ROOT = process.cwd();

describe('Services Management Prompt 3 — Centralized 114-Service Seed Catalogue (DB-free)', () => {
  it('1-5. Matches exact verified inventory: 114 total (Reiki 38, Astrology 38, Yoga 38) and exact 15 subcategory counts', () => {
    const summary = validateCentralizedServiceCatalog(CENTRALIZED_SERVICES_CATALOG);

    assert.equal(summary.total, 114);
    assert.equal(EXPECTED_SEED_SERVICE_COUNTS.total, 114);
    assert.deepEqual(summary.byCategory, {
      Reiki: 38,
      Astrology: 38,
      Yoga: 38,
    });

    const subCountMap = Object.fromEntries(
      summary.bySubcategory.map((entry) => [
        `${entry.category}::${entry.subcategory}`,
        entry.count,
      ])
    );

    assert.deepEqual(subCountMap, {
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
  });

  it('6-7. Uses deterministic unique catalogIds and isolates Reiki, Astrology, and Yoga cleanly', () => {
    const ids = CENTRALIZED_SERVICES_CATALOG.map((item) => item.catalogId);
    assert.equal(new Set(ids).size, 114);
    assert.equal(CENTRALIZED_SERVICES_BY_CATALOG_ID.size, 114);

    for (const item of CENTRALIZED_SERVICES_CATALOG) {
      assert.equal(
        item.catalogId.startsWith(`${item.category.toLowerCase()}-`),
        true,
        `Unexpected prefix for ${item.catalogId} under ${item.category}`
      );
      assert.equal(/^[a-f0-9]{24}$/i.test(item.catalogId), false);
    }

    // Legacy purchasable/static SERVICE_CATALOG remains strictly 76 Reiki+Astrology items
    assert.equal(SERVICE_CATALOG.length, 76);
    assert.equal(SERVICE_CATALOG_BY_ID.size, 76);
  });

  it('8-10. Preserves exact pricing modes and normalized prices (35 fixed, 66 contact, 13 coming_soon)', () => {
    const summary = summarizeCentralizedServiceCatalog();

    assert.deepEqual(summary.byPricingMode, {
      fixed: 35,
      contact: 66,
      coming_soon: 13,
    });

    assert.deepEqual(summary.pricingByCategory, {
      Reiki: { fixed: 17, contact: 14, coming_soon: 7 },
      Astrology: { fixed: 18, contact: 14, coming_soon: 6 },
      Yoga: { fixed: 0, contact: 38, coming_soon: 0 },
    });

    for (const item of CENTRALIZED_SERVICES_CATALOG) {
      if (item.pricingMode === 'fixed') {
        assert.equal(item.price > 0, true);
      } else {
        assert.equal(item.price, 0);
      }
    }
  });

  it('11-13. Preserves exact titles, descriptions, durations, badges, ordered highlights, and UI parity', () => {
    // Reiki & Astrology parity with existing catalog definitions and IDs
    for (const [subKey, def] of Object.entries(REIKI_SERVICE_CATALOG)) {
      def.services.forEach((orig, idx) => {
        const entry = CENTRALIZED_SERVICES_BY_CATALOG_ID.get(orig.id);
        assert.ok(entry, `Missing Reiki service ${orig.id}`);
        assert.equal(entry.catalogId.startsWith(`reiki-${subKey}-`), true);
        assert.equal(entry.title, orig.name);
        assert.equal(entry.category, 'Reiki');
        assert.equal(entry.subcategory, def.title);
        assert.equal(entry.description, orig.description);
        assert.equal(entry.duration, orig.duration);
        assert.equal(entry.level, orig.level);
        assert.equal(entry.price, orig.price);
        assert.deepEqual(entry.features, [...orig.features]);
        assert.equal(entry.sortOrder, idx + 1);
      });
    }

    for (const [subKey, def] of Object.entries(ASTROLOGY_SERVICE_CATALOG)) {
      def.services.forEach((orig, idx) => {
        const entry = CENTRALIZED_SERVICES_BY_CATALOG_ID.get(orig.id);
        assert.ok(entry, `Missing Astrology service ${orig.id}`);
        assert.equal(entry.catalogId.startsWith(`astrology-${subKey}-`), true);
        assert.equal(entry.title, orig.name);
        assert.equal(entry.category, 'Astrology');
        assert.equal(entry.subcategory, def.title);
        assert.equal(entry.description, orig.description);
        assert.equal(entry.duration, orig.duration);
        assert.equal(entry.level, orig.level);
        assert.equal(entry.price, orig.price);
        assert.deepEqual(entry.features, [...orig.features]);
        assert.equal(entry.sortOrder, idx + 1);
      });
    }

    // Exact parity between YOGA_SERVICE_CATALOG and CENTRALIZED_SERVICES_CATALOG (and Yoga UI reads DB props)
    assert.deepEqual(Object.keys(YOGA_SERVICE_CATALOG), [
      'core',
      'specialized',
      'holistic',
      'digital',
      'retreats',
    ]);

    for (const [subKey, catDef] of Object.entries(YOGA_SERVICE_CATALOG)) {
      catDef.services.forEach((catalogSvc, idx) => {
        assert.equal(catalogSvc.displayPrice, 'Contact Us');
        assert.equal(catalogSvc.price, 0);
        assert.equal(catalogSvc.features.length > 0, true);

        const seedEntry = CENTRALIZED_SERVICES_BY_CATALOG_ID.get(catalogSvc.id);
        assert.ok(seedEntry, `Missing centralized Yoga seed entry ${catalogSvc.id}`);
        assert.equal(seedEntry.catalogId.startsWith(`yoga-${subKey}-`), true);
        assert.equal(seedEntry.title, catalogSvc.name);
        assert.equal(seedEntry.category, 'Yoga');
        assert.equal(seedEntry.subcategory, catDef.title);
        assert.equal(seedEntry.description, catalogSvc.description);
        assert.equal(seedEntry.duration, catalogSvc.duration);
        assert.equal(seedEntry.level, catalogSvc.level);
        assert.equal(seedEntry.pricingMode, 'contact');
        assert.equal(seedEntry.price, 0);
        assert.equal(seedEntry.sortOrder, idx + 1);
        assert.deepEqual(seedEntry.features, [...catalogSvc.features]);
      });
    }

    const yogaUiSrc = fs.readFileSync(path.join(ROOT, 'app/Yoga/courses.tsx'), 'utf8');
    assert.match(yogaUiSrc, /groupPublicServicesBySubcategory\('Yoga'/);
  });

  it('14-15. Validator catches defects loudly and modules contain no image fields or DB/network side effects', () => {
    const seedSrc = fs.readFileSync(
      path.join(ROOT, 'lib/service-seed-catalog.ts'),
      'utf8'
    );
    const catalogSrc = fs.readFileSync(
      path.join(ROOT, 'lib/service-catalog.ts'),
      'utf8'
    );

    for (const src of [seedSrc, catalogSrc]) {
      assert.doesNotMatch(
        src,
        /from\s+['"]mongoose['"]|connectToDatabase|nodemailer|razorpay|cloudinary|createIndexes|syncIndexes|\bfetch\s*\(/i
      );
    }

    for (const entry of CENTRALIZED_SERVICES_CATALOG) {
      assert.equal('imageUrls' in entry, false);
      assert.equal('images' in entry, false);
    }

    // Validator rejects duplicate IDs, non-zero contact price, image fields, or count mismatch loudly
    const broken = CENTRALIZED_SERVICES_CATALOG.slice(0, 10).map((item) => ({ ...item }));
    broken[0] = { ...broken[0], price: 0 };
    (broken[1] as unknown as Record<string, unknown>).imageUrls = ['https://example.com/a.png'];
    broken[2] = { ...broken[2], catalogId: broken[0].catalogId };

    assert.throws(
      () => validateCentralizedServiceCatalog(broken),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /Expected 114 total services/);
        assert.match(err.message, /unexpected image field/);
        assert.match(err.message, /fixed pricingMode requires a positive finite INR price/);
        assert.match(err.message, /duplicate catalogId/);
        return true;
      }
    );
  });
});
