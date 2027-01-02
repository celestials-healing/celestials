import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';

const TEMP_DB_NAME = `celestials_temp_test_m9_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;

process.env.MONGODB_URI = TEMP_MONGO_URI;
process.env.JWT_SECRET = 'batch4e_mongoose9_test_secret_key_123456';
process.env.ADMIN_EMAIL = 'admin-m9@example.com';

function extractCookieMap(res: Response): Record<string, string> {
  const map: Record<string, string> = {};
  const headerBag = res.headers as unknown as { getSetCookie?: () => string[] };
  const setCookies =
    typeof headerBag.getSetCookie === 'function'
      ? headerBag.getSetCookie()
      : [res.headers.get('set-cookie') || ''].filter(Boolean);

  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0] || '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (val) map[name] = val;
    }
  }
  return map;
}

function makeCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookies?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = { origin: 'http://localhost:3000' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookies && Object.keys(cookies).length > 0) {
    headers.cookie = makeCookieHeader(cookies);
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('Mongoose 9 / MongoDB 7 isolated integration tests', () => {
  let connectToDatabase: typeof import('../lib/mongodb').connectToDatabase;
  let UserModel: typeof import('../models/User').default;
  let SessionModel: typeof import('../models/Session').default;
  let ContactModel: typeof import('../models/Contact').default;
  let ProductModel: typeof import('../models/Product').default;
  let CourseModel: typeof import('../models/Course').default;
  let PaymentOrderModel: typeof import('../models/PaymentOrder').default;
  let isSessionActive: typeof import('../lib/auth').isSessionActive;
  let signupPOST: typeof import('../app/api/auth/signup/route').POST;
  let loginPOST: typeof import('../app/api/auth/login/route').POST;
  let logoutPOST: typeof import('../app/api/auth/logout/route').POST;
  let meGET: typeof import('../app/api/auth/me/route').GET;
  let refreshPOST: typeof import('../app/api/auth/refresh/route').POST;
  let usersGET: typeof import('../app/api/auth/Users/route').GET;
  let contactPOST: typeof import('../app/api/Contact/route').POST;
  let contactGET: typeof import('../app/api/Contact/route').GET;
  let contactByIdGET: typeof import('../app/api/Contact/[id]/route').GET;
  let contactByIdPATCH: typeof import('../app/api/Contact/[id]/route').PATCH;
  let contactByIdDELETE: typeof import('../app/api/Contact/[id]/route').DELETE;
  let productAddPOST: typeof import('../app/api/products/add/route').POST;
  let productsAllGET: typeof import('../app/api/products/all/route').GET;
  let productByIdGET: typeof import('../app/api/products/[id]/route').GET;
  let productByIdDELETE: typeof import('../app/api/products/[id]/route').DELETE;
  let courseAddPOST: typeof import('../app/api/courses/add/route').POST;
  let coursesAllGET: typeof import('../app/api/courses/route').GET;
  let courseByIdGET: typeof import('../app/api/courses/[id]/route').GET;
  let handleCreateRazorpayOrder: typeof import('../lib/razorpay-order').handleCreateRazorpayOrder;

  let userCookies: Record<string, string> = {};
  let userId = '';
  let adminCookies: Record<string, string> = {};

  before(async () => {
    const mongodbMod = await import('../lib/mongodb');
    connectToDatabase = mongodbMod.connectToDatabase;
    await connectToDatabase();

    assert.equal(mongoose.connection.name, TEMP_DB_NAME);
    assert.ok(mongoose.connection.name.startsWith('celestials_temp_test_m9_'));

    UserModel = (await import('../models/User')).default;
    SessionModel = (await import('../models/Session')).default;
    ContactModel = (await import('../models/Contact')).default;
    ProductModel = (await import('../models/Product')).default;
    CourseModel = (await import('../models/Course')).default;
    PaymentOrderModel = (await import('../models/PaymentOrder')).default;

    // models/User.ts currently defines both unique: true and UserSchema.index({ email: 1 }),
    // which raises IndexKeySpecsConflict (code 86) under Mongoose 9 createIndexes().
    // Ensure the unique email index exists on this isolated temp DB without modifying User.ts.
    await UserModel.collection.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
    await UserModel.init().catch((err: { code?: number }) => {
      if (err?.code !== 86) throw err;
    });

    await Promise.all([
      SessionModel.createIndexes(),
      ContactModel.createIndexes(),
      PaymentOrderModel.createIndexes(),
    ]);

    ({ isSessionActive } = await import('../lib/auth'));
    ({ POST: signupPOST } = await import('../app/api/auth/signup/route'));
    ({ POST: loginPOST } = await import('../app/api/auth/login/route'));
    ({ POST: logoutPOST } = await import('../app/api/auth/logout/route'));
    ({ GET: meGET } = await import('../app/api/auth/me/route'));
    ({ POST: refreshPOST } = await import('../app/api/auth/refresh/route'));
    ({ GET: usersGET } = await import('../app/api/auth/Users/route'));
    ({ POST: contactPOST, GET: contactGET } = await import('../app/api/Contact/route'));
    ({
      GET: contactByIdGET,
      PATCH: contactByIdPATCH,
      DELETE: contactByIdDELETE,
    } = await import('../app/api/Contact/[id]/route'));
    ({ POST: productAddPOST } = await import('../app/api/products/add/route'));
    ({ GET: productsAllGET } = await import('../app/api/products/all/route'));
    ({ GET: productByIdGET, DELETE: productByIdDELETE } = await import('../app/api/products/[id]/route'));
    ({ POST: courseAddPOST } = await import('../app/api/courses/add/route'));
    ({ GET: coursesAllGET } = await import('../app/api/courses/route'));
    ({ GET: courseByIdGET } = await import('../app/api/courses/[id]/route'));
    ({ handleCreateRazorpayOrder } = await import('../lib/razorpay-order'));
  });

  after(async () => {
    if (mongoose.connection.readyState !== 0) {
      assert.equal(mongoose.connection.name, TEMP_DB_NAME);
      assert.ok(mongoose.connection.name.startsWith('celestials_temp_test_m9_'));
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  describe('Authentication, sessions, rotation, and admin authorization', () => {
    it('supports signup, rejects duplicate email with 409, and handles E11000 cause wrapping', async () => {
      const signupRes = await signupPOST(
        jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Test',
          lastName: 'User',
          email: 'user-m9@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
          agreeToTerms: true,
          subscribeNewsletter: true,
        })
      );
      assert.equal(signupRes.status, 202);
      const signupJson = await signupRes.json();
      assert.equal(signupJson.success, true);
      assert.equal(signupJson.requiresVerification, true);
      assert.equal(signupJson.user, undefined);
      assert.equal(signupJson.token, undefined);
      const createdUser = await UserModel.findOne({ email: 'user-m9@example.com' });
      assert.ok(createdUser);
      assert.equal(createdUser.isVerified, false);
      userId = String(createdUser._id);
      const signupCookies = extractCookieMap(signupRes);
      assert.equal(signupCookies['auth-token'], undefined);
      assert.equal(signupCookies['refresh-token'], undefined);

      // Unverified signup cannot log in until email verification completes
      const unverifiedLoginRes = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'user-m9@example.com',
          password: 'Password123!',
        })
      );
      assert.equal(unverifiedLoginRes.status, 403);

      // Simulate verifying email before establishing Session 1
      await UserModel.updateOne(
        { _id: userId },
        {
          $set: { isVerified: true },
          $unset: { requiresEmailVerification: 1, verificationTokenHash: 1, verificationTokenExpiresAt: 1 },
        }
      );
      const session1LoginRes = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'user-m9@example.com',
          password: 'Password123!',
        })
      );
      assert.equal(session1LoginRes.status, 200);
      userCookies = extractCookieMap(session1LoginRes);
      assert.ok(userCookies['auth-token']);
      assert.ok(userCookies['refresh-token']);

      const dupRes = await signupPOST(
        jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Dup',
          lastName: 'User',
          email: 'user-m9@example.com',
          password: 'Password123!',
          confirmPassword: 'Password123!',
          agreeToTerms: true,
        })
      );
      assert.equal(dupRes.status, 202);
      assert.deepEqual(await dupRes.json(), signupJson);

      // Simulate race where findOne returned null before unique index save threw E11000 (wrapped in cause)
      const origFindOne = UserModel.findOne.bind(UserModel);
      const origSave = UserModel.prototype.save;
      UserModel.findOne = (() => Promise.resolve(null)) as typeof UserModel.findOne;
      UserModel.prototype.save = async function () {
        throw Object.assign(new Error('Wrapped duplicate'), {
          cause: { code: 11000 },
        });
      };
      try {
        const raceRes = await signupPOST(
          jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
            firstName: 'Race',
            lastName: 'User',
            email: 'race-m9@example.com',
            password: 'Password123!',
            confirmPassword: 'Password123!',
            agreeToTerms: true,
          })
        );
        assert.equal(raceRes.status, 202);
        assert.deepEqual(await raceRes.json(), signupJson);
      } finally {
        UserModel.findOne = origFindOne;
        UserModel.prototype.save = origSave;
      }
    });

    it('supports login + user save, independent sessions, expiry check, and admin authorization', async () => {
      // Create admin user via signup, verify, and log in
      const adminSignupRes = await signupPOST(
        jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
          firstName: 'Admin',
          lastName: 'User',
          email: 'admin-m9@example.com',
          password: 'AdminPassword123!',
          confirmPassword: 'AdminPassword123!',
          agreeToTerms: true,
        })
      );
      assert.equal(adminSignupRes.status, 202);
      const adminLoginRes = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'admin-m9@example.com',
          password: 'AdminPassword123!',
        })
      );
      assert.equal(adminLoginRes.status, 200);
      adminCookies = extractCookieMap(adminLoginRes);

      // Login second independent session for normal user
      const badLogin = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'user-m9@example.com',
          password: 'WrongPassword!',
        })
      );
      assert.equal(badLogin.status, 401);

      const loginRes = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'user-m9@example.com',
          password: 'Password123!',
          rememberMe: true,
        })
      );
      assert.equal(loginRes.status, 200);
      const session2Cookies = extractCookieMap(loginRes);
      assert.ok(session2Cookies['auth-token']);
      assert.ok(session2Cookies['refresh-token']);

      // /api/auth/me returns authenticated user details
      const meRes = await meGET(
        jsonReq('http://localhost:3000/api/auth/me', 'GET', undefined, session2Cookies)
      );
      assert.equal(meRes.status, 200);
      const meJson = await meRes.json();
      assert.equal(meJson.user.isAdmin, false);

      // Admin authorization on /api/auth/Users
      const anonUsers = await usersGET(jsonReq('http://localhost:3000/api/auth/Users', 'GET'));
      assert.equal(anonUsers.status, 401);
      const nonAdminUsers = await usersGET(
        jsonReq('http://localhost:3000/api/auth/Users', 'GET', undefined, userCookies)
      );
      assert.equal(nonAdminUsers.status, 403);
      const adminUsers = await usersGET(
        jsonReq('http://localhost:3000/api/auth/Users', 'GET', undefined, adminCookies)
      );
      assert.equal(adminUsers.status, 200);
      const usersJson = await adminUsers.json();
      assert.equal(usersJson.users.length, 2);
      assert.equal(usersJson.users[0].password, undefined);

      // Expired session check
      await SessionModel.create({
        sessionId: 'expired-session-id-m9',
        userId,
        refreshJtiHash: 'expired-jti-hash',
        revokedAt: null,
        expiresAt: new Date(Date.now() - 60_000),
      });
      assert.equal(await isSessionActive('expired-session-id-m9', userId), false);

      // Logout session2 revokes only session2, preserving userCookies (session1)
      const logoutRes = await logoutPOST(
        jsonReq('http://localhost:3000/api/auth/logout', 'POST', undefined, session2Cookies)
      );
      assert.equal(logoutRes.status, 200);

      const revokedMe = await meGET(
        jsonReq('http://localhost:3000/api/auth/me', 'GET', undefined, session2Cookies)
      );
      assert.equal(revokedMe.status, 401);

      const stillActiveMe = await meGET(
        jsonReq('http://localhost:3000/api/auth/me', 'GET', undefined, userCookies)
      );
      assert.equal(stillActiveMe.status, 200);
    });

    it('rotates single-use refresh tokens, blocks concurrent reuse, and revokes on replay', async () => {
      // Concurrent refresh with same initial refresh token: exactly 1 succeeds, 1 fails
      const [r1, r2] = await Promise.all([
        refreshPOST(
          jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
            'refresh-token': userCookies['refresh-token'],
          })
        ),
        refreshPOST(
          jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
            'refresh-token': userCookies['refresh-token'],
          })
        ),
      ]);

      const statuses = [r1.status, r2.status].sort();
      assert.deepEqual(statuses, [200, 401]);

      const winnerRes = r1.status === 200 ? r1 : r2;
      const rotatedCookies = extractCookieMap(winnerRes);
      assert.ok(rotatedCookies['refresh-token']);
      assert.notEqual(rotatedCookies['refresh-token'], userCookies['refresh-token']);

      // Replaying an already-rotated token revokes the entire session
      const replayRes = await refreshPOST(
        jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
          'refresh-token': userCookies['refresh-token'],
        })
      );
      assert.equal(replayRes.status, 401);

      const afterReplayRefresh = await refreshPOST(
        jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
          'refresh-token': rotatedCookies['refresh-token'],
        })
      );
      assert.equal(afterReplayRefresh.status, 401);

      // Re-login a fresh active normal-user session for subsequent RBAC checks
      const reloginRes = await loginPOST(
        jsonReq('http://localhost:3000/api/auth/login', 'POST', {
          email: 'user-m9@example.com',
          password: 'Password123!',
          rememberMe: false,
        })
      );
      assert.equal(reloginRes.status, 200);
      userCookies = extractCookieMap(reloginRes);
    });
  });

  describe('Contact enquiries CRUD, validation, filtering, and admin authorization', () => {
    it('creates public enquiry, lists/filters/counts, updates with returnDocument after, and deletes', async () => {
      const invalidContact = await contactPOST(
        jsonReq('http://localhost:3000/api/Contact', 'POST', {
          name: 'A',
          email: 'bad-email',
          message: 'short',
        })
      );
      assert.equal(invalidContact.status, 400);

      const createRes = await contactPOST(
        jsonReq('http://localhost:3000/api/Contact', 'POST', {
          name: 'Seeker Name',
          email: 'seeker@example.com',
          message: 'Hello, I would like information about healing sessions.',
          approved: true,
          status: 'replied',
        })
      );
      assert.equal(createRes.status, 201);
      const createdJson = await createRes.json();
      assert.equal(createdJson.email, undefined);

      const stored = await ContactModel.findOne({ email: 'seeker@example.com' }).lean();
      assert.ok(stored);
      assert.equal(stored.approved, false);
      assert.equal(stored.status, 'new');
      const contactId = String(stored._id);

      // Admin gating + list/filter/count
      assert.equal((await contactGET(jsonReq('http://localhost:3000/api/Contact', 'GET'))).status, 401);
      assert.equal(
        (await contactGET(jsonReq('http://localhost:3000/api/Contact', 'GET', undefined, userCookies)))
          .status,
        403
      );

      const listRes = await contactGET(
        jsonReq(
          'http://localhost:3000/api/Contact?status=new&approved=false&page=1&limit=10',
          'GET',
          undefined,
          adminCookies
        )
      );
      assert.equal(listRes.status, 200);
      const listJson = await listRes.json();
      assert.equal(listJson.pagination.totalCount, 1);
      assert.equal(listJson.data[0].__v, undefined);

      // Invalid filter & ID
      assert.equal(
        (
          await contactGET(
            jsonReq('http://localhost:3000/api/Contact?status=invalid', 'GET', undefined, adminCookies)
          )
        ).status,
        400
      );
      assert.equal(
        (
          await contactByIdGET(
            jsonReq('http://localhost:3000/api/Contact/not-an-id', 'GET', undefined, adminCookies),
            { params: Promise.resolve({ id: 'not-an-id' }) }
          )
        ).status,
        400
      );

      // Admin GET, PATCH, DELETE by ID
      const getOneRes = await contactByIdGET(
        jsonReq(`http://localhost:3000/api/Contact/${contactId}`, 'GET', undefined, adminCookies),
        { params: Promise.resolve({ id: contactId }) }
      );
      assert.equal(getOneRes.status, 200);

      const patchRes = await contactByIdPATCH(
        jsonReq(
          `http://localhost:3000/api/Contact/${contactId}`,
          'PATCH',
          { approved: true, status: 'read' },
          adminCookies
        ),
        { params: Promise.resolve({ id: contactId }) }
      );
      assert.equal(patchRes.status, 200);
      const patchJson = await patchRes.json();
      assert.equal(patchJson.data.approved, true);
      assert.equal(patchJson.data.status, 'read');

      const delRes = await contactByIdDELETE(
        jsonReq(`http://localhost:3000/api/Contact/${contactId}`, 'DELETE', undefined, adminCookies),
        { params: Promise.resolve({ id: contactId }) }
      );
      assert.equal(delRes.status, 200);
      assert.equal(await ContactModel.findById(contactId), null);
    });
  });

  describe('Products, courses, and checkout order integration', () => {
    it('creates, lists, fetches, prices, creates Razorpay order, and deletes product/course records', async () => {
      // Product add (admin-only, no images so Cloudinary upload is not called)
      assert.equal(
        (
          await productAddPOST(
            jsonReq('http://localhost:3000/api/products/add', 'POST', { name: 'Unauthorized', price: 100 })
          )
        ).status,
        401
      );

      const addProdRes = await productAddPOST(
        jsonReq(
          'http://localhost:3000/api/products/add',
          'POST',
          {
            name: 'Amethyst Pendant',
            description: 'Natural crystal',
            onSale: 'Yes',
            price: 1200,
            priceDrop: 899,
            fields: ['healing'],
          },
          adminCookies
        )
      );
      assert.equal(addProdRes.status, 201);
      const addProdJson = await addProdRes.json();
      const prodId = String(addProdJson.product._id);

      const allProdsRes = await productsAllGET(
        jsonReq('http://localhost:3000/api/products/all', 'GET')
      );
      assert.equal(allProdsRes.status, 200);
      const allProdsJson = await allProdsRes.json();
      assert.equal(allProdsJson.products.length, 1);

      const oneProdRes = await productByIdGET(
        jsonReq(`http://localhost:3000/api/products/${prodId}`, 'GET')
      );
      assert.equal(oneProdRes.status, 200);
      const oneProdJson = await oneProdRes.json();
      assert.equal(oneProdJson.product.priceDrop, 899);

      // Course add + list + get
      const addCourseRes = await courseAddPOST(
        jsonReq(
          'http://localhost:3000/api/courses/add',
          'POST',
          {
            title: 'Reiki Level 1',
            description: 'Foundational attunement course',
            bulletPoints: ['Module 1'],
            originalPrice: 5000,
            discountedPrice: 3500,
            fields: ['reiki'],
          },
          adminCookies
        )
      );
      assert.equal(addCourseRes.status, 201);
      const addCourseJson = await addCourseRes.json();
      const courseId = String(addCourseJson.course._id);

      const allCoursesRes = await coursesAllGET(
        jsonReq('http://localhost:3000/api/courses', 'GET')
      );
      assert.equal(allCoursesRes.status, 200);
      const allCoursesJson = await allCoursesRes.json();
      assert.equal(allCoursesJson.courses.length, 1);

      const oneCourseRes = await courseByIdGET(
        jsonReq(`http://localhost:3000/api/courses/${courseId}`, 'GET')
      );
      assert.equal(oneCourseRes.status, 200);
      const oneCourseJson = await oneCourseRes.json();
      assert.equal(oneCourseJson.course.discountedPrice, 3500);

      // Checkout order creation resolves live DB Product using authoritative priceDrop (899 INR = 89900 paise)
      let gatewayCapturedAmount = 0;
      const orderRes = await handleCreateRazorpayOrder(
        jsonReq(
          'http://localhost:3000/api/razorpay/order',
          'POST',
          { itemType: 'product', itemId: prodId },
          adminCookies
        ),
        {
          createGatewayOrder: async (options) => {
            gatewayCapturedAmount = options.amount;
            return {
              id: 'order_m9_product_1',
              amount: options.amount,
              currency: 'INR',
              notes: options.notes,
            };
          },
          getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: 'rzp_test_secret' }),
        }
      );
      assert.equal(orderRes.status, 200);
      assert.equal(gatewayCapturedAmount, 89900);
      const savedOrder = await PaymentOrderModel.findOne({ orderId: 'order_m9_product_1' }).lean();
      assert.ok(savedOrder);
      assert.equal(savedOrder.amountPaise, 89900);

      // Non-admin cannot delete product; admin delete of PaymentOrder-referenced product returns 409
      assert.equal(
        (
          await productByIdDELETE(
            jsonReq(`http://localhost:3000/api/products/${prodId}`, 'DELETE', undefined, userCookies)
          )
        ).status,
        403
      );
      const delProdRes = await productByIdDELETE(
        jsonReq(`http://localhost:3000/api/products/${prodId}`, 'DELETE', undefined, adminCookies)
      );
      assert.equal(delProdRes.status, 409);
      const delProdJson = await delProdRes.json();
      assert.equal(delProdJson.success, false);
      assert.equal(delProdJson.code, 'ITEM_REFERENCED_BY_PAYMENTS');
      assert.ok(await ProductModel.findById(prodId));
      assert.ok(await CourseModel.findById(courseId));
    });

    it('deletes an unreferenced product successfully with HTTP 200', async () => {
      const addUnrefRes = await productAddPOST(
        jsonReq(
          'http://localhost:3000/api/products/add',
          'POST',
          {
            name: 'Unreferenced Quartz Candle',
            description: 'Temporary test product without payment references',
            onSale: 'No',
            price: 650,
            fields: ['healing'],
          },
          adminCookies
        )
      );
      assert.equal(addUnrefRes.status, 201);
      const addUnrefJson = await addUnrefRes.json();
      const unrefProdId = String(addUnrefJson.product._id);

      assert.equal(
        (
          await productByIdDELETE(
            jsonReq(`http://localhost:3000/api/products/${unrefProdId}`, 'DELETE', undefined, userCookies)
          )
        ).status,
        403
      );

      const delUnrefRes = await productByIdDELETE(
        jsonReq(`http://localhost:3000/api/products/${unrefProdId}`, 'DELETE', undefined, adminCookies)
      );
      assert.equal(delUnrefRes.status, 200);
      const delUnrefJson = await delUnrefRes.json();
      assert.equal(delUnrefJson.success, true);
      assert.equal(delUnrefJson.deletedId, unrefProdId);
      assert.equal(await ProductModel.findById(unrefProdId), null);
    });
  });
});
