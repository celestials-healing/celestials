/**
 * Isolated Disposable MongoDB Integration Tests for Services-to-Checkout & Payments (Prompt 8).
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
import { NextRequest } from 'next/server';
import {
  isSafeToDropDisposableDatabase,
  resolveDisposableTestExecutionConfig,
} from '../lib/disposable-db-guard';
import {
  createMongooseServiceSeedRepository,
  ensureServiceSeedIndexes,
  seedServices,
} from '../lib/service-seed';
import {
  getPublicServicesByCategory,
  groupPublicServicesBySubcategory,
  resolvePublicServiceCtaAction,
  type RawPublicServiceSource,
} from '../lib/public-services';
import {
  handleCreateAdminService,
  handleDeleteAdminService,
  handleGetAdminServices,
  handleUpdateAdminService,
  type AdminServicesDependencies,
} from '../lib/services';
import { escapeRegex } from '../lib/services-shared';
import type { IServiceLean } from '../models/Service';
import {
  handleCreateRazorpayOrder,
  type OrderServiceRecord,
  type OrderUserRecord,
  type PaymentOrderRecord,
} from '../lib/razorpay-order';
import {
  settleVerifiedRazorpayPayment,
  type PaymentOrderRecordData,
  type PaymentRecordData,
  type VerifyServiceRecord,
  type VerifyUserRecord,
} from '../lib/razorpay-verify';
import {
  buildAdminPaymentsMongoFilter,
  handleGetAdminPayments,
  resolveCatalogServiceName,
  type AdminPaymentRecord,
} from '../lib/admin-payments';
import { ServiceSchema, type IService } from '../models/Service';
import { PaymentOrderSchema, type IPaymentOrder } from '../models/PaymentOrder';
import { PaymentSchema, type IPayment } from '../models/Payment';
import User, { type IUser } from '../models/User';

const GUARD = resolveDisposableTestExecutionConfig(process.env);
const CATALOG_ID_REGEX = /^[a-z0-9][a-z0-9-]{1,127}$/i;

describe(
  'Services Management Prompt 8 — Isolated Disposable MongoDB End-to-End Integration',
  { skip: !GUARD.enabled },
  () => {
    if (!GUARD.enabled) {
      return;
    }

    let createdSafely = false;
    let conn: Connection;
    let ServiceModel: Model<IService>;
    let PaymentOrderModel: Model<IPaymentOrder>;
    let PaymentModel: Model<IPayment>;
    let UserModel: Model<IUser>;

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
      PaymentOrderModel = conn.model<IPaymentOrder>('PaymentOrder', PaymentOrderSchema);
      PaymentModel = conn.model<IPayment>('Payment', PaymentSchema);
      UserModel = conn.model<IUser>('User', User.schema);
    });

    after(async () => {
      if (!conn) return;
      const connectedDbName = conn.name || '';
      const connectedHost = conn.host || '';
      const canDrop =
        GUARD.enabled &&
        isSafeToDropDisposableDatabase({
          createdSafely,
          readyState: conn.readyState,
          connectedDbName,
          connectedHost,
          expectedDbName: GUARD.dbName,
        });

      assert.equal(canDrop, true, 'Refusing unsafe disposable DB cleanup');
      await conn.dropDatabase();

      const afterCollections = await conn.db!.listCollections().toArray();
      assert.equal(afterCollections.length, 0);

      await conn.close();
    });

    it('runs full DB-driven flow: public loader -> order pricing -> price edit/archival settlement -> email & admin payments', async () => {
      // 1. Provision indexes and seed all 114 confirmed services on the disposable DB
      const seedRepo = createMongooseServiceSeedRepository(ServiceModel);
      await ensureServiceSeedIndexes(ServiceModel);
      const seedResult = await seedServices(seedRepo, {
        apply: true,
        expectedTargetDb: GUARD.dbName,
        confirmTargetDb: GUARD.dbName,
      });
      assert.equal(seedResult.insertedCount, 114);

      // Create disposable customer user
      const userDoc = await UserModel.create({
        firstName: 'Aarav',
        lastName: 'Mehta',
        email: 'aarav.disposable@example.com',
        password: 'hashed_password_placeholder',
        isVerified: true,
        requiresEmailVerification: true,
        currentlyLoggedIn: true,
        actionType: 'signup',
        actionTimestamp: new Date(),
      });
      const userId = String(userDoc._id);

      // 2. Edit seeded Reiki price in DB + add custom _id-only Reiki service + add inactive Reiki + make a Yoga service fixed
      await ServiceModel.updateOne(
        { catalogId: 'reiki-training-reiki-level-1-2' },
        { $set: { price: 49000, title: 'Reiki Level 1 & 2 (DB Updated)' } }
      );

      const customReiki = await ServiceModel.create({
        title: 'Custom Sound Bowl Reiki',
        category: 'Reiki',
        subcategory: 'Healing Services',
        description: 'Personalized sound bowl + Reiki balancing session.',
        duration: '60 Mins',
        level: 'Premium',
        features: ['Tibetan bowls', 'Chakra balance'],
        pricingMode: 'fixed',
        price: 6500,
        sortOrder: 99,
        isActive: true,
      });
      const customReikiId = String(customReiki._id);

      const inactiveReiki = await ServiceModel.create({
        title: 'Archived Private Retreat',
        category: 'Reiki',
        subcategory: 'Specialized Reiki Programs',
        description: 'Hidden archived offering',
        pricingMode: 'fixed',
        price: 15000,
        sortOrder: 100,
        isActive: false,
      });
      const inactiveReikiId = String(inactiveReiki._id);

      const fixedYoga = await ServiceModel.findOneAndUpdate(
        { catalogId: 'yoga-core-beginner-yoga-classes' },
        { $set: { pricingMode: 'fixed', price: 2000 } },
        { new: true }
      );
      assert.ok(fixedYoga);
      const fixedYogaId = String(fixedYoga._id);

      // 3. Public loader uses exact indexed query { isActive: true, category }
      const loadFromDisposableDb = (category: 'Reiki' | 'Astrology' | 'Yoga') =>
        getPublicServicesByCategory(category, {
          connectDb: async () => undefined,
          findActiveByCategory: async (cat) =>
            ServiceModel.find({ isActive: true, category: cat })
              .sort({ sortOrder: 1, createdAt: 1, _id: 1 })
              .select('catalogId title category subcategory description duration level features pricingMode price sortOrder isActive')
              .lean<RawPublicServiceSource[]>(),
        });

      const reikiPublic = await loadFromDisposableDb('Reiki');
      assert.equal(reikiPublic.ok, true);
      assert.equal(reikiPublic.services.some((s) => s._id === inactiveReikiId), false);

      const loadedEditedSeeded = reikiPublic.services.find(
        (s) => s.catalogId === 'reiki-training-reiki-level-1-2'
      );
      assert.ok(loadedEditedSeeded);
      assert.equal(loadedEditedSeeded.title, 'Reiki Level 1 & 2 (DB Updated)');
      assert.equal(loadedEditedSeeded.price, 49000);
      assert.deepEqual(resolvePublicServiceCtaAction(loadedEditedSeeded), {
        kind: 'checkout',
        itemType: 'reiki-service',
        itemId: 'reiki-training-reiki-level-1-2',
      });

      const loadedCustom = reikiPublic.services.find((s) => s._id === customReikiId);
      assert.ok(loadedCustom);
      assert.deepEqual(resolvePublicServiceCtaAction(loadedCustom), {
        kind: 'checkout',
        itemType: 'reiki-service',
        itemId: customReikiId,
      });

      const yogaPublic = await loadFromDisposableDb('Yoga');
      assert.equal(yogaPublic.ok, true);
      for (const svc of yogaPublic.services) {
        if (svc.catalogId === 'yoga-core-beginner-yoga-classes') {
          assert.deepEqual(resolvePublicServiceCtaAction(svc), {
            kind: 'checkout',
            itemType: 'yoga-service',
            itemId: 'yoga-core-beginner-yoga-classes',
          });
        } else {
          assert.deepEqual(resolvePublicServiceCtaAction(svc), {
            kind: 'contact',
            isTemporaryCheckoutFallback: false,
          });
        }
      }

      // 4. Razorpay order creation resolves prices strictly from disposable DB
      const findServiceInDisposableDb = async (
        identifier: string
      ): Promise<OrderServiceRecord & VerifyServiceRecord | null> => {
        const trimmed = identifier.trim();
        if (!trimmed) return null;
        if (mongoose.Types.ObjectId.isValid(trimmed)) {
          const byId = await ServiceModel.findById(trimmed)
            .select('_id catalogId title category pricingMode price isActive')
            .lean<(OrderServiceRecord & VerifyServiceRecord) | null>();
          if (byId) return byId;
        }
        if (!CATALOG_ID_REGEX.test(trimmed)) return null;
        return ServiceModel.findOne({ catalogId: trimmed })
          .select('_id catalogId title category pricingMode price isActive')
          .lean<(OrderServiceRecord & VerifyServiceRecord) | null>();
      };

      let gatewayOrderSeq = 0;
      const makeOrderRequest = (body: unknown) =>
        new NextRequest('http://localhost:3000/api/razorpay/order', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost:3000',
          },
          body: JSON.stringify(body),
        });

      const orderDeps = {
        checkCsrf: () => null,
        getUserFromRequest: async () => ({
          userId,
          email: 'aarav.disposable@example.com',
          firstName: 'Aarav',
          lastName: 'Mehta',
          isVerified: true,
          sessionId: 'b'.repeat(64),
          tokenType: 'access' as const,
        }),
        connectDb: async () => undefined,
        enforceOrderRateLimit: async () => null,
        findUserById: async (id: string) =>
          UserModel.findById(id)
            .select('_id email firstName lastName')
            .lean<OrderUserRecord | null>(),
        findProductById: async () => null,
        findCourseById: async () => null,
        findServiceByIdentifier: findServiceInDisposableDb,
        getRazorpayCredentials: () => ({ keyId: 'rzp_test_disp', keySecret: 'rzp_test_secret' }),
        createGatewayOrder: async (options: { amount: number; currency: 'INR'; receipt: string }) => ({
          id: `order_disp_${++gatewayOrderSeq}`,
          amount: options.amount,
          currency: options.currency,
          receipt: options.receipt,
          status: 'created',
        }),
        savePaymentOrder: async (input: {
          orderId: string;
          userId: string;
          userEmail: string;
          itemType: 'product' | 'course' | 'reiki-service' | 'astrology-service' | 'yoga-service';
          itemId: string;
          amountPaise: number;
          amountRupees: number;
          currency: string;
          status: 'CREATED' | 'PAID' | 'FAILED';
        }) => {
          const created = await PaymentOrderModel.create(input);
          return created.toObject() as PaymentOrderRecord;
        },
      };

      // Edited DB price (₹49,000, not static ₹44,000)
      const editedOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'reiki-service', itemId: 'reiki-training-reiki-level-1-2' }),
        orderDeps
      );
      const editedOrderJson = await editedOrderRes.json();
      assert.equal(editedOrderRes.status, 200);
      assert.equal(editedOrderJson.amount, 4900000);
      assert.equal(editedOrderJson.itemName, 'Reiki Level 1 & 2 (DB Updated)');

      // Admin-created _id-only service (₹6,500)
      const customOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'reiki-service', itemId: customReikiId }),
        orderDeps
      );
      const customOrderJson = await customOrderRes.json();
      assert.equal(customOrderRes.status, 200);
      assert.equal(customOrderJson.amount, 650000);
      assert.equal(customOrderJson.itemId, customReikiId);

      // Archived & Yoga & Contact services must be rejected
      const archivedOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'reiki-service', itemId: inactiveReikiId }),
        orderDeps
      );
      assert.equal(archivedOrderRes.status, 400);

      // Mismatched category must be rejected; matching 'yoga-service' succeeds for fixed Yoga
      const mismatchedYogaOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'reiki-service', itemId: fixedYogaId }),
        orderDeps
      );
      assert.equal(mismatchedYogaOrderRes.status, 400);

      const validYogaOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'yoga-service', itemId: fixedYogaId }),
        orderDeps
      );
      assert.equal(validYogaOrderRes.status, 200);
      const validYogaOrderJson = await validYogaOrderRes.json();
      assert.equal(validYogaOrderJson.amount, 200000);

      const missingOrderRes = await handleCreateRazorpayOrder(
        makeOrderRequest({ itemType: 'reiki-service', itemId: 'not-present-in-db' }),
        orderDeps
      );
      assert.equal(missingOrderRes.status, 404);

      // 5. After order creation, edit price + archive custom service -> locked PaymentOrder still settles + email uses DB title
      await ServiceModel.updateOne(
        { _id: customReiki._id },
        { $set: { price: 9200, title: 'Custom Sound Bowl (Renamed & Archived)', isActive: false } }
      );

      const sentConfirmationEmails: Array<{ itemName: string; amountRupees: number }> = [];

      const settleRes = await settleVerifiedRazorpayPayment(
        {
          orderId: customOrderJson.id,
          paymentId: 'pay_disp_custom_1',
        },
        {
          connectDb: async () => undefined,
          findUserById: async (id) =>
            UserModel.findById(id)
              .select('_id email firstName lastName isVerified requiresEmailVerification')
              .lean<VerifyUserRecord | null>(),
          findProductById: async () => null,
          findCourseById: async () => null,
          findServiceByIdentifier: findServiceInDisposableDb,
          getRazorpayCredentials: () => ({ keyId: 'rzp_test_disp', keySecret: 'rzp_test_secret' }),
          fetchRazorpayOrder: async (oid) => ({
            id: oid,
            amount: 650000,
            currency: 'INR',
            status: 'paid',
            notes: {
              itemType: 'reiki-service',
              itemId: customReikiId,
              userId,
              userEmail: 'aarav.disposable@example.com',
            },
          }),
          fetchRazorpayPayment: async (pid) => ({
            id: pid,
            order_id: customOrderJson.id,
            amount: 650000,
            currency: 'INR',
            status: 'captured',
            amount_refunded: 0,
          }),
          findPaymentByPaymentId: async (pid) =>
            PaymentModel.findOne({ paymentId: pid }).lean<PaymentRecordData | null>(),
          findPaymentByOrderId: async (oid) =>
            PaymentModel.findOne({ orderId: oid, status: 'SUCCESS' }).lean<PaymentRecordData | null>(),
          saveVerifiedPayment: async (input) => {
            const created = await PaymentModel.create(input);
            return created.toObject() as PaymentRecordData;
          },
          findPaymentOrderByOrderId: async (oid) =>
            PaymentOrderModel.findOne({ orderId: oid }).lean<PaymentOrderRecordData | null>(),
          markPaymentOrderPaid: async (input) =>
            PaymentOrderModel.findOneAndUpdate(
              { orderId: input.orderId, status: { $ne: 'PAID' } },
              {
                $set: {
                  status: 'PAID',
                  paymentId: input.paymentId,
                  ...(input.reconciledAt ? { reconciledAt: input.reconciledAt } : {}),
                },
              },
              { new: true }
            ).lean<PaymentOrderRecordData | null>(),
          sendPurchaseConfirmationEmail: async (input) => {
            sentConfirmationEmails.push({
              itemName: input.itemName ?? '',
              amountRupees: input.amountRupees,
            });
            return true;
          },
          markConfirmationEmailSent: async (pid, sentAt) => {
            await PaymentModel.updateOne({ paymentId: pid }, { $set: { confirmationEmailSentAt: sentAt } });
          },
        }
      );

      assert.equal(settleRes.ok, true);
      if (settleRes.ok) {
        assert.equal(settleRes.payment.amount, 6500);
        assert.equal(settleRes.paymentOrder?.status, 'PAID');
      }
      assert.equal(sentConfirmationEmails.length, 1);
      assert.equal(sentConfirmationEmails[0].itemName, 'Custom Sound Bowl (Renamed & Archived)');

      // 6. Admin Payments reads live DB service names (even when archived) and supports search by DB title
      const escapeRegex = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const adminSearchReq = new NextRequest(
        'http://localhost:3000/api/razorpay/Payments?search=Sound+Bowl'
      );
      const adminRes = await handleGetAdminPayments(adminSearchReq, {
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: userId,
            email: 'admin@example.com',
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
          },
        }),
        connectDb: async () => undefined,
        findMatchingServiceIdentifiers: async (search) => {
          const pattern = new RegExp(escapeRegex(search.trim()), 'i');
          const matches = await ServiceModel.find({ title: pattern })
            .select('_id catalogId')
            .lean<Array<{ _id: unknown; catalogId?: string | null }>>();
          const ids: string[] = [];
          for (const m of matches) {
            ids.push(String(m._id));
            if (m.catalogId) ids.push(m.catalogId);
          }
          return ids;
        },
        fetchPage: async (filter, pagination) => {
          const [payments, totalCount] = await Promise.all([
            PaymentModel.find(filter)
              .sort({ createdAt: -1, _id: -1 })
              .skip(pagination.skip)
              .limit(pagination.limit)
              .select('-__v')
              .lean<AdminPaymentRecord[]>(),
            PaymentModel.countDocuments(filter),
          ]);
          const serviceIds = payments.map((p) => p.itemId?.trim() || '').filter(Boolean);
          const objIds = serviceIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
          const svcs = serviceIds.length
            ? await ServiceModel.find({
                $or: [
                  ...(objIds.length > 0 ? [{ _id: { $in: objIds } }] : []),
                  { catalogId: { $in: serviceIds } },
                ],
              })
                .select('_id catalogId title')
                .lean<Array<{ _id: unknown; catalogId?: string | null; title?: string }>>()
            : [];
          const map = new Map<string, string>();
          for (const s of svcs) {
            if (s.title) {
              map.set(String(s._id), s.title.trim());
              if (s.catalogId) map.set(s.catalogId, s.title.trim());
            }
          }
          return {
            payments: payments.map((p) => {
              const resolvedName =
                (p.itemId && map.get(p.itemId)) ||
                resolveCatalogServiceName(p.itemType, p.itemId);
              return resolvedName ? { ...p, itemName: resolvedName } : p;
            }),
            totalCount,
          };
        },
      });
      assert.equal(adminRes.status, 200);
      const adminJson = await adminRes.json();
      assert.equal(adminJson.payments.length, 1);
      assert.equal(adminJson.payments[0].itemId, customReikiId);
      assert.equal(adminJson.payments[0].itemName, 'Custom Sound Bowl (Renamed & Archived)');

      // Sanity check filter helper directly with dynamic DB IDs
      const built = buildAdminPaymentsMongoFilter(
        { search: 'Sound Bowl', status: 'all' },
        [customReikiId]
      );
      assert.ok(built.$or?.some((clause) => clause.itemId?.$in?.includes(customReikiId)));
    });

    it('runs independent Admin -> DB -> Public dynamic CRUD lifecycle for Reiki, Astrology, and Yoga', async () => {
      const adminDeps: Partial<AdminServicesDependencies> = {
        checkCsrf: () => null,
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: '507f1f77bcf86cd799439011',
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
        fetchSummary: async () => {
          const [totalServices, activeServices] = await Promise.all([
            ServiceModel.countDocuments({}),
            ServiceModel.countDocuments({ isActive: true }),
          ]);
          return {
            totalServices,
            activeServices,
            inactiveServices: Math.max(0, totalServices - activeServices),
          };
        },
        fetchDynamicCategories: async () => [],
        fetchPage: async (filter, pagination) => {
          const [services, totalCount] = await Promise.all([
            ServiceModel.find(filter)
              .sort({ createdAt: -1, _id: -1 })
              .skip(pagination.skip)
              .limit(pagination.limit)
              .select('-__v')
              .lean<IServiceLean[]>(),
            ServiceModel.countDocuments(filter),
          ]);
          return { services, totalCount };
        },
        findById: (id) => ServiceModel.findById(id).select('-__v').lean<IServiceLean | null>(),
        findDuplicateService: async ({ title, category, subcategory, excludeId }) => {
          const query: Record<string, unknown> = {
            title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
            category: new RegExp(`^${escapeRegex(category)}$`, 'i'),
            subcategory: new RegExp(`^${escapeRegex(subcategory)}$`, 'i'),
          };
          if (excludeId && mongoose.Types.ObjectId.isValid(excludeId)) {
            query._id = { $ne: new mongoose.Types.ObjectId(excludeId) };
          }
          return ServiceModel.findOne(query).select('_id').lean<{ _id: unknown } | null>();
        },
        createService: async (data) => {
          const created = await ServiceModel.create(data);
          const obj = created.toObject() as unknown as IServiceLean & { __v?: unknown };
          delete obj.__v;
          return obj;
        },
        updateById: (id, updateFields) =>
          ServiceModel.findByIdAndUpdate(
            id,
            { $set: updateFields },
            { returnDocument: 'after', runValidators: true }
          )
            .select('-__v')
            .lean<IServiceLean | null>(),
        deleteById: (id) =>
          ServiceModel.findByIdAndDelete(id).select('-__v').lean<IServiceLean | null>(),
        hasPaymentReferences: async (id, catalogId) => {
          const keys = [id, ...(catalogId ? [catalogId] : [])];
          const [p, po] = await Promise.all([
            PaymentModel.exists({ itemId: { $in: keys } }),
            PaymentOrderModel.exists({ itemId: { $in: keys } }),
          ]);
          return Boolean(p || po);
        },
      };

      const loadPublic = (cat: 'Reiki' | 'Astrology' | 'Yoga') =>
        getPublicServicesByCategory(cat, {
          connectDb: async () => undefined,
          findActiveByCategory: (c) =>
            ServiceModel.find({ isActive: true, category: c })
              .sort({ sortOrder: 1, createdAt: 1, _id: 1 })
              .select(
                '_id catalogId title category subcategory description duration level features pricingMode price sortOrder isActive createdAt'
              )
              .lean<RawPublicServiceSource[]>(),
        });

      const makeReq = (url: string, method: string, body?: unknown) =>
        new NextRequest(url, {
          method,
          headers: {
            origin: 'http://localhost:3000',
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          },
          ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        });

      // 1. Admin creates one custom service in each category independently
      const reikiCreate = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Dynamic CRUD Reiki Resonance',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Initial Reiki custom description',
          pricingMode: 'fixed',
          price: 5500,
          duration: '60 Mins',
          level: 'Custom',
          features: ['Step One', 'Step Two', 'Step Three'],
          sortOrder: 500,
        }),
        adminDeps
      );
      assert.equal(reikiCreate.status, 201);
      const reikiId = (await reikiCreate.json()).service._id as string;

      const astroCreate = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Dynamic CRUD Astral Transit Review',
          category: 'Astrology',
          subcategory: 'Core Consultations',
          description: 'Initial Astrology custom description',
          pricingMode: 'fixed',
          price: 8500,
          duration: '75 Mins',
          level: 'Deep Dive',
          features: ['Natal Review', 'Dasha Timeline'],
          sortOrder: 500,
        }),
        adminDeps
      );
      assert.equal(astroCreate.status, 201);
      const astroId = (await astroCreate.json()).service._id as string;

      const yogaCreate = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Dynamic CRUD Prana Restoration',
          category: 'Yoga',
          subcategory: 'Core Yoga Classes',
          description: 'Initial Yoga custom description',
          pricingMode: 'contact',
          duration: '60 Mins',
          level: 'Guided',
          features: ['Breath awareness', 'Postural release'],
          sortOrder: 500,
        }),
        adminDeps
      );
      assert.equal(yogaCreate.status, 201);
      const yogaId = (await yogaCreate.json()).service._id as string;

      // Verify Admin GET search & filters locate the custom services across all 3 categories
      const adminListRes = await handleGetAdminServices(
        makeReq('http://localhost:3000/api/services?search=Dynamic+CRUD&status=active', 'GET'),
        adminDeps
      );
      assert.equal(adminListRes.status, 200);
      const adminListJson = await adminListRes.json();
      assert.equal(adminListJson.services.length, 3);

      // Verify each appears ONLY in its own public section & target subcategory
      const [pubR1, pubA1, pubY1] = await Promise.all([
        loadPublic('Reiki'),
        loadPublic('Astrology'),
        loadPublic('Yoga'),
      ]);
      const grpR1 = groupPublicServicesBySubcategory('Reiki', pubR1.services);
      const grpA1 = groupPublicServicesBySubcategory('Astrology', pubA1.services);
      const grpY1 = groupPublicServicesBySubcategory('Yoga', pubY1.services);

      assert.ok(grpR1.get('Healing Services')?.some((s) => s._id === reikiId));
      assert.ok(!pubA1.services.some((s) => s._id === reikiId));
      assert.ok(!pubY1.services.some((s) => s._id === reikiId));

      assert.ok(grpA1.get('Core Consultations')?.some((s) => s._id === astroId));
      assert.ok(!pubR1.services.some((s) => s._id === astroId));
      assert.ok(!pubY1.services.some((s) => s._id === astroId));

      assert.ok(grpY1.get('Core Yoga Classes')?.some((s) => s._id === yogaId));
      assert.ok(!pubR1.services.some((s) => s._id === yogaId));
      assert.ok(!pubA1.services.some((s) => s._id === yogaId));

      // Verify contact Yoga stays contact CTA, and switching to fixed price switches CTA to Buy Now checkout
      const yogaPublicItem = pubY1.services.find((s) => s._id === yogaId)!;
      assert.equal(resolvePublicServiceCtaAction({ ...yogaPublicItem, isActive: true }).kind, 'contact');
      assert.deepEqual(
        resolvePublicServiceCtaAction({
          ...yogaPublicItem,
          isActive: true,
          pricingMode: 'fixed',
          price: 10000,
        }),
        { kind: 'checkout', itemType: 'yoga-service', itemId: yogaId }
      );

      // 2. Edit updates public content + reordered highlights preserve order
      const editReiki = await handleUpdateAdminService(
        makeReq(`http://localhost:3000/api/services/${reikiId}`, 'PATCH', {
          description: 'Updated Reiki resonance description',
          price: 6200,
          features: ['Step Three', 'Step One', 'Edited Second'],
        }),
        reikiId,
        adminDeps
      );
      assert.equal(editReiki.status, 200);

      const pubR2 = await loadPublic('Reiki');
      const editedReikiItem = pubR2.services.find((s) => s._id === reikiId)!;
      assert.equal(editedReikiItem.description, 'Updated Reiki resonance description');
      assert.equal(editedReikiItem.price, 6200);
      assert.deepEqual(editedReikiItem.features, ['Step Three', 'Step One', 'Edited Second']);

      // 3. Archive removes services from public views; Restore returns them to the exact sections
      for (const sid of [reikiId, astroId, yogaId]) {
        const arch = await handleUpdateAdminService(
          makeReq(`http://localhost:3000/api/services/${sid}`, 'PATCH', { isActive: false }),
          sid,
          adminDeps
        );
        assert.equal(arch.status, 200);
      }

      const [pubR3, pubA3, pubY3] = await Promise.all([
        loadPublic('Reiki'),
        loadPublic('Astrology'),
        loadPublic('Yoga'),
      ]);
      assert.ok(!pubR3.services.some((s) => s._id === reikiId));
      assert.ok(!pubA3.services.some((s) => s._id === astroId));
      assert.ok(!pubY3.services.some((s) => s._id === yogaId));

      for (const sid of [reikiId, astroId, yogaId]) {
        const restore = await handleUpdateAdminService(
          makeReq(`http://localhost:3000/api/services/${sid}`, 'PATCH', { isActive: true }),
          sid,
          adminDeps
        );
        assert.equal(restore.status, 200);
      }

      const [pubR4, pubA4, pubY4] = await Promise.all([
        loadPublic('Reiki'),
        loadPublic('Astrology'),
        loadPublic('Yoga'),
      ]);
      assert.ok(groupPublicServicesBySubcategory('Reiki', pubR4.services).get('Healing Services')?.some((s) => s._id === reikiId));
      assert.ok(groupPublicServicesBySubcategory('Astrology', pubA4.services).get('Core Consultations')?.some((s) => s._id === astroId));
      assert.ok(groupPublicServicesBySubcategory('Yoga', pubY4.services).get('Core Yoga Classes')?.some((s) => s._id === yogaId));

      // 4. Reject invalid categories, subcategories (including removed Lifestyle & Merchandise), and prices
      const invalidCat = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Invalid Cat Service',
          category: 'Tarot',
          subcategory: 'Healing Services',
          description: 'Desc',
          pricingMode: 'fixed',
          price: 1000,
        }),
        adminDeps
      );
      assert.equal(invalidCat.status, 400);

      const invalidSub = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Removed Sub Service',
          category: 'Yoga',
          subcategory: 'Lifestyle & Merchandise',
          description: 'Desc',
          pricingMode: 'contact',
        }),
        adminDeps
      );
      assert.equal(invalidSub.status, 400);

      const invalidPrice = await handleCreateAdminService(
        makeReq('http://localhost:3000/api/services', 'POST', {
          title: 'Invalid Price Service',
          category: 'Reiki',
          subcategory: 'Healing Services',
          description: 'Desc',
          pricingMode: 'fixed',
          price: 0,
        }),
        adminDeps
      );
      assert.equal(invalidPrice.status, 400);

      // Clean up temporary custom test rows using handleDeleteAdminService
      for (const sid of [reikiId, astroId, yogaId]) {
        const delRes = await handleDeleteAdminService(
          makeReq(`http://localhost:3000/api/services/${sid}`, 'DELETE'),
          sid,
          adminDeps
        );
        assert.equal(delRes.status, 200);
      }
    });
  }
);
