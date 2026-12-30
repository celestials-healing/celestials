import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_SERVICES_NO_STORE_HEADER,
  buildAdminServicesMongoFilter,
  handleCreateAdminService,
  handleDeleteAdminService,
  handleGetAdminServices,
  handleUpdateAdminService,
  type AdminServicesDependencies,
} from '../lib/services';
import {
  ADMIN_PAYMENTS_NO_STORE_HEADER,
  buildAdminPaymentsMongoFilter,
  handleGetAdminPayments,
  parseAdminPaymentsParams,
  type AdminPaymentRecord,
  type AdminPaymentsDependencies,
} from '../lib/admin-payments';
import { GET as contactGET } from '../app/api/Contact/route';

const ROOT = process.cwd();
const ADMIN_ID = '507f1f77bcf86cd799439011';
const SERVICE_ID = '507f1f77bcf86cd799439033';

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

const okAdminAuth: AdminServicesDependencies['requireAdminAuth'] = async () => ({
  authorized: true,
  user: {
    id: ADMIN_ID,
    email: 'admin@example.com',
    firstName: 'Admin',
    lastName: 'User',
    isVerified: true,
  },
});

describe('Prompt 3 — Services, Admin Payments, Checkout & Functional Regression Checks', () => {
  it('1. Services active/inactive filtering, duplicate rejection (409), no-store headers, and redacted logs', async () => {
    // Active filter includes legacy docs missing isActive field; Inactive targets false
    assert.deepEqual(
      buildAdminServicesMongoFilter({ category: '', subcategory: '', search: '', status: 'active' }),
      { isActive: { $ne: false } }
    );
    assert.deepEqual(
      buildAdminServicesMongoFilter({ category: '', subcategory: '', search: '', status: 'inactive' }),
      { isActive: false }
    );

    // Admin Services UI exposes All / Active / Inactive filter selector
    const servicesUiSource = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', 'Services', 'page.tsx'),
      'utf8'
    );
    assert.match(servicesUiSource, /id="services-status-filter"/);
    assert.match(servicesUiSource, /value="active"/);
    assert.match(servicesUiSource, /value="inactive"/);

    let uploadCalledOnDup = false;
    const duplicateCreateRes = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Reiki Healing Session',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Calming 60 minute session',
        price: 1500,
        images: [],
      }),
      {
        checkCsrf: () => null,
        requireAdminAuth: okAdminAuth,
        enforceMutationRateLimit: async () => null,
        connectDb: async () => undefined,
        findDuplicateService: async () => ({ _id: '507f1f77bcf86cd799439099' }),
        uploadImages: async () => {
          uploadCalledOnDup = true;
          return [];
        },
        createService: async () => {
          throw new Error('should not create duplicate');
        },
      }
    );
    assert.equal(duplicateCreateRes.status, 409);
    assert.equal(uploadCalledOnDup, false);
    assert.equal(duplicateCreateRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
    const dupCreateJson = await duplicateCreateRes.json();
    assert.equal(dupCreateJson.code, 'DUPLICATE_SERVICE');

    // Update rejects collision with a different service ID before uploading images
    let seenExcludeId: string | undefined;
    const duplicateUpdateRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'PATCH', {
        title: 'Reiki Healing Session',
        category: 'Reiki',
        subcategory: 'Energy Work',
        description: 'Updated description',
        price: 1800,
        isActive: true,
        images: [],
      }),
      SERVICE_ID,
      {
        checkCsrf: () => null,
        requireAdminAuth: okAdminAuth,
        enforceMutationRateLimit: async () => null,
        connectDb: async () => undefined,
        findById: async () => ({
          _id: SERVICE_ID,
          title: 'Old Title',
          category: 'Reiki',
          subcategory: 'Energy Work',
          description: 'Old description',
          price: 1200,
          imageUrls: [],
          isActive: true,
        }),
        findDuplicateService: async ({ excludeId }) => {
          seenExcludeId = excludeId;
          return { _id: '507f1f77bcf86cd799439099' };
        },
      }
    );
    assert.equal(seenExcludeId, SERVICE_ID);
    assert.equal(duplicateUpdateRes.status, 409);
    assert.equal(duplicateUpdateRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    // Delete sets no-store header cleanly
    const deleteRes = await handleDeleteAdminService(
      makeReq(`http://localhost:3000/api/services/${SERVICE_ID}`, 'DELETE'),
      SERVICE_ID,
      {
        checkCsrf: () => null,
        requireAdminAuth: okAdminAuth,
        enforceMutationRateLimit: async () => null,
        connectDb: async () => undefined,
        findById: async () => ({
          _id: SERVICE_ID,
          title: 'Service',
          category: 'Reiki',
          subcategory: 'Energy Work',
          description: 'Desc',
          price: 1000,
          imageUrls: [],
          isActive: true,
        }),
        hasPaymentReferences: async () => false,
        deleteById: async () => ({
          _id: SERVICE_ID,
          title: 'Service',
          category: 'Reiki',
          subcategory: 'Energy Work',
          description: 'Desc',
          price: 1000,
          imageUrls: [],
          isActive: true,
        }),
      }
    );
    assert.equal(deleteRes.status, 200);
    assert.equal(deleteRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    // Catch log in handleGetAdminServices redacts secrets
    const logged: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };
    try {
      const errRes = await handleGetAdminServices(makeReq('http://localhost:3000/api/services'), {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => {
          throw new Error('mongodb+srv://user:TopSecretDb@host/db');
        },
      });
      assert.equal(errRes.status, 500);
      assert.equal(logged.join('\n').includes('TopSecretDb'), false);
    } finally {
      console.error = origError;
    }
  });

  it('2. Admin Payments supports server-side pagination >50, search, status filter, no-store, and safe UI controls', async () => {
    const allFixturePayments: AdminPaymentRecord[] = Array.from({ length: 65 }, (_, i) => ({
      _id: `pay_doc_${i + 1}`,
      orderId: `order_${i + 1}`,
      paymentId: `pay_${i + 1}`,
      amount: 1000 + i * 10,
      userEmail: i % 5 === 0 ? `vip${i}@example.com` : `user${i}@example.com`,
      userName: i % 5 === 0 ? `VIP User ${i}` : `Customer ${i}`,
      itemType: 'course',
      itemId: 'course_1',
      status: i % 7 === 0 ? 'FAILED' : 'SUCCESS',
      createdAt: new Date(Date.now() - i * 60_000).toISOString(),
    }));

    // Validation & escaped search regex checks
    assert.equal(
      parseAdminPaymentsParams(new URLSearchParams('status=INVALID')).ok,
      false
    );
    const parsedGood = parseAdminPaymentsParams(
      new URLSearchParams('page=2&limit=25&status=SUCCESS&search=order_1%2B%2A')
    );
    assert.equal(parsedGood.ok, true);
    if (parsedGood.ok) {
      const filter = buildAdminPaymentsMongoFilter(parsedGood.value);
      assert.equal(filter.status, 'SUCCESS');
      assert.ok(filter.$or?.[0]?.orderId instanceof RegExp);
      // Regex metacharacters '+' and '*' are escaped rather than acting as quantifiers
      assert.equal(filter.$or?.[0]?.orderId?.test('order_1+*'), true);
      assert.equal(filter.$or?.[0]?.orderId?.test('order_111'), false);
    }

    const fetchFromFixture: AdminPaymentsDependencies['fetchPage'] = async (
      filter,
      pagination
    ) => {
      const filtered = allFixturePayments.filter((p) => {
        if (filter.status && p.status !== filter.status) return false;
        if (filter.$or) {
          const matched = filter.$or.some((clause) => {
            if (clause.orderId) return clause.orderId.test(p.orderId);
            if (clause.paymentId) return clause.paymentId.test(p.paymentId);
            if (clause.userEmail) return clause.userEmail.test(p.userEmail);
            if (clause.userName) return clause.userName.test(p.userName);
            return false;
          });
          if (!matched) return false;
        }
        return true;
      });
      return {
        payments: filtered.slice(pagination.skip, pagination.skip + pagination.limit),
        totalCount: filtered.length,
      };
    };

    // Unauth & non-admin rejected with no-store
    const unauthRes = await handleGetAdminPayments(
      makeReq('http://localhost:3000/api/razorpay/Payments'),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false }, { status: 401 }),
        }),
      }
    );
    assert.equal(unauthRes.status, 401);
    assert.equal(unauthRes.headers.get('cache-control'), ADMIN_PAYMENTS_NO_STORE_HEADER);

    // Page 2 with default limit 50 returns the remaining 15 records out of 65
    const page2Res = await handleGetAdminPayments(
      makeReq('http://localhost:3000/api/razorpay/Payments?page=2&limit=50'),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => undefined,
        fetchPage: fetchFromFixture,
      }
    );
    assert.equal(page2Res.status, 200);
    assert.equal(page2Res.headers.get('cache-control'), ADMIN_PAYMENTS_NO_STORE_HEADER);
    const page2Json = await page2Res.json();
    assert.equal(page2Json.payments.length, 15);
    assert.equal(page2Json.pagination.totalCount, 65);
    assert.equal(page2Json.pagination.totalPages, 2);

    // Combined status + search filter works across all 65 records
    const filteredRes = await handleGetAdminPayments(
      makeReq('http://localhost:3000/api/razorpay/Payments?status=SUCCESS&search=vip'),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => undefined,
        fetchPage: fetchFromFixture,
      }
    );
    assert.equal(filteredRes.status, 200);
    const filteredJson = await filteredRes.json();
    assert.ok(filteredJson.payments.length > 0);
    assert.ok(filteredJson.payments.every((p: AdminPaymentRecord) => p.status === 'SUCCESS'));

    // Service catalogue itemName resolution and search filter matching
    const serviceFilter = buildAdminPaymentsMongoFilter({
      search: 'Vedic',
      status: 'all',
    });
    assert.ok(
      serviceFilter.$or?.some(
        (clause) =>
          Array.isArray(clause.itemId?.$in) &&
          clause.itemId.$in.includes('astrology-core-vedic-astrology-consultations')
      )
    );

    const serviceResolvedRes = await handleGetAdminPayments(
      makeReq('http://localhost:3000/api/razorpay/Payments'),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => undefined,
        fetchPage: async () => ({
          payments: [
            {
              _id: 'pay_svc_1',
              orderId: 'order_svc_1',
              paymentId: 'pay_svc_1',
              amount: 21000,
              userEmail: 'seeker@example.com',
              userName: 'Seeker',
              itemType: 'astrology-service',
              itemId: 'astrology-core-vedic-astrology-consultations',
              status: 'SUCCESS',
              createdAt: new Date().toISOString(),
            },
          ],
          totalCount: 1,
        }),
      }
    );
    assert.equal(serviceResolvedRes.status, 200);
    const serviceResolvedJson = await serviceResolvedRes.json();
    assert.equal(
      serviceResolvedJson.payments[0].itemName,
      'Vedic Astrology Consultations'
    );

    // Search merges dynamic DB service identifiers alongside static catalog matches
    let capturedFilterIds: string[] = [];
    const customServiceId = '507f1f77bcf86cd799439444';
    const dynamicSearchRes = await handleGetAdminPayments(
      makeReq('http://localhost:3000/api/razorpay/Payments?search=Quantum'),
      {
        requireAdminAuth: okAdminAuth,
        connectDb: async () => undefined,
        findMatchingServiceIdentifiers: async (searchTerm) => {
          assert.equal(searchTerm, 'Quantum');
          return [customServiceId];
        },
        fetchPage: async (filter) => {
          const itemIdClause = filter.$or?.find((c) => Array.isArray(c.itemId?.$in));
          capturedFilterIds = itemIdClause?.itemId?.$in ?? [];
          return {
            payments: [
              {
                _id: 'pay_custom_1',
                orderId: 'order_custom_1',
                paymentId: 'pay_custom_1',
                amount: 7500,
                userEmail: 'seeker@example.com',
                userName: 'Seeker',
                itemType: 'reiki-service',
                itemId: customServiceId,
                itemName: 'Quantum Chakra Alignment',
                status: 'SUCCESS',
                createdAt: new Date().toISOString(),
              },
            ],
            totalCount: 1,
          };
        },
      }
    );
    assert.equal(dynamicSearchRes.status, 200);
    assert.ok(capturedFilterIds.includes(customServiceId));
    const dynamicSearchJson = await dynamicSearchRes.json();
    assert.equal(dynamicSearchJson.payments[0].itemName, 'Quantum Chakra Alignment');

    // Admin Payments page includes pagination, search, status filter, Service Name column, and reconcile action
    const paymentPageSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', 'Payment', 'page.tsx'),
      'utf8'
    );
    assert.match(paymentPageSrc, /\/api\/razorpay\/reconcile/);
    assert.match(paymentPageSrc, /Reconcile Pending Orders/);
    assert.match(paymentPageSrc, /Service Name/);
    assert.match(paymentPageSrc, /p\.itemName/);
    assert.match(paymentPageSrc, /Previous/);
    assert.match(paymentPageSrc, /Next/);
  });

  it('3. Removes hardcoded merchant phone number from CheckoutButton and keeps Yoga/Testimonials/Cleanup safe', async () => {
    const checkoutSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'CheckoutButton.tsx'),
      'utf8'
    );
    assert.doesNotMatch(checkoutSrc, /7303089983/);
    assert.match(checkoutSrc, /contact\?:\s*string/);

    // Yoga cards delegate safely to PublicServiceCard with ContactUs navigation
    const yogaCoursesSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'Yoga', 'courses.tsx'),
      'utf8'
    );
    const publicServiceCardSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'PublicServiceCard.tsx'),
      'utf8'
    );
    assert.match(yogaCoursesSrc, /PublicServiceCard/);
    assert.match(publicServiceCardSrc, /router\.push\(["']\/ContactUs["']\)/);

    // Footer has no newsletter form
    const footerSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'Footer.tsx'),
      'utf8'
    );
    assert.doesNotMatch(footerSrc, /newsletter/i);

    // Unauthenticated GET /api/Contact never exposes testimonials/messages publicly
    const prevSecret = process.env.JWT_SECRET;
    const prevAdmin = process.env.ADMIN_EMAIL;
    process.env.JWT_SECRET = 'prompt3_contact_test_secret_123456';
    process.env.ADMIN_EMAIL = 'admin-prompt3@example.com';
    try {
      const contactGetRes = await contactGET(makeReq('http://localhost:3000/api/Contact'));
      assert.equal(contactGetRes.status, 401);
    } finally {
      if (prevSecret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = prevSecret;

      if (prevAdmin === undefined) delete process.env.ADMIN_EMAIL;
      else process.env.ADMIN_EMAIL = prevAdmin;
    }
  });
});
