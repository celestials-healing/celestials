import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  handleCreateAdminService,
  handleDeleteAdminService,
  handleUpdateAdminService,
  mapServiceDocToItem,
  validateServiceCoreFields,
  validateServiceUpdateFields,
  type AdminServicesDependencies,
} from '../lib/services';
import { SERVICE_PRICING_MODES } from '../models/Service';
import type { IServiceLean } from '../models/Service';

const ADMIN_ID = '507f1f77bcf86cd799439011';
const SERVICE_ID = '507f1f77bcf86cd799439044';

function makeReq(url: string, method = 'GET', body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  } as ConstructorParameters<typeof NextRequest>[1]);
}

function makeBaseDeps(
  overrides: Partial<AdminServicesDependencies> = {}
): Partial<AdminServicesDependencies> {
  return {
    checkCsrf: () => null,
    requireAdminAuth: async () => ({
      authorized: true,
      user: {
        id: ADMIN_ID,
        email: 'admin@celestials.test',
        firstName: 'Admin',
        lastName: 'User',
        isVerified: true,
      },
    }),
    enforceMutationRateLimit: async () => null,
    connectDb: async () => undefined,
    uploadImages: async () => [],
    destroyImages: async () => undefined,
    findDuplicateService: async () => null,
    ...overrides,
  };
}

