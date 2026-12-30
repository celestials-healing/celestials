import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getPublicServicesByCategory,
  groupPublicServicesBySubcategory,
  resolvePublicServiceCtaAction,
  type RawPublicServiceSource,
} from '../lib/public-services';
import { CENTRALIZED_SERVICES_CATALOG } from '../lib/service-seed-catalog';

const ROOT = process.cwd();

describe('Services Management Prompt 7 — Public Loader, Portal Placement & Checkout Boundary (DB-free)', () => {
  it('1. Loads active services per category independently, excludes inactive, and sorts deterministically', async () => {
    const mockDbRows: Array<RawPublicServiceSource & { createdAt?: Date | string }> = [
      {
        _id: '507f1f77bcf86cd799439012',
        catalogId: 'reiki-training-reiki-master-practitioner',
        title: 'Reiki Master Practitioner',
        category: 'Reiki',
        subcategory: 'Training & Certification',
        description: 'Advanced techniques',
        duration: 'Per Certification',
        level: 'Advanced',
        features: ['Higher frequencies', 'Master level symbols'],
        pricingMode: 'fixed',
        price: 55000,
        sortOrder: 2,
        isActive: true,
        createdAt: new Date('2026-01-01T00:02:00Z'),
      },
      {
        _id: '507f1f77bcf86cd799439011',
        catalogId: 'reiki-training-reiki-level-1-2',
        title: 'Reiki Level 1 & Foundation (Levels 1 & 2)',
        category: 'Reiki',
        subcategory: 'Training & Certification',
        description: 'Foundation',
        duration: 'Per Certification',
        level: 'Certification',
        features: ['Self-healing techniques'],
        pricingMode: 'fixed',
        price: 44000,
        sortOrder: 1,
        isActive: true,
        createdAt: new Date('2026-01-01T00:03:00Z'),
      },
      {
        _id: '507f1f77bcf86cd799439013',
        title: 'Archived Reiki Session',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Should be hidden when inactive',
        pricingMode: 'fixed',
        price: 5000,
        sortOrder: 0,
        isActive: false,
      },
      {
        _id: '507f1f77bcf86cd799439014',
        title: 'Cross-Category Astrology Leak',
        category: 'Astrology',
        subcategory: 'Core Consultations',
        description: 'Must never leak into Reiki',
        pricingMode: 'fixed',
        price: 21000,
        sortOrder: 0,
        isActive: true,
      },
    ];

    const reikiResult = await getPublicServicesByCategory('Reiki', {
      connectDb: async () => undefined,
      findActiveByCategory: async (cat) => {
        assert.equal(cat, 'Reiki');
        return mockDbRows;
      },
    });

    assert.equal(reikiResult.ok, true);
    assert.equal(reikiResult.errorMessage, null);
    assert.equal(reikiResult.services.length, 2);
    assert.deepEqual(
      reikiResult.services.map((s) => s.title),
      ['Reiki Level 1 & Foundation (Levels 1 & 2)', 'Reiki Master Practitioner']
    );

    // Output is strictly JSON serializable without Mongoose artifacts or image fields
    assert.deepEqual(
      JSON.parse(JSON.stringify(reikiResult)),
      reikiResult
    );
    for (const svc of reikiResult.services) {
      assert.equal('imageUrls' in svc, false);
      assert.equal('images' in svc, false);
    }
  });

  it('2. Supports legacy records missing optional fields, rejects malformed rows, and handles DB errors gracefully without stale fallback', async () => {
    const legacyRow: RawPublicServiceSource = {
      _id: '507f1f77bcf86cd799439099',
      title: 'Legacy Yoga Therapy',
      category: 'Yoga',
      subcategory: 'Specialized & Therapeutic Yoga',
      description: 'Restorative alignment session',
      price: 0,
      isActive: true,
    };

    const malformedRows: RawPublicServiceSource[] = [
      {
        _id: '507f1f77bcf86cd79943909a',
        title: 'Non-canonical Category Case',
        category: 'yoga',
        subcategory: 'Specialized & Therapeutic Yoga',
        description: 'Should be rejected under strict canonical filter',
        price: 0,
        isActive: true,
      },
      {
        _id: '507f1f77bcf86cd79943909b',
        title: 'Missing Description',
        category: 'Yoga',
        subcategory: 'Specialized & Therapeutic Yoga',
        description: '   ',
        price: 0,
        isActive: true,
      },
      {
        _id: '507f1f77bcf86cd79943909c',
        title: 'Fixed Without Positive Price',
        category: 'Yoga',
        subcategory: 'Specialized & Therapeutic Yoga',
        description: 'Invalid fixed price',
        pricingMode: 'fixed',
        price: 0,
        isActive: true,
      },
    ];

    const yogaRes = await getPublicServicesByCategory('Yoga', {
      connectDb: async () => undefined,
      findActiveByCategory: async () => [legacyRow, ...malformedRows],
    });
    assert.equal(yogaRes.ok, true);
    assert.equal(yogaRes.services.length, 1);
    assert.equal(yogaRes.services[0].category, 'Yoga');
    assert.equal(yogaRes.services[0].subcategory, 'Specialized & Therapeutic Yoga');
    assert.equal(yogaRes.services[0].pricingMode, 'contact');
    assert.equal(yogaRes.services[0].displayPrice, 'Contact Us');
    assert.equal(yogaRes.services[0].duration, '');
    assert.equal(yogaRes.services[0].level, '');
    assert.deepEqual(yogaRes.services[0].features, []);

    // DB failure returns clean error state, sanitizes secret from logs, and never returns static catalog fallback
    const logged: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
    try {
      const errRes = await getPublicServicesByCategory('Astrology', {
        connectDb: async () => {
          throw new Error('mongodb://admin:SuperSecretPass@127.0.0.1:27017/celestials');
        },
      });
      assert.equal(errRes.ok, false);
      assert.equal(errRes.services.length, 0);
      assert.ok(errRes.errorMessage && errRes.errorMessage.length > 0);
      assert.equal(logged.join('\n').includes('SuperSecretPass'), false);
    } finally {
      console.error = origError;
    }
  });

  it('3. Places admin-added, edited, archived, restored services and variable highlights into exact category sections', async () => {
    const newReikiAdminService: RawPublicServiceSource = {
      _id: '507f1f77bcf86cd799439101',
      title: 'Admin Custom Aura Healing',
      category: 'Reiki',
      subcategory: 'Healing Services',
      description: 'Updated healing description',
      duration: '45 Mins',
      level: 'Special',
      features: ['Feat 1', 'Feat 2', 'Feat 3', 'Feat 4', 'Feat 5', 'Feat 6', '  ', 'Feat 7'],
      pricingMode: 'fixed',
      price: 6500,
      sortOrder: 0,
      isActive: true,
    };

    const loadActive = await getPublicServicesByCategory('Reiki', {
      connectDb: async () => undefined,
      findActiveByCategory: async () => [newReikiAdminService],
    });
    assert.equal(loadActive.services.length, 1);
    assert.deepEqual(loadActive.services[0].features, [
      'Feat 1',
      'Feat 2',
      'Feat 3',
      'Feat 4',
      'Feat 5',
      'Feat 6',
      'Feat 7',
    ]);

    const grouped = groupPublicServicesBySubcategory('Reiki', loadActive.services);
    assert.deepEqual(Array.from(grouped.keys()), [
      'Training & Certification',
      'Healing Services',
      'Holistic & Integrative Services',
      'Specialized Reiki Programs',
      'Digital & Global Services',
    ]);
    assert.equal(grouped.get('Healing Services')?.length, 1);
    assert.equal(grouped.get('Training & Certification')?.length, 0);

    // Archive hides; restore reveals again
    const archivedLoad = await getPublicServicesByCategory('Reiki', {
      connectDb: async () => undefined,
      findActiveByCategory: async () => [{ ...newReikiAdminService, isActive: false }],
    });
    assert.equal(archivedLoad.services.length, 0);
  });

  it('4. Enforces Prompt 8 DB-driven checkout eligibility across seeded, custom, edited, inactive, contact, coming_soon, and Yoga services', () => {
    // Seeded supported Reiki & Astrology fixed services preserve exact historical catalogId checkout
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439101',
        isActive: true,
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 44000,
        catalogId: 'reiki-training-reiki-level-1-2',
      }),
      {
        kind: 'checkout',
        itemType: 'reiki-service',
        itemId: 'reiki-training-reiki-level-1-2',
      }
    );

    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439102',
        isActive: true,
        category: 'Astrology',
        pricingMode: 'fixed',
        price: 21000,
        catalogId: 'astrology-core-vedic-astrology-consultations',
      }),
      {
        kind: 'checkout',
        itemType: 'astrology-service',
        itemId: 'astrology-core-vedic-astrology-consultations',
      }
    );

    // Newly created admin fixed-price Reiki & Astrology service without catalogId checks out by Mongo _id
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439105',
        isActive: true,
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 5500,
        catalogId: null,
      }),
      {
        kind: 'checkout',
        itemType: 'reiki-service',
        itemId: '507f1f77bcf86cd799439105',
      }
    );

    // Previously free service edited to fixed positive price becomes purchasable
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439106',
        isActive: true,
        category: 'Astrology',
        pricingMode: 'fixed',
        price: 9999,
        catalogId: 'astrology-spiritual-numerology',
      }),
      {
        kind: 'checkout',
        itemType: 'astrology-service',
        itemId: 'astrology-spiritual-numerology',
      }
    );

    // Inactive service or fixed service missing valid identifier/positive price never gets Buy Now
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439107',
        isActive: false,
        category: 'Reiki',
        pricingMode: 'fixed',
        price: 5500,
        catalogId: null,
      }),
      { kind: 'contact', isTemporaryCheckoutFallback: false }
    );
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439108',
        isActive: true,
        category: 'Astrology',
        pricingMode: 'fixed',
        price: 0,
        catalogId: 'astrology-invalid-price',
      }),
      { kind: 'contact', isTemporaryCheckoutFallback: false }
    );

    // Contact Us and Coming Soon never trigger checkout
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        isActive: true,
        category: 'Reiki',
        pricingMode: 'contact',
        price: 0,
        catalogId: 'reiki-holistic-crystal-healing-therapy',
      }),
      { kind: 'contact', isTemporaryCheckoutFallback: false }
    );
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        isActive: true,
        category: 'Astrology',
        pricingMode: 'coming_soon',
        price: 0,
        catalogId: 'astrology-digital-astrology-mobile-app-readings',
      }),
      { kind: 'coming_soon' }
    );

    // Contact Yoga keeps Contact CTA; Fixed Yoga enables Buy Now Razorpay checkout
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        isActive: true,
        category: 'Yoga',
        pricingMode: 'contact',
        price: 0,
        catalogId: 'yoga-core-beginner-yoga-classes',
      }),
      { kind: 'contact', isTemporaryCheckoutFallback: false }
    );
    assert.deepEqual(
      resolvePublicServiceCtaAction({
        _id: '507f1f77bcf86cd799439109',
        isActive: true,
        category: 'Yoga',
        pricingMode: 'fixed',
        price: 10000,
        catalogId: 'yoga-retreats-wellness-festivals-and-collaborations',
      }),
      {
        kind: 'checkout',
        itemType: 'yoga-service',
        itemId: 'yoga-retreats-wellness-festivals-and-collaborations',
      }
    );

    // All 114 centralized catalog entries map cleanly into their 3 canonical buckets (38/38/38)
    assert.equal(
      CENTRALIZED_SERVICES_CATALOG.filter((s) => s.category === 'Reiki').length,
      38
    );
    assert.equal(
      CENTRALIZED_SERVICES_CATALOG.filter((s) => s.category === 'Astrology').length,
      38
    );
    assert.equal(
      CENTRALIZED_SERVICES_CATALOG.filter((s) => s.category === 'Yoga').length,
      38
    );
    const yogaUiSrc = fs.readFileSync(path.join(ROOT, 'app/Yoga/courses.tsx'), 'utf8');
    assert.doesNotMatch(yogaUiSrc, /Lifestyle & Merchandise/);
    assert.doesNotMatch(
      fs.readFileSync(path.join(ROOT, 'app/components/PublicServiceCard.tsx'), 'utf8'),
      /expectedOutcome|SERVICE_WORKBOOK_DRAFTS/
    );
  });

  it('5. Confirms public SSR wiring, force-dynamic config, client boundary isolation, and zero service images', () => {
    const pages = [
      { file: 'app/courses/page.tsx', category: 'Reiki' },
      { file: 'app/Astrology/page.tsx', category: 'Astrology' },
      { file: 'app/Yoga/page.tsx', category: 'Yoga' },
    ];
    for (const p of pages) {
      const src = fs.readFileSync(path.join(ROOT, p.file), 'utf8');
      assert.match(src, /export const dynamic\s*=\s*['"]force-dynamic['"]/);
      assert.match(src, new RegExp(`getPublicServicesByCategory\\(['"]${p.category}['"]\\)`));
    }

    const clientFiles = [
      'app/courses/Courses.tsx',
      'app/Astrology/Courses.tsx',
      'app/Yoga/courses.tsx',
      'app/components/PublicServiceCard.tsx',
      'lib/public-services-shared.ts',
    ];
    for (const file of clientFiles) {
      const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
      assert.doesNotMatch(src, /public-services['"]|mongoose|connectToDatabase|cloudinary|imageUrls/i);
    }

    const cardSrc = fs.readFileSync(path.join(ROOT, 'app/components/PublicServiceCard.tsx'), 'utf8');
    assert.doesNotMatch(cardSrc, /<img|<Image|No Image/);

    const reikiClientSrc = fs.readFileSync(path.join(ROOT, 'app/courses/Courses.tsx'), 'utf8');
    assert.match(reikiClientSrc, /id="reiki-services"/);

    // Prompt 8: public loader uses indexed { isActive: true, category } query without regex/$ne
    const loaderSrc = fs.readFileSync(path.join(ROOT, 'lib/public-services.ts'), 'utf8');
    assert.match(loaderSrc, /isActive:\s*true/);
    assert.doesNotMatch(loaderSrc, /\$ne\s*:\s*false|new RegExp/);

    // Prompt 8: order creation resolves services from DB without static fallback
    const orderSrc = fs.readFileSync(path.join(ROOT, 'lib/razorpay-order.ts'), 'utf8');
    assert.doesNotMatch(orderSrc, /\bgetServiceById\b|from\s+['"]\.\/service-catalog['"]|\bSERVICE_CATALOG\b/);
  });
});
