import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import sharp from 'sharp';
import { NextRequest, NextResponse } from 'next/server';
import type { JWTPayload } from '../lib/auth';
import {
  extractCloudinaryPublicId,
  extractCloudinaryPublicIdsFromUrls,
  type AllowedCloudinaryFolder,
} from '../lib/cloudinary';
import {
  handleAddCourse,
  handleAddProduct,
  handleDeleteCourse,
  handleDeleteProduct,
  handleUpdateCourse,
  handleUpdateProduct,
  type CatalogItemHandlersDependencies,
  type StoredCatalogRecord,
} from '../lib/catalogue-handlers';
import {
  handleCreateRazorpayOrder,
  type OrderCourseRecord,
  type OrderProductRecord,
  type OrderUserRecord,
  type RazorpayOrderDependencies,
} from '../lib/razorpay-order';
import {
  settleVerifiedRazorpayPayment,
  type NewPaymentInput,
  type RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';

const VALID_ITEM_ID = '507f1f77bcf86cd799439021';
const VALID_COURSE_ID = '507f1f77bcf86cd799439022';
const VALID_USER_ID = '507f1f77bcf86cd799439011';
const CLOUD_NAME = 'celestials-cloud';

let samplePngDataUrl = '';
let sampleWebpDataUrl = '';

function makeReq(url: string, method: string, body?: unknown): NextRequest {
  const headers: Record<string, string> = { origin: new URL(url).origin };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

const okAdminAuth = async () => ({
  authorized: true as const,
  user: {
    id: VALID_USER_ID,
    email: 'admin@example.com',
    firstName: 'Admin',
    lastName: 'User',
    isVerified: true,
  },
});

function createItemDepsHarness(
  overrides: Partial<CatalogItemHandlersDependencies> = {}
) {
  const uploadedBatches: { images: string[]; folder: AllowedCloudinaryFolder }[] = [];
  const destroyedBatches: string[][] = [];
  const productUpdates: { id: string; fields: Record<string, unknown> }[] = [];
  const courseUpdates: { id: string; fields: Record<string, unknown> }[] = [];
  const deletedProductIds: string[] = [];
  const deletedCourseIds: string[] = [];

  const existingProduct: StoredCatalogRecord = {
    _id: VALID_ITEM_ID,
    name: 'Crystal Bracelet',
    description: 'Original amethyst healing crystal bracelet',
    deliveryInfo: 'Ships in 3 days',
    onSale: 'Yes',
    price: 1500,
    priceDrop: 1200,
    fields: ['Healing', 'Crystals'],
    imageUrls: [
      `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v100/products/keep_1.png`,
      `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v100/products/old_2.webp`,
    ],
    isArchived: false,
    archivedAt: null,
  };

  const existingCourse: StoredCatalogRecord = {
    _id: VALID_COURSE_ID,
    title: 'Reiki Level 1',
    description: 'Foundational Reiki certification course',
    bulletPoints: ['Attunement', 'Self-healing'],
    originalPrice: 5000,
    discountedPrice: 3500,
    fields: ['Reiki'],
    imageUrls: [
      `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v200/courses/course_keep.png`,
      `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v200/courses/course_old.png`,
    ],
    isArchived: false,
    archivedAt: null,
  };

  const deps: CatalogItemHandlersDependencies = {
    requireAdminAuth: okAdminAuth,
    enforceUploadRateLimit: async () => null,
    connectDb: async () => ({}),
    uploadImages: async (images, folder) => {
      uploadedBatches.push({ images, folder });
      return images.map((_, index) => ({
        secureUrl: `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v999/${folder}/new_${index}.png`,
        publicId: `${folder}/new_${index}`,
        format: 'png',
        width: 10,
        height: 10,
        bytes: 100,
      }));
    },
    destroyImages: async (publicIds) => {
      if (publicIds.length > 0) {
        destroyedBatches.push(publicIds);
      }
    },
    getExpectedCloudName: () => CLOUD_NAME,
    now: () => new Date('2026-12-23T06:00:00.000Z'),
    findProductById: async (id) => (id === VALID_ITEM_ID ? { ...existingProduct } : null),
    updateProductById: async (id, fields) => {
      productUpdates.push({ id, fields });
      if (id !== VALID_ITEM_ID) return null;
      return { ...existingProduct, ...fields };
    },
    deleteProductById: async (id) => {
      deletedProductIds.push(id);
      return id === VALID_ITEM_ID ? { ...existingProduct } : null;
    },
    findCourseById: async (id) => (id === VALID_COURSE_ID ? { ...existingCourse } : null),
    updateCourseById: async (id, fields) => {
      courseUpdates.push({ id, fields });
      if (id !== VALID_COURSE_ID) return null;
      return { ...existingCourse, ...fields };
    },
    deleteCourseById: async (id) => {
      deletedCourseIds.push(id);
      return id === VALID_COURSE_ID ? { ...existingCourse } : null;
    },
    hasPaymentReferences: async () => false,
    ...overrides,
  };

  return {
    deps,
    existingProduct,
    existingCourse,
    uploadedBatches,
    destroyedBatches,
    productUpdates,
    courseUpdates,
    deletedProductIds,
    deletedCourseIds,
  };
}

describe('CH-10 Product & Course Management Backend', () => {
  before(async () => {
    const pngBuf = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 246, g: 207, b: 146 } },
    })
      .png()
      .toBuffer();
    samplePngDataUrl = `data:image/png;base64,${pngBuf.toString('base64')}`;

    const webpBuf = await sharp({
      create: { width: 2, height: 2, channels: 3, background: { r: 100, g: 120, b: 200 } },
    })
      .webp()
      .toBuffer();
    sampleWebpDataUrl = `data:image/webp;base64,${webpBuf.toString('base64')}`;
  });

  describe('Part E & Cloudinary public ID extraction', () => {
    it('extracts validated public IDs and rejects unowned/unsafe URLs', () => {
      assert.equal(
        extractCloudinaryPublicId(
          `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v12345/courses/reiki_1.webp`,
          CLOUD_NAME
        ),
        'courses/reiki_1'
      );
      assert.equal(
        extractCloudinaryPublicId(
          `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/products/crystal.png`,
          CLOUD_NAME
        ),
        'products/crystal'
      );
      assert.equal(
        extractCloudinaryPublicId(
          'https://res.cloudinary.com/other-cloud/image/upload/v1/products/crystal.png',
          CLOUD_NAME
        ),
        null
      );
      assert.equal(
        extractCloudinaryPublicId(
          `http://res.cloudinary.com/${CLOUD_NAME}/image/upload/products/crystal.png`,
          CLOUD_NAME
        ),
        null
      );
      assert.equal(
        extractCloudinaryPublicId(
          `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/otherfolder/crystal.png`,
          CLOUD_NAME
        ),
        null
      );
      assert.equal(
        extractCloudinaryPublicId('https://example.com/products/crystal.png', CLOUD_NAME),
        null
      );

      assert.deepEqual(
        extractCloudinaryPublicIdsFromUrls(
          [
            `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/courses/a.png`,
            `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v2/courses/a.png`,
            'https://evil.example/x.png',
          ],
          CLOUD_NAME
        ),
        ['courses/a']
      );
    });

    it('uploads new course images to the courses folder and product images to products folder', async () => {
      const seenFolders: AllowedCloudinaryFolder[] = [];

      const courseRes = await handleAddCourse(
        makeReq('http://localhost/api/courses/add', 'POST', {
          title: 'Astrology Mastery',
          description: 'Complete Vedic astrology foundations',
          bulletPoints: ['Charts', 'Transits'],
          originalPrice: 4000,
          discountedPrice: 2999,
          fields: ['Astrology'],
          images: [samplePngDataUrl],
        }),
        {
          requireAdminAuth: okAdminAuth,
          enforceUploadRateLimit: async () => null,
          connectDb: async () => ({}),
          uploadImages: async (images, folder) => {
            seenFolders.push(folder);
            return images.map(() => ({
              secureUrl: `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/${folder}/c1.png`,
              publicId: `${folder}/c1`,
              format: 'png',
              width: 2,
              height: 2,
              bytes: 100,
            }));
          },
          saveCourse: async (rec) => ({ _id: VALID_COURSE_ID, ...rec }),
        }
      );

      assert.equal(courseRes.status, 201);

      const prodRes = await handleAddProduct(
        makeReq('http://localhost/api/products/add', 'POST', {
          name: 'Rose Quartz',
          description: 'Natural polished rose quartz',
          deliveryInfo: '3-5 days',
          onSale: 'No',
          price: 900,
          fields: ['Crystals'],
          images: [samplePngDataUrl],
        }),
        {
          requireAdminAuth: okAdminAuth,
          enforceUploadRateLimit: async () => null,
          connectDb: async () => ({}),
          uploadImages: async (images, folder) => {
            seenFolders.push(folder);
            return images.map(() => ({
              secureUrl: `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/${folder}/p1.png`,
              publicId: `${folder}/p1`,
              format: 'png',
              width: 2,
              height: 2,
              bytes: 100,
            }));
          },
          saveProduct: async (rec) => ({ _id: VALID_ITEM_ID, ...rec }),
        }
      );

      assert.equal(prodRes.status, 201);
      assert.deepEqual(seenFolders, ['courses', 'products']);
    });
  });

  describe('Part A — Update APIs (products & courses)', () => {
    it('enforces admin auth and rate limiting before accessing DB or Cloudinary', async () => {
      let dbCalled = false;
      const unauthRes = await handleUpdateProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'PATCH', {}),
        VALID_ITEM_ID,
        {
          requireAdminAuth: async () => ({
            authorized: false,
            response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
          }),
          connectDb: async () => {
            dbCalled = true;
            return {};
          },
        }
      );
      assert.equal(unauthRes.status, 401);
      assert.equal(dbCalled, false);

      const rateRes = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {}),
        VALID_COURSE_ID,
        {
          requireAdminAuth: okAdminAuth,
          enforceUploadRateLimit: async () =>
            NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 }),
          connectDb: async () => {
            dbCalled = true;
            return {};
          },
        }
      );
      assert.equal(rateRes.status, 429);
      assert.equal(dbCalled, false);
    });

    it('rejects arbitrary external URLs, unowned Cloudinary URLs, and invalid prices', async () => {
      const harness = createItemDepsHarness();

      const externalRes = await handleUpdateProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'PATCH', {
          name: 'Crystal Bracelet Updated',
          description: 'Updated healing crystal bracelet',
          deliveryInfo: 'Ships fast',
          onSale: 'No',
          price: 1500,
          fields: ['Healing'],
          images: ['https://attacker.example/exploit.png'],
        }),
        VALID_ITEM_ID,
        harness.deps
      );
      assert.equal(externalRes.status, 400);
      assert.equal(harness.uploadedBatches.length, 0);
      assert.equal(harness.productUpdates.length, 0);

      const unownedCloudRes = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {
          title: 'Reiki Level 1',
          description: 'Foundational Reiki certification course',
          bulletPoints: ['Attunement'],
          originalPrice: 5000,
          discountedPrice: 3500,
          fields: ['Reiki'],
          images: [`https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/courses/someone_elses.png`],
        }),
        VALID_COURSE_ID,
        harness.deps
      );
      assert.equal(unownedCloudRes.status, 400);
      assert.equal(harness.courseUpdates.length, 0);

      const badPriceRes = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {
          title: 'Reiki Level 1',
          description: 'Foundational Reiki certification course',
          bulletPoints: ['Attunement'],
          originalPrice: 2000,
          discountedPrice: 3000,
          fields: ['Reiki'],
        }),
        VALID_COURSE_ID,
        harness.deps
      );
      assert.equal(badPriceRes.status, 400);
    });

    it('retains owned Cloudinary URLs, uploads new images to the right folder, and destroys removed assets after DB commit', async () => {
      const harness = createItemDepsHarness();

      const res = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {
          title: 'Reiki Level 1 Revised',
          description: 'Updated foundational Reiki curriculum',
          bulletPoints: ['Attunement', 'Symbols'],
          originalPrice: 6000,
          discountedPrice: 4500,
          fields: ['Reiki'],
          images: [
            sampleWebpDataUrl,
            `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v200/courses/course_keep.png`,
          ],
        }),
        VALID_COURSE_ID,
        harness.deps
      );

      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.success, true);
      assert.equal(harness.uploadedBatches.length, 1);
      assert.equal(harness.uploadedBatches[0].folder, 'courses');
      assert.equal(harness.uploadedBatches[0].images.length, 1);

      assert.equal(harness.courseUpdates.length, 1);
      assert.deepEqual(harness.courseUpdates[0].fields.imageUrls, [
        `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v999/courses/new_0.png`,
        `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v200/courses/course_keep.png`,
      ]);

      // Destroyed ONLY the replaced asset after DB commit, NOT course_keep or new_0
      assert.deepEqual(harness.destroyedBatches, [['courses/course_old']]);
    });

    it('rolls back newly uploaded Cloudinary assets if DB update fails', async () => {
      const harness = createItemDepsHarness({
        updateProductById: async () => {
          throw new Error('Simulated DB write error');
        },
      });

      const res = await handleUpdateProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'PATCH', {
          name: 'Crystal Bracelet Updated',
          description: 'Updated healing crystal bracelet',
          deliveryInfo: 'Ships fast',
          onSale: 'No',
          price: 1500,
          fields: ['Healing'],
          images: [samplePngDataUrl],
        }),
        VALID_ITEM_ID,
        harness.deps
      );

      assert.equal(res.status, 500);
      // Newly uploaded asset rolled back; old product assets untouched
      assert.deepEqual(harness.destroyedBatches, [['products/new_0']]);
    });
  });

  describe('Part B — Archive & Restore APIs', () => {
    it('archives and restores idempotently without destroying Cloudinary assets', async () => {
      const harness = createItemDepsHarness();

      const archiveRes = await handleUpdateProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'PATCH', {
          action: 'archive',
        }),
        VALID_ITEM_ID,
        harness.deps
      );
      assert.equal(archiveRes.status, 200);
      const archiveBody = await archiveRes.json();
      assert.equal(archiveBody.product.isArchived, true);
      assert.ok(archiveBody.product.archivedAt);
      assert.equal(harness.destroyedBatches.length, 0);
      assert.equal(harness.uploadedBatches.length, 0);

      // Idempotent archive preserves existing archivedAt
      const originalArchivedAt = new Date('2026-12-01T00:00:00.000Z');
      const alreadyArchivedHarness = createItemDepsHarness({
        findCourseById: async () => ({
          ...harness.existingCourse,
          isArchived: true,
          archivedAt: originalArchivedAt,
        }),
      });
      const repeatArchiveRes = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {
          action: 'archive',
        }),
        VALID_COURSE_ID,
        alreadyArchivedHarness.deps
      );
      assert.equal(repeatArchiveRes.status, 200);
      assert.equal(
        new Date(alreadyArchivedHarness.courseUpdates[0].fields.archivedAt as Date).toISOString(),
        originalArchivedAt.toISOString()
      );

      // Restore sets isArchived: false and archivedAt: null
      const restoreRes = await handleUpdateCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'PATCH', {
          action: 'restore',
        }),
        VALID_COURSE_ID,
        alreadyArchivedHarness.deps
      );
      assert.equal(restoreRes.status, 200);
      assert.deepEqual(alreadyArchivedHarness.courseUpdates[1].fields, {
        isArchived: false,
        archivedAt: null,
      });
      assert.equal(alreadyArchivedHarness.destroyedBatches.length, 0);

      // Rejects invalid action or combined payload
      const mixedRes = await handleUpdateProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'PATCH', {
          action: 'archive',
          name: 'Tampered',
        }),
        VALID_ITEM_ID,
        harness.deps
      );
      assert.equal(mixedRes.status, 400);
    });
  });

  describe('Part D — Guarded Permanent Deletion', () => {
    it('blocks deletion with 409 Conflict when referenced by Payment or PaymentOrder', async () => {
      const harness = createItemDepsHarness({
        hasPaymentReferences: async () => true,
      });

      const prodDel = await handleDeleteProduct(
        makeReq(`http://localhost/api/products/${VALID_ITEM_ID}`, 'DELETE'),
        VALID_ITEM_ID,
        harness.deps
      );
      assert.equal(prodDel.status, 409);
      const prodBody = await prodDel.json();
      assert.equal(prodBody.code, 'ITEM_REFERENCED_BY_PAYMENTS');
      assert.equal(harness.deletedProductIds.length, 0);
      assert.equal(harness.destroyedBatches.length, 0);

      const courseDel = await handleDeleteCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'DELETE'),
        VALID_COURSE_ID,
        harness.deps
      );
      assert.equal(courseDel.status, 409);
      assert.equal(harness.deletedCourseIds.length, 0);
      assert.equal(harness.destroyedBatches.length, 0);
    });

    it('permanently deletes unreferenced items and cleans up Cloudinary assets after DB delete', async () => {
      const harness = createItemDepsHarness({
        hasPaymentReferences: async () => false,
      });

      const res = await handleDeleteCourse(
        makeReq(`http://localhost/api/courses/${VALID_COURSE_ID}`, 'DELETE'),
        VALID_COURSE_ID,
        harness.deps
      );
      assert.equal(res.status, 200);
      assert.deepEqual(harness.deletedCourseIds, [VALID_COURSE_ID]);
      assert.deepEqual(harness.destroyedBatches, [
        ['courses/course_keep', 'courses/course_old'],
      ]);
    });
  });

  describe('Part C & Verification Preservation — Checkout vs Settlement', () => {
    function makeOrderDeps(
      product: OrderProductRecord | null,
      course: OrderCourseRecord | null
    ): RazorpayOrderDependencies {
      const user: OrderUserRecord = {
        _id: VALID_USER_ID,
        email: 'customer@example.com',
        firstName: 'Customer',
        lastName: 'One',
      };
      const authPayload: JWTPayload = {
        userId: VALID_USER_ID,
        email: 'customer@example.com',
        firstName: 'Customer',
        lastName: 'One',
        isVerified: true,
        sessionId: 'a'.repeat(64),
        tokenType: 'access',
      };
      return {
        getUserFromRequest: async () => authPayload,
        connectDb: async () => ({}),
        enforceOrderRateLimit: async () => null,
        findUserById: async () => user,
        findProductById: async () => product,
        findCourseById: async () => course,
        getRazorpayCredentials: () => ({
          keyId: 'rzp_test_key',
          keySecret: 'rzp_test_secret',
        }),
        createGatewayOrder: async (opts) => ({
          id: 'order_created_123',
          amount: opts.amount,
          currency: opts.currency,
        }),
        savePaymentOrder: async (input) => ({
          ...input,
          createdAt: new Date(),
        }),
      };
    }

    it('rejects archived products and courses at order creation', async () => {
      let gatewayCalled = false;
      const deps: RazorpayOrderDependencies = {
        ...makeOrderDeps(
          { _id: VALID_ITEM_ID, name: 'Old Crystal', onSale: 'No', price: 500, isArchived: true },
          {
            _id: VALID_COURSE_ID,
            title: 'Old Course',
            originalPrice: 3000,
            discountedPrice: 2000,
            isArchived: true,
          }
        ),
        createGatewayOrder: async () => {
          gatewayCalled = true;
          return { id: 'should_not_exist', amount: 0, currency: 'INR' };
        },
      };

      const prodOrderRes = await handleCreateRazorpayOrder(
        makeReq('http://localhost/api/razorpay/order', 'POST', {
          itemType: 'product',
          itemId: VALID_ITEM_ID,
        }),
        deps
      );
      assert.equal(prodOrderRes.status, 400);
      assert.equal(gatewayCalled, false);

      const courseOrderRes = await handleCreateRazorpayOrder(
        makeReq('http://localhost/api/razorpay/order', 'POST', {
          itemType: 'course',
          itemId: VALID_COURSE_ID,
        }),
        deps
      );
      assert.equal(courseOrderRes.status, 400);
      assert.equal(gatewayCalled, false);
    });

    it('allows legacy products without isArchived field during order creation', async () => {
      const deps = makeOrderDeps(
        { _id: VALID_ITEM_ID, name: 'Legacy Crystal', onSale: 'No', price: 500 },
        null
      );
      const res = await handleCreateRazorpayOrder(
        makeReq('http://localhost/api/razorpay/order', 'POST', {
          itemType: 'product',
          itemId: VALID_ITEM_ID,
        }),
        deps
      );
      assert.equal(res.status, 200);
    });

    it('still settles verified payments when the referenced course was later archived', async () => {
      const secret = 'rzp_test_secret';
      const orderId = 'order_hist_001';
      const paymentId = 'pay_hist_001';
      const savedPayments: NewPaymentInput[] = [];

      const verifyDeps: Partial<RazorpayVerifyDependencies> = {
        getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: secret }),
        connectDb: async () => ({}),
        findUserById: async () => ({
          _id: VALID_USER_ID,
          email: 'customer@example.com',
          firstName: 'Customer',
          lastName: 'One',
        }),
        findProductById: async () => null,
        findCourseById: async () => ({
          _id: VALID_COURSE_ID,
          title: 'Archived Course',
          originalPrice: 3000,
          discountedPrice: 2000,
        }),
        fetchRazorpayOrder: async () => ({
          id: orderId,
          amount: 200000,
          currency: 'INR',
          notes: {
            userId: VALID_USER_ID,
            itemType: 'course',
            itemId: VALID_COURSE_ID,
          },
        }),
        fetchRazorpayPayment: async () => ({
          id: paymentId,
          order_id: orderId,
          amount: 200000,
          currency: 'INR',
          status: 'captured',
          captured: true,
        }),
        findPaymentOrderByOrderId: async () => null,
        findPaymentByPaymentId: async () => null,
        findPaymentByOrderId: async () => null,
        saveVerifiedPayment: async (doc) => {
          savedPayments.push(doc);
          return { _id: 'pay_db_1', ...doc };
        },
        markPaymentOrderPaid: async () => null,
      };

      const sig = crypto
        .createHmac('sha256', secret)
        .update(`${orderId}|${paymentId}`)
        .digest('hex');
      assert.ok(sig);

      const settlement = await settleVerifiedRazorpayPayment(
        {
          orderId,
          paymentId,
          authenticatedUser: {
            id: VALID_USER_ID,
            email: 'customer@example.com',
            name: 'Customer One',
          },
        },
        verifyDeps
      );

      assert.equal(settlement.ok, true);
      if (settlement.ok) {
        assert.equal(settlement.status, 200);
        assert.equal(savedPayments.length, 1);
        assert.equal(savedPayments[0].itemId, VALID_COURSE_ID);
      }
    });
  });
});
