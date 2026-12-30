import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose, { type Connection, type Model } from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import { ServiceSchema, type IService, type IServiceLean } from '../models/Service';
import { PaymentSchema, type IPayment } from '../models/Payment';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import {
  ADMIN_SERVICES_NO_STORE_HEADER,
  buildAdminServicesMongoFilter,
  handleCreateAdminService,
  handleDeleteAdminService,
  handleGetAdminServiceById,
  handleGetAdminServices,
  handleUpdateAdminService,
  normalizeServicesSummary,
  type AdminServicesDependencies,
} from '../lib/services';
import {
  buildAdminServicesQueryString,
  mergeServiceCategoryOptions,
} from '../lib/services-shared';

const TEMP_DB_NAME = `celestials_temp_test_services_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;

function makeReq(
  url: string,
  method = 'GET',
  body?: unknown,
  origin = 'http://localhost:3000'
): NextRequest {
  const headers: Record<string, string> = {};
  if (method !== 'GET' && origin) {
    headers.origin = origin;
  }
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Independent Admin Services Module & Sidebar/Newsletter Structural Checks', () => {
  let conn: Connection;
  let TempService: Model<IService>;
  let TempPayment: Model<IPayment>;
  let TempPaymentOrder: Model<IPaymentOrder>;

  before(async () => {
    conn = await mongoose.createConnection(TEMP_MONGO_URI).asPromise();
    TempService = conn.model<IService>('Service', ServiceSchema);
    TempPayment = conn.model<IPayment>('Payment', PaymentSchema);
    TempPaymentOrder = conn.model<IPaymentOrder>('PaymentOrder', PaymentOrderSchema);
    await Promise.all([
      TempService.syncIndexes(),
      TempPayment.syncIndexes(),
      TempPaymentOrder.syncIndexes(),
    ]);
  });

  after(async () => {
    if (conn) {
      assert.equal(conn.name, TEMP_DB_NAME);
      assert.ok(conn.name.startsWith('celestials_temp_test_services_'));
      await conn.dropDatabase();
      await conn.close();
    }
  });

  function makeIsolatedDeps(
    role: 'admin' | 'customer' | 'anon' = 'admin',
    overrides: Partial<AdminServicesDependencies> = {}
  ): Partial<AdminServicesDependencies> {
    return {
      requireAdminAuth: async () => {
        if (role === 'admin') {
          return {
            authorized: true,
            user: {
              id: '507f1f77bcf86cd799439011',
              email: 'admin@celestials.test',
              firstName: 'Admin',
              lastName: 'User',
              isVerified: true,
            },
          };
        }
        return {
          authorized: false,
          response: NextResponse.json(
            {
              success: false,
              message: role === 'anon' ? 'Unauthorized' : 'Forbidden',
            },
            { status: role === 'anon' ? 401 : 403 }
          ),
        };
      },
      enforceMutationRateLimit: async () => null,
      connectDb: async () => undefined,
      getExpectedCloudName: () => 'test-cloud',
      uploadImages: async (images, folder) =>
        images.map((_, i) => ({
          secureUrl: `https://res.cloudinary.com/test-cloud/image/upload/v1/${folder}/svc_${i}.png`,
          publicId: `${folder}/svc_${i}`,
        })),
      destroyImages: async () => undefined,
      fetchSummary: async () => {
        const rows = await TempService.aggregate([
          {
            $group: {
              _id: null,
              totalServices: { $sum: 1 },
              activeServices: {
                $sum: { $cond: [{ $ne: ['$isActive', false] }, 1, 0] },
              },
              inactiveServices: {
                $sum: { $cond: [{ $eq: ['$isActive', false] }, 1, 0] },
              },
            },
          },
        ]);
        return normalizeServicesSummary(rows[0]);
      },
      fetchDynamicCategories: async () => {
        const rows = await TempService.aggregate([
          { $group: { _id: { category: '$category', subcategory: '$subcategory' } } },
          { $sort: { '_id.category': 1, '_id.subcategory': 1 } },
        ]);
        const map = new Map<string, Set<string>>();
        for (const r of rows) {
          const cat = String(r._id?.category || '');
          const sub = String(r._id?.subcategory || '');
          if (!cat) continue;
          if (!map.has(cat)) map.set(cat, new Set());
          if (sub) map.get(cat)!.add(sub);
        }
        return Array.from(map.entries()).map(([name, subs]) => ({
          name,
          subcategories: Array.from(subs),
        }));
      },
      fetchPage: async (filter, pagination) => {
        const [services, totalCount] = await Promise.all([
          TempService.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip(pagination.skip)
            .limit(pagination.limit)
            .select('-__v')
            .lean<IServiceLean[]>(),
          TempService.countDocuments(filter),
        ]);
        return { services, totalCount };
      },
      findById: (id) => TempService.findById(id).select('-__v').lean<IServiceLean | null>(),
      createService: async (data) => {
        const doc = await TempService.create(data);
        return doc.toObject() as unknown as IServiceLean;
      },
      updateById: (id, updateFields) =>
        TempService.findByIdAndUpdate(
          id,
          { $set: updateFields },
          { returnDocument: 'after', runValidators: true }
        )
          .select('-__v')
          .lean<IServiceLean | null>(),
      deleteById: (id) =>
        TempService.findByIdAndDelete(id).select('-__v').lean<IServiceLean | null>(),
      hasPaymentReferences: async (id) => {
        const [p, o] = await Promise.all([
          TempPayment.exists({ itemId: id }),
          TempPaymentOrder.exists({ itemId: id }),
        ]);
        return Boolean(p || o);
      },
      ...overrides,
    };
  }

  it('enforces admin auth (401/403) and CSRF (403) across Services endpoints', async () => {
    const anonGet = await handleGetAdminServices(makeReq('http://localhost:3000/api/services'), makeIsolatedDeps('anon'));
    assert.equal(anonGet.status, 401);
    assert.equal(anonGet.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    const custGet = await handleGetAdminServices(makeReq('http://localhost:3000/api/services'), makeIsolatedDeps('customer'));
    assert.equal(custGet.status, 403);
    assert.equal(custGet.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    const crossOriginCreate = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {}, 'https://evil.example'),
      makeIsolatedDeps('admin')
    );
    assert.equal(crossOriginCreate.status, 403);
    assert.equal(crossOriginCreate.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    const crossOriginPatch = await handleUpdateAdminService(
      makeReq('http://localhost:3000/api/services/507f1f77bcf86cd799439021', 'PATCH', {}, 'https://evil.example'),
      '507f1f77bcf86cd799439021',
      makeIsolatedDeps('admin')
    );
    assert.equal(crossOriginPatch.status, 403);
    assert.equal(crossOriginPatch.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    const crossOriginDelete = await handleDeleteAdminService(
      makeReq('http://localhost:3000/api/services/507f1f77bcf86cd799439021', 'DELETE', undefined, 'https://evil.example'),
      '507f1f77bcf86cd799439021',
      makeIsolatedDeps('admin')
    );
    assert.equal(crossOriginDelete.status, 403);
    assert.equal(crossOriginDelete.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
  });

  it('creates, lists, searches safely, filters by category/subcategory, updates, and safely deletes Services', async () => {
    const deps = makeIsolatedDeps('admin');

    // Create 3 services across existing and custom future categories/subcategories
    const s1Res = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Vedic Birth Chart+Consultation',
        category: 'Astrology',
        subcategory: 'Core Consultations',
        description: 'Detailed natal chart reading',
        price: 2500,
        isActive: true,
        images: [],
      }),
      deps
    );
    assert.equal(s1Res.status, 201);
    const s1Json = await s1Res.json();
    const s1Id = String(s1Json.service._id);

    const s2Res = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Kundli Matching',
        category: 'Astrology',
        subcategory: 'Specialized Astrology Services',
        description: 'Compatibility astrology session',
        price: 1800,
        isActive: true,
      }),
      deps
    );
    assert.equal(s2Res.status, 201);
    const s2Id = String((await s2Res.json()).service._id);

    const s3Res = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Sound Bath Yoga Integration',
        category: 'Yoga',
        subcategory: 'Holistic & Mindfulness',
        description: 'Canonical Yoga service under Prompt 2 rules',
        pricingMode: 'contact',
        price: 0,
        duration: 'Per Session',
        level: 'Holistic',
        features: ['Sound relaxation'],
        isActive: false,
      }),
      deps
    );
    assert.equal(s3Res.status, 201);

    // Non-canonical custom category creation is rejected with 400
    const customCreateRejected = await handleCreateAdminService(
      makeReq('http://localhost:3000/api/services', 'POST', {
        title: 'Sound Bath Integration',
        category: 'Sound Therapy',
        subcategory: 'Tibetan Bowls',
        description: 'Unsupported category',
        price: 3200,
        isActive: false,
      }),
      deps
    );
    assert.equal(customCreateRejected.status, 400);

    // List all initially (no filter)
    const allRes = await handleGetAdminServices(makeReq('http://localhost:3000/api/services'), deps);
    assert.equal(allRes.status, 200);
    assert.equal(allRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
    const allJson = await allRes.json();
    assert.equal(allJson.pagination.totalCount, 3);
    assert.deepEqual(allJson.summary, {
      totalServices: 3,
      activeServices: 2,
      inactiveServices: 1,
    });
    assert.ok(allJson.categories.some((c: { name: string }) => c.name === 'Yoga'));

    // Pre-existing legacy custom-category record remains readable in categories and editable via PATCH
    const legacyCustomDoc = await TempService.create({
      title: 'Legacy Tibetan Sound Session',
      category: 'Sound Therapy',
      subcategory: 'Tibetan Bowls',
      description: 'Legacy custom category service',
      price: 3200,
      isActive: true,
    });
    const legacyPatchRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${String(legacyCustomDoc._id)}`, 'PATCH', {
        description: 'Updated legacy custom category description',
      }),
      String(legacyCustomDoc._id),
      deps
    );
    assert.equal(legacyPatchRes.status, 200);
    assert.equal(
      (await legacyPatchRes.json()).service.description,
      'Updated legacy custom category description'
    );
    await TempService.findByIdAndDelete(legacyCustomDoc._id);

    // Category filter -> includes all subcategories within Astrology
    const catRes = await handleGetAdminServices(
      makeReq('http://localhost:3000/api/services?category=Astrology'),
      deps
    );
    assert.equal((await catRes.json()).pagination.totalCount, 2);

    // Category + Subcategory filter
    const subRes = await handleGetAdminServices(
      makeReq(
        `http://localhost:3000/api/services?${buildAdminServicesQueryString({
          category: 'Astrology',
          subcategory: 'Core Consultations',
        })}`
      ),
      deps
    );
    const subJson = await subRes.json();
    assert.equal(subJson.pagination.totalCount, 1);
    assert.equal(subJson.services[0]._id, s1Id);

    // Regex metacharacters in search are safely escaped (.* matches 0, Chart+Consultation matches 1)
    const wildcardRes = await handleGetAdminServices(
      makeReq(`http://localhost:3000/api/services?search=${encodeURIComponent('.*')}`),
      deps
    );
    assert.equal((await wildcardRes.json()).pagination.totalCount, 0);

    const escapedMatchRes = await handleGetAdminServices(
      makeReq(
        `http://localhost:3000/api/services?category=Astrology&search=${encodeURIComponent('Chart+Consultation')}`
      ),
      deps
    );
    assert.equal((await escapedMatchRes.json()).pagination.totalCount, 1);

    // Subcategory without category -> 400
    assert.equal(
      (
        await handleGetAdminServices(
          makeReq('http://localhost:3000/api/services?subcategory=Core%20Astrology%20Services'),
          deps
        )
      ).status,
      400
    );

    // Get by ID + Update + Toggle active
    const getOne = await handleGetAdminServiceById(
      makeReq(`http://localhost:3000/api/services/${s2Id}`),
      s2Id,
      deps
    );
    assert.equal(getOne.status, 200);

    const toggleRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${s2Id}`, 'PATCH', { isActive: false }),
      s2Id,
      deps
    );
    assert.equal(toggleRes.status, 200);
    assert.equal(toggleRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
    assert.equal((await toggleRes.json()).service.isActive, false);

    const badToggleRes = await handleUpdateAdminService(
      makeReq(`http://localhost:3000/api/services/${s2Id}`, 'PATCH', { isActive: 'nope' }),
      s2Id,
      deps
    );
    assert.equal(badToggleRes.status, 400);
    assert.equal(badToggleRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    // Guarded Delete: referenced by PaymentOrder -> 409; unreferenced -> 200
    await TempPaymentOrder.create({
      orderId: 'order_svc_ref_1',
      userId: new mongoose.Types.ObjectId('507f1f77bcf86cd799439011'),
      userEmail: 'seeker@example.com',
      itemType: 'astrology-service',
      itemId: s1Id,
      amountPaise: 250000,
      amountRupees: 2500,
      currency: 'INR',
      status: 'CREATED',
    });

    const delRefRes = await handleDeleteAdminService(
      makeReq(`http://localhost:3000/api/services/${s1Id}`, 'DELETE'),
      s1Id,
      deps
    );
    assert.equal(delRefRes.status, 409);
    assert.equal(delRefRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
    assert.equal((await delRefRes.json()).code, 'ITEM_REFERENCED_BY_PAYMENTS');
    assert.ok(await TempService.findById(s1Id));

    const badDeleteRes = await handleDeleteAdminService(
      makeReq('http://localhost:3000/api/services/not-valid', 'DELETE'),
      'not-valid',
      deps
    );
    assert.equal(badDeleteRes.status, 400);
    assert.equal(badDeleteRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);

    const delUnrefRes = await handleDeleteAdminService(
      makeReq(`http://localhost:3000/api/services/${s2Id}`, 'DELETE'),
      s2Id,
      deps
    );
    assert.equal(delUnrefRes.status, 200);
    assert.equal(delUnrefRes.headers.get('cache-control'), ADMIN_SERVICES_NO_STORE_HEADER);
    assert.equal(await TempService.findById(s2Id), null);
  });

  it('merges category options cleanly and verifies sidebar & newsletter removal', () => {
    const merged = mergeServiceCategoryOptions([
      { name: 'astrology', subcategories: ['Core Consultations', 'New Vedic Module'] },
      { name: 'Custom Healing', subcategories: ['Pranic Healing'] },
    ]);
    assert.equal(merged.filter((m) => m.name.toLowerCase() === 'astrology').length, 1);
    const astro = merged.find((m) => m.name.toLowerCase() === 'astrology')!;
    assert.ok(astro.subcategories.includes('New Vedic Module'));
    assert.ok(merged.some((m) => m.name === 'Custom Healing'));

    const safeFilter = buildAdminServicesMongoFilter({
      category: 'Astrology',
      subcategory: 'Core Consultations',
      search: 'a+b',
      status: 'active',
    });
    assert.ok(safeFilter.category instanceof RegExp);
    assert.ok(safeFilter.subcategory instanceof RegExp);
    assert.deepEqual(safeFilter.isActive, { $ne: false });
    assert.equal(safeFilter.$or?.length, 4);

    const root = process.cwd();
    const sidebarSrc = fs.readFileSync(path.join(root, 'app/admin/sidebar.tsx'), 'utf8');
    assert.match(sidebarSrc, /href:\s*"\/admin\/Services"/);
    assert.doesNotMatch(sidebarSrc, /\/admin\/Products|\/admin\/Courses|\/admin\/Newsletter/);

    const footerSrc = fs.readFileSync(path.join(root, 'app/components/Footer.tsx'), 'utf8');
    assert.doesNotMatch(footerSrc, /\/api\/newsletter|Join our newsletter/i);
    assert.match(footerSrc, /Privacy Policy/);

    assert.equal(fs.existsSync(path.join(root, 'app/api/newsletter/route.ts')), false);
    assert.equal(fs.existsSync(path.join(root, 'app/admin/Newsletter/page.tsx')), false);
    assert.equal(fs.existsSync(path.join(root, 'app/components/newsletter.tsx')), false);
  });
});