describe('Services Management Prompt 2 — Schema, Validation, Pricing Modes & Highlights (DB-free)', () => {
  it('1. Supports Fixed Price, Contact Us, and Coming Soon pricing modes across Reiki, Astrology, and Yoga', async () => {
    assert.deepEqual([...SERVICE_PRICING_MODES], ['fixed', 'contact', 'coming_soon']);

    // Fixed Price (Reiki)
    let createdPayload: Record<string, unknown> | null = null;
    const fixedRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Reiki Level 1 & Foundation (Levels 1 & 2)',
        category: 'reiki',
        subcategory: 'training & certification',
        description: 'Foundation certification',
        pricingMode: 'fixed',
        price: 44000,
        duration: 'Per Certification',
        level: 'Certification',
        features: ['Self-healing techniques', 'Reiki symbols'],
        sortOrder: 1,
      }),
      makeBaseDeps({
        createService: async (data) => {
          createdPayload = data as unknown as Record<string, unknown>;
          return { _id: SERVICE_ID, ...data };
        },
      })
    );
    assert.equal(fixedRes.status, 201);
    const fixedJson = await fixedRes.json();
    assert.equal(fixedJson.service.category, 'Reiki');
    assert.equal(fixedJson.service.subcategory, 'Training & Certification');
    assert.equal(fixedJson.service.pricingMode, 'fixed');
    assert.equal(fixedJson.service.price, 44000);
    assert.equal(fixedJson.service.displayPrice, '₹44,000');
    assert.equal(fixedJson.service.duration, 'Per Certification');
    assert.equal(fixedJson.service.level, 'Certification');
    assert.deepEqual(fixedJson.service.features, ['Self-healing techniques', 'Reiki symbols']);
    assert.equal(createdPayload?.['sortOrder'], 1);

    // Contact Us (Yoga) -> normalizes price to 0, rejects positive price
    const contactRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Beginner Yoga Classes',
        category: 'Yoga',
        subcategory: 'Core Yoga Classes',
        description: 'Basic postures and alignment',
        pricingMode: 'contact',
        duration: 'Per Class',
        level: 'Beginner',
        features: ['Basic postures', 'Breathing techniques'],
      }),
      makeBaseDeps({
        createService: async (data) => ({ _id: SERVICE_ID, ...data }),
      })
    );
    assert.equal(contactRes.status, 201);
    const contactJson = await contactRes.json();
    assert.equal(contactJson.service.pricingMode, 'contact');
    assert.equal(contactJson.service.price, 0);
    assert.equal(contactJson.service.displayPrice, 'Contact Us');

    const contactWithPriceRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Invalid Contact Price',
        category: 'Yoga',
        subcategory: 'Core Yoga Classes',
        description: 'Should reject positive price',
        pricingMode: 'contact',
        price: 500,
      }),
      makeBaseDeps({ createService: async (data) => ({ _id: SERVICE_ID, ...data }) })
    );
    assert.equal(contactWithPriceRes.status, 400);

    // Coming Soon (Astrology) -> normalizes price to 0, rejects invalid pricingMode
    const soonRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Astrology Mobile App Readings',
        category: 'Astrology',
        subcategory: 'Digital Services',
        description: 'Instant reports via mobile app',
        pricingMode: 'coming_soon',
        price: 0,
        duration: 'Instant',
        level: 'Coming soon',
        features: ['Instant reports'],
      }),
      makeBaseDeps({
        createService: async (data) => ({ _id: SERVICE_ID, ...data }),
      })
    );
    assert.equal(soonRes.status, 201);
    const soonJson = await soonRes.json();
    assert.equal(soonJson.service.pricingMode, 'coming_soon');
    assert.equal(soonJson.service.price, 0);
    assert.equal(soonJson.service.displayPrice, 'Coming Soon');

    const badMode = validateServiceCoreFields({
      title: 'Bad Mode Service',
      category: 'Astrology',
      subcategory: 'Core Consultations',
      description: 'Testing invalid pricingMode',
      pricingMode: 'free_forever',
      price: 0,
    });
    assert.equal(badMode.ok, false);

    const fixedZero = validateServiceCoreFields({
      title: 'Fixed Zero Service',
      category: 'Reiki',
      subcategory: 'Healing Services',
      description: 'Fixed mode cannot be zero price',
      pricingMode: 'fixed',
      price: 0,
    });
    assert.equal(fixedZero.ok, false);
  });

  it('2. Rejects invalid category/subcategory combinations and misspelled categories', () => {
    const crossMismatch1 = validateServiceCoreFields({
      title: 'Cross Category Mistake',
      category: 'Reiki',
      subcategory: 'Core Consultations',
      description: 'Should be rejected',
      pricingMode: 'fixed',
      price: 1000,
    });
    assert.equal(crossMismatch1.ok, false);

    const crossMismatch2 = validateServiceCoreFields({
      title: 'Cross Category Mistake 2',
      category: 'Yoga',
      subcategory: 'Healing Services',
      description: 'Should be rejected',
      pricingMode: 'contact',
    });
    assert.equal(crossMismatch2.ok, false);

    const misspelledCat = validateServiceCoreFields({
      title: 'Misspelled Category',
      category: 'Reki',
      subcategory: 'Healing Services',
      description: 'Should be rejected',
      pricingMode: 'fixed',
      price: 1000,
    });
    assert.equal(misspelledCat.ok, false);
  });

  it('3. Validates dynamic highlights, preserves highlight order, and prevents empty or oversized entries', () => {
    const emptyHighlight = validateServiceCoreFields({
      title: 'Empty Highlight Test',
      category: 'Astrology',
      subcategory: 'Core Consultations',
      description: 'Testing empty highlight rejection',
      pricingMode: 'fixed',
      price: 21000,
      features: ['Valid point', '   '],
    });
    assert.equal(emptyHighlight.ok, false);

    const tooLongHighlight = validateServiceCoreFields({
      title: 'Long Highlight Test',
      category: 'Astrology',
      subcategory: 'Core Consultations',
      description: 'Testing long highlight rejection',
      pricingMode: 'fixed',
      price: 21000,
      features: ['x'.repeat(201)],
    });
    assert.equal(tooLongHighlight.ok, false);

    const validOrdered = validateServiceCoreFields({
      title: 'Ordered Highlights Service',
      category: 'Yoga',
      subcategory: 'Holistic & Mindfulness',
      description: 'Testing ordered highlights',
      pricingMode: 'contact',
      features: ['Third item first', 'Second item middle', 'First item last'],
    });
    assert.equal(validOrdered.ok, true);
    if (validOrdered.ok) {
      assert.deepEqual(validOrdered.data.features, [
        'Third item first',
        'Second item middle',
        'First item last',
      ]);
    }
  });

  it('4. Preserves fields on partial PATCH, supports legacy docs, and blocks catalogId mutations', async () => {
    // Legacy record without pricingMode/duration/level/features/sortOrder and with legacy category
    const legacyDoc: IServiceLean = {
      _id: SERVICE_ID,
      title: 'Legacy Consultation',
      category: 'Custom Legacy Healing',
      subcategory: 'Ancient Legacy Modal',
      description: 'Original description',
      price: 15000,
      imageUrls: ['https://res.cloudinary.com/test/image/upload/v1/services/old.png'],
      isActive: true,
    };

    const mappedLegacy = mapServiceDocToItem(legacyDoc);
    assert.equal(mappedLegacy.pricingMode, 'fixed');
    assert.equal(mappedLegacy.displayPrice, '₹15,000');
    assert.equal(mappedLegacy.duration, '');
    assert.equal(mappedLegacy.level, '');
    assert.deepEqual(mappedLegacy.features, []);
    assert.equal(mappedLegacy.catalogId, null);
    assert.equal(mappedLegacy.sortOrder, 0);

    // Partial PATCH updating only description preserves fixed price, highlights, legacy category, and imageUrls
    let capturedUpdate: Record<string, unknown> | null = null;
    const paidWithHighlights: IServiceLean = {
      _id: SERVICE_ID,
      title: 'Vedic Astrology Consultations',
      category: 'Astrology',
      subcategory: 'Core Consultations',
      description: 'Initial desc',
      pricingMode: 'fixed',
      price: 21000,
      duration: '1 Hr Consultation',
      level: '1-hour consultation',
      features: ['10 Questions covered', 'Transit predictions'],
      catalogId: 'astrology-core-vedic-astrology-consultations',
      sortOrder: 3,
      imageUrls: ['https://res.cloudinary.com/test/image/upload/v1/services/old.png'],
      isActive: true,
    };

    const partialRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'PATCH', {
        description: 'Updated natal chart reading description',
      }),
      SERVICE_ID,
      makeBaseDeps({
        findById: async () => paidWithHighlights,
        updateById: async (_id, fields) => {
          capturedUpdate = fields;
          return { ...paidWithHighlights, ...fields };
        },
      })
    );
    assert.equal(partialRes.status, 200);
    assert.equal(capturedUpdate?.['price'], 21000);
    assert.equal(capturedUpdate?.['pricingMode'], 'fixed');
    assert.equal(capturedUpdate?.['duration'], '1 Hr Consultation');
    assert.equal(capturedUpdate?.['level'], '1-hour consultation');
    assert.deepEqual(capturedUpdate?.['features'], [
      '10 Questions covered',
      'Transit predictions',
    ]);
    assert.deepEqual(capturedUpdate?.['imageUrls'], [
      'https://res.cloudinary.com/test/image/upload/v1/services/old.png',
    ]);
    assert.equal('catalogId' in (capturedUpdate ?? {}), false);

    // Editing unrelated field on legacy record still succeeds without requiring category change
    const legacyPatchRes = validateServiceUpdateFields(
      { description: 'Updated legacy description' },
      legacyDoc
    );
    assert.equal(legacyPatchRes.ok, true);
    if (legacyPatchRes.ok) {
      assert.equal(legacyPatchRes.data.category, 'Custom Legacy Healing');
      assert.equal(legacyPatchRes.data.price, 15000);
      assert.equal(legacyPatchRes.data.pricingMode, 'fixed');
    }

    // Attempt to switch legacy category without valid pair still fails cleanly
    const legacyBadCatSwitch = validateServiceUpdateFields(
      { category: 'Reiki' },
      legacyDoc
    );
    assert.equal(legacyBadCatSwitch.ok, false);

    // Attempt to supply or overwrite catalogId is rejected with 400
    const catalogCreateRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Spoofed Catalog Id',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Attempt to set catalogId manually',
        pricingMode: 'fixed',
        price: 4000,
        catalogId: 'reiki-custom-spoof',
      }),
      makeBaseDeps({ createService: async (data) => ({ _id: SERVICE_ID, ...data }) })
    );
    assert.equal(catalogCreateRes.status, 400);

    const catalogPatchRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'PATCH', {
        catalogId: 'tampered-id',
      }),
      SERVICE_ID,
      makeBaseDeps({ findById: async () => paidWithHighlights })
    );
    assert.equal(catalogPatchRes.status, 400);
  });

  it('5. Preserves duplicate check, archive/restore toggle, and payment-reference delete protection (including catalogId)', async () => {
    const existingService: IServiceLean = {
      _id: SERVICE_ID,
      title: 'Distance Reiki Healing',
      category: 'Reiki',
      subcategory: 'Healing Services',
      description: 'Via Zoom or phone',
      pricingMode: 'fixed',
      price: 4000,
      catalogId: 'reiki-healing-distance-reiki-healing',
      isActive: true,
    };

    const dupRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Distance Reiki Healing',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Duplicate entry',
        pricingMode: 'fixed',
        price: 4000,
      }),
      makeBaseDeps({
        findDuplicateService: async () => ({ _id: SERVICE_ID }),
        createService: async () => {
          throw new Error('Should not create duplicate');
        },
      })
    );
    assert.equal(dupRes.status, 409);

    const archiveRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'PATCH', { isActive: false }),
      SERVICE_ID,
      makeBaseDeps({
        updateById: async (_id, fields) => ({
          ...existingService,
          isActive: Boolean(fields.isActive),
        }),
      })
    );
    assert.equal(archiveRes.status, 200);
    assert.equal((await archiveRes.json()).service.isActive, false);

    let checkedCatalogId: string | null | undefined;
    const blockedDeleteRes = await handleDeleteAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'DELETE'),
      SERVICE_ID,
      makeBaseDeps({
        findById: async () => existingService,
        hasPaymentReferences: async (_id, catalogId) => {
          checkedCatalogId = catalogId;
          return true;
        },
      })
    );
    assert.equal(checkedCatalogId, 'reiki-healing-distance-reiki-healing');
    assert.equal(blockedDeleteRes.status, 409);
    assert.equal((await blockedDeleteRes.json()).code, 'ITEM_REFERENCED_BY_PAYMENTS');
  });

  it('6. Confirms Admin ServiceForm and ServiceCard contain no image upload or image preview UI', () => {
    const root = process.cwd();
    const formSrc = fs.readFileSync(
      path.join(root, 'app/admin/Services/ServiceForm.tsx'),
      'utf8'
    );
    const cardSrc = fs.readFileSync(
      path.join(root, 'app/admin/Services/ServiceCard.tsx'),
      'utf8'
    );

    assert.doesNotMatch(formSrc, /type="file"|Service Images|service-images|readFilesAsDataUrls/i);
    assert.doesNotMatch(cardSrc, /<img|No Image|imageUrls/i);
    assert.match(formSrc, /Service Highlights/);
    assert.match(formSrc, /Move highlight up/);
    assert.match(formSrc, /Move highlight down/);
    assert.match(formSrc, /id="service-price"[\s\S]*?onWheel=\{\(e\) => e\.currentTarget\.blur\(\)\}/);
    assert.match(formSrc, /id="service-sort-order"[\s\S]*?onWheel=\{\(e\) => e\.currentTarget\.blur\(\)\}/);
    assert.match(cardSrc, /Archive/);
    assert.match(cardSrc, /ArchiveRestore/);
    assert.doesNotMatch(cardSrc, /\bPower\b/);
    assert.match(cardSrc, /'Archived'/);
    assert.doesNotMatch(cardSrc, /getServicePricingModeLabel|pricingLabel/);
    assert.match(cardSrc, /service\.displayPrice[\s\S]*?durationText/);
    assert.doesNotMatch(cardSrc, /previewFeatures|extraFeatureCount|\+.*more/);
    const pageSrc = fs.readFileSync(
      path.join(root, 'app/admin/Services/page.tsx'),
      'utf8'
    );
    assert.match(pageSrc, /Archived Only/);
    assert.match(pageSrc, /handlePageChange/);
    assert.match(pageSrc, /window\.scrollTo\(\{\s*top:\s*0/);
  });

  it('7. Preserves exact integer rupee price (e.g. 10000) without floating-point or rounding drift', async () => {
    const existingService: IServiceLean = {
      _id: SERVICE_ID,
      title: 'Wellness Festivals & Collaborations',
      category: 'Yoga',
      subcategory: 'Retreats & Certifications',
      description: 'Integrated event',
      pricingMode: 'contact',
      price: 0,
      duration: 'Event',
      level: 'Event',
      features: ['Festival atmosphere'],
      sortOrder: 7,
      imageUrls: [],
      isActive: true,
    };

    const res = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'PATCH', {
        pricingMode: 'fixed',
        price: 10000,
      }),
      SERVICE_ID,
      makeBaseDeps({
        findById: async () => existingService,
        updateById: async (_id, fields) => ({
          ...existingService,
          ...fields,
          price: Number(fields.price),
        }),
      })
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.service.price, 10000);
    assert.equal(json.service.displayPrice, '₹10,000');
  });
});
