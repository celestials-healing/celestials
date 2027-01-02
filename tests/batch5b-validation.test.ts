import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { NextRequest } from 'next/server';

const TEMP_DB_NAME = `celestials_temp_test_b5b_${process.pid}_${Date.now()}`;
const TEMP_MONGO_URI = `mongodb://127.0.0.1:27017/${TEMP_DB_NAME}`;

process.env.MONGODB_URI = TEMP_MONGO_URI;
process.env.JWT_SECRET = 'batch5b_validation_test_secret_key_12345';
process.env.ADMIN_EMAIL = 'admin-b5b@example.com';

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

function jsonReq(
  url: string,
  method: string,
  body?: unknown,
  cookies?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = { origin: 'http://localhost:3000' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (cookies && Object.keys(cookies).length > 0) {
    headers.cookie = Object.entries(cookies)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
  return new NextRequest(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function rawReq(
  url: string,
  method: string,
  rawBody: string,
  cookies?: Record<string, string>
): NextRequest {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    origin: 'http://localhost:3000',
  };
  if (cookies && Object.keys(cookies).length > 0) {
    headers.cookie = Object.entries(cookies)
      .filter(([, v]) => Boolean(v))
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
  return new NextRequest(url, {
    method,
    headers,
    body: rawBody,
  });
}

describe('Batch 5B authentication hardening & API input validation', () => {
  let UserModel: typeof import('../models/User').default;
  let SessionModel: typeof import('../models/Session').default;
  let PaymentModel: typeof import('../models/Payment').default;
  let hashPassword: typeof import('../lib/auth').hashPassword;
  let signupPOST: typeof import('../app/api/auth/signup/route').POST;
  let loginPOST: typeof import('../app/api/auth/login/route').POST;
  let refreshPOST: typeof import('../app/api/auth/refresh/route').POST;
  let usersGET: typeof import('../app/api/auth/Users/route').GET;
  let productAddPOST: typeof import('../app/api/products/add/route').POST;
  let productsAllGET: typeof import('../app/api/products/all/route').GET;
  let productByIdGET: typeof import('../app/api/products/[id]/route').GET;
  let courseAddPOST: typeof import('../app/api/courses/add/route').POST;
  let coursesAllGET: typeof import('../app/api/courses/route').GET;
  let courseByIdGET: typeof import('../app/api/courses/[id]/route').GET;
  let paymentsGET: typeof import('../app/api/razorpay/Payments/route').GET;

  let normalUserCookies: Record<string, string> = {};
  let adminCookies: Record<string, string> = {};

  before(async () => {
    const { connectToDatabase } = await import('../lib/mongodb');
    await connectToDatabase();

    assert.equal(mongoose.connection.name, TEMP_DB_NAME);
    assert.ok(mongoose.connection.name.startsWith('celestials_temp_test_b5b_'));

    UserModel = (await import('../models/User')).default;
    SessionModel = (await import('../models/Session')).default;
    PaymentModel = (await import('../models/Payment')).default;

    await UserModel.collection.createIndex({ email: 1 }, { unique: true, name: 'email_1' });
    await UserModel.init().catch((err: { code?: number }) => {
      if (err?.code !== 86) throw err;
    });
    await Promise.all([SessionModel.createIndexes(), PaymentModel.createIndexes()]);

    ({ hashPassword } = await import('../lib/auth'));
    ({ POST: signupPOST } = await import('../app/api/auth/signup/route'));
    ({ POST: loginPOST } = await import('../app/api/auth/login/route'));
    ({ POST: refreshPOST } = await import('../app/api/auth/refresh/route'));
    ({ GET: usersGET } = await import('../app/api/auth/Users/route'));
    ({ POST: productAddPOST } = await import('../app/api/products/add/route'));
    ({ GET: productsAllGET } = await import('../app/api/products/all/route'));
    ({ GET: productByIdGET } = await import('../app/api/products/[id]/route'));
    ({ POST: courseAddPOST } = await import('../app/api/courses/add/route'));
    ({ GET: coursesAllGET } = await import('../app/api/courses/route'));
    ({ GET: courseByIdGET } = await import('../app/api/courses/[id]/route'));
    ({ GET: paymentsGET } = await import('../app/api/razorpay/Payments/route'));

    const userSignup = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Regular',
        lastName: 'Member',
        email: 'member-b5b@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        agreeToTerms: true,
        subscribeNewsletter: false,
      })
    );
    assert.equal(userSignup.status, 202);

    const adminSignup = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Admin',
        lastName: 'Owner',
        email: 'admin-b5b@example.com',
        password: 'AdminPassword123!',
        confirmPassword: 'AdminPassword123!',
        agreeToTerms: true,
        subscribeNewsletter: false,
      })
    );
    assert.equal(adminSignup.status, 202);

    await UserModel.updateMany(
      { email: { $in: ['member-b5b@example.com', 'admin-b5b@example.com'] } },
      {
        $set: { isVerified: true },
        $unset: { requiresEmailVerification: 1, verificationTokenHash: 1, verificationTokenExpiresAt: 1 },
      }
    );

    const userLogin = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: 'member-b5b@example.com',
        password: 'Password123!',
      })
    );
    assert.equal(userLogin.status, 200);
    normalUserCookies = extractCookieMap(userLogin);

    const adminLogin = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: 'admin-b5b@example.com',
        password: 'AdminPassword123!',
      })
    );
    assert.equal(adminLogin.status, 200);
    adminCookies = extractCookieMap(adminLogin);
  });

  after(async () => {
    if (mongoose.connection.readyState !== 0) {
      assert.equal(mongoose.connection.name, TEMP_DB_NAME);
      assert.ok(mongoose.connection.name.startsWith('celestials_temp_test_b5b_'));
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
  });

  it('prevents login enumeration, handles malformed JSON with 400, and preserves >72-byte legacy passwords', async () => {
    const badJsonLogin = await loginPOST(
      rawReq('http://localhost:3000/api/auth/login', 'POST', '{not valid json')
    );
    assert.equal(badJsonLogin.status, 400);

    const arrayBodyLogin = await loginPOST(
      rawReq('http://localhost:3000/api/auth/login', 'POST', '[]')
    );
    assert.equal(arrayBodyLogin.status, 400);

    const invalidTypesLogin = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: { $ne: '' },
        password: 123456,
        rememberMe: 'yes',
      })
    );
    assert.equal(invalidTypesLogin.status, 400);

    const unknownEmailRes = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: 'nobody-b5b@example.com',
        password: 'Password123!',
        rememberMe: false,
      })
    );
    const wrongPassRes = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: 'member-b5b@example.com',
        password: 'WrongPassword999!',
        rememberMe: false,
      })
    );

    assert.equal(unknownEmailRes.status, 401);
    assert.equal(wrongPassRes.status, 401);
    assert.deepEqual(await unknownEmailRes.json(), await wrongPassRes.json());

    // Pre-existing user with an 80-byte password must still be able to log in
    const legacyLongPassword = `Ab1${'x'.repeat(77)}`;
    await UserModel.create({
      firstName: 'Legacy',
      lastName: 'User',
      email: 'legacy-long@example.com',
      password: await hashPassword(legacyLongPassword),
      subscribeNewsletter: false,
    });
    const legacyLogin = await loginPOST(
      jsonReq('http://localhost:3000/api/auth/login', 'POST', {
        email: 'legacy-long@example.com',
        password: legacyLongPassword,
        rememberMe: false,
      })
    );
    assert.equal(legacyLogin.status, 200);
  });

  it('rejects malformed signup JSON/types and enforces 72-byte UTF-8 password boundary', async () => {
    const badJsonSignup = await signupPOST(
      rawReq('http://localhost:3000/api/auth/signup', 'POST', '{"firstName":')
    );
    assert.equal(badJsonSignup.status, 400);

    const invalidTypeSignup = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 123,
        lastName: 'Tester',
        email: 'bad-type@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        subscribeNewsletter: 'true',
      })
    );
    assert.equal(invalidTypeSignup.status, 400);

    // 73 ASCII bytes -> rejected
    const tooLongAscii = `Ab1${'a'.repeat(70)}`;
    const asciiOverRes = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Too',
        lastName: 'Long',
        email: 'long-ascii@example.com',
        password: tooLongAscii,
        confirmPassword: tooLongAscii,
        subscribeNewsletter: false,
      })
    );
    assert.equal(asciiOverRes.status, 400);

    // Multi-byte UTF-8 string under 72 chars but over 72 UTF-8 bytes -> rejected
    const multiBytePassword = `Ab1${'€'.repeat(24)}`; // 3 + 72 = 75 UTF-8 bytes, .length = 27
    const utf8OverRes = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Multi',
        lastName: 'Byte',
        email: 'long-utf8@example.com',
        password: multiBytePassword,
        confirmPassword: multiBytePassword,
        subscribeNewsletter: false,
      })
    );
    assert.equal(utf8OverRes.status, 400);

    // Exactly 72 bytes -> accepted
    const exact72Password = `Ab1${'a'.repeat(69)}`;
    const exact72Res = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Exact',
        lastName: 'Limit',
        email: 'exact72@example.com',
        password: exact72Password,
        confirmPassword: exact72Password,
        agreeToTerms: true,
        subscribeNewsletter: false,
      })
    );
    assert.equal(exact72Res.status, 202);
  });

  it('returns 401 on refresh when the associated user was deleted while preserving rotation checks', async () => {
    const tempSignup = await signupPOST(
      jsonReq('http://localhost:3000/api/auth/signup', 'POST', {
        firstName: 'Ephemeral',
        lastName: 'User',
        email: 'deleted-refresh@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
        agreeToTerms: true,
        subscribeNewsletter: false,
      })
    );
    assert.equal(tempSignup.status, 202);
    const createdTempUser = await UserModel.findOne({ email: 'deleted-refresh@example.com' });
    assert.ok(createdTempUser);
    const tempCookies = extractCookieMap(tempSignup);

    await UserModel.findByIdAndDelete(createdTempUser._id);

    const refreshRes = await refreshPOST(
      jsonReq('http://localhost:3000/api/auth/refresh', 'POST', undefined, {
        'refresh-token': tempCookies['refresh-token'],
      })
    );
    assert.equal(refreshRes.status, 401);
  });

  it('validates product and course IDs before DB queries and validates creation payloads', async () => {
    // Public ID checks: malformed -> 400, valid missing -> 404
    const badProdId = await productByIdGET(
      jsonReq('http://localhost:3000/api/products/invalid-object-id', 'GET')
    );
    assert.equal(badProdId.status, 400);

    const badCourseId = await courseByIdGET(
      jsonReq('http://localhost:3000/api/courses/invalid-object-id', 'GET')
    );
    assert.equal(badCourseId.status, 400);

    const missingProd = await productByIdGET(
      jsonReq('http://localhost:3000/api/products/507f1f77bcf86cd799439099', 'GET')
    );
    assert.equal(missingProd.status, 404);

    const missingCourse = await courseByIdGET(
      jsonReq('http://localhost:3000/api/courses/507f1f77bcf86cd799439099', 'GET')
    );
    assert.equal(missingCourse.status, 404);

    // Non-admin rejected on creation
    assert.equal(
      (
        await productAddPOST(
          jsonReq(
            'http://localhost:3000/api/products/add',
            'POST',
            { name: 'Stone', price: 100 },
            normalUserCookies
          )
        )
      ).status,
      403
    );
    assert.equal(
      (
        await courseAddPOST(
          jsonReq(
            'http://localhost:3000/api/courses/add',
            'POST',
            { title: 'Course', description: 'Desc', originalPrice: 100, discountedPrice: 50 },
            normalUserCookies
          )
        )
      ).status,
      403
    );

    // Invalid product payloads -> 400
    for (const payload of [
      { name: 'Zero Price', price: 0, onSale: 'No' },
      { name: 'Negative Price', price: -50, onSale: 'No' },
      { name: 'Bad Sale Flag', price: 100, onSale: 'Maybe' },
      { name: 'Sale Price Higher Than Regular', price: 500, onSale: 'Yes', priceDrop: 600 },
      { name: 'Sale Zero Drop', price: 500, onSale: 'Yes', priceDrop: 0 },
      { name: 'Too Many Images', price: 500, onSale: 'No', images: new Array(11).fill('img') },
    ]) {
      const res = await productAddPOST(
        jsonReq('http://localhost:3000/api/products/add', 'POST', payload, adminCookies)
      );
      assert.equal(res.status, 400);
    }

    // Invalid course payloads -> 400
    for (const payload of [
      { title: 'A', description: 'Valid description', originalPrice: 500, discountedPrice: 400 },
      { title: 'Course Zero', description: 'Valid description', originalPrice: 0, discountedPrice: 0 },
      { title: 'Course Disc > Orig', description: 'Valid description', originalPrice: 500, discountedPrice: 700 },
      { title: 'Course Too Many Imgs', description: 'Valid description', originalPrice: 500, discountedPrice: 300, images: new Array(11).fill('img') },
    ]) {
      const res = await courseAddPOST(
        jsonReq('http://localhost:3000/api/courses/add', 'POST', payload, adminCookies)
      );
      assert.equal(res.status, 400);
    }

    // Valid product (onSale No, priceDrop 0) and valid course with string prices (matching Admin UI) succeed
    const okProduct = await productAddPOST(
      jsonReq(
        'http://localhost:3000/api/products/add',
        'POST',
        { name: 'Rose Quartz', description: 'Polished stone', onSale: 'No', price: 750, priceDrop: 0 },
        adminCookies
      )
    );
    assert.equal(okProduct.status, 201);
    const okProdJson = await okProduct.json();
    assert.equal(okProdJson.product.__v, undefined);

    const okCourse = await courseAddPOST(
      jsonReq(
        'http://localhost:3000/api/courses/add',
        'POST',
        {
          title: 'Astrology Mastery',
          description: 'Complete foundational chart reading course',
          bulletPoints: ['Charts', ''],
          originalPrice: '5000',
          discountedPrice: '3500',
          fields: ['Astrology'],
        },
        adminCookies
      )
    );
    assert.equal(okCourse.status, 201);
    const okCourseJson = await okCourse.json();
    assert.equal(okCourseJson.course.originalPrice, 5000);
    assert.equal(okCourseJson.course.discountedPrice, 3500);
    assert.deepEqual(okCourseJson.course.bulletPoints, ['Charts']);
    assert.equal(okCourseJson.course.__v, undefined);
  });

  it('enforces bounded pagination (max 100) and rejects invalid query params on Users, Payments, Products, and Courses', async () => {
    await PaymentModel.create({
      orderId: 'order_b5b_1',
      paymentId: 'pay_b5b_1',
      amount: 750,
      userEmail: 'member-b5b@example.com',
      userName: 'Regular Member',
      status: 'SUCCESS',
    });

    // Invalid pagination params rejected with 400
    for (const [handler, path, cookies] of [
      [usersGET, '/api/auth/Users', adminCookies],
      [paymentsGET, '/api/razorpay/Payments', adminCookies],
      [productsAllGET, '/api/products/all', undefined],
      [coursesAllGET, '/api/courses', undefined],
    ] as const) {
      const badPage = await handler(
        jsonReq(`http://localhost:3000${path}?page=0`, 'GET', undefined, cookies)
      );
      assert.equal(badPage.status, 400);

      const badLimit = await handler(
        jsonReq(`http://localhost:3000${path}?limit=abc`, 'GET', undefined, cookies)
      );
      assert.equal(badLimit.status, 400);

      // Over-100 limit safely capped at 100
      const overCap = await handler(
        jsonReq(`http://localhost:3000${path}?page=1&limit=500`, 'GET', undefined, cookies)
      );
      assert.equal(overCap.status, 200);
      const overCapJson = await overCap.json();
      assert.equal(overCapJson.pagination.limit, 100);
    }

    // Admin gating preserved on Users and Payments
    assert.equal(
      (await usersGET(jsonReq('http://localhost:3000/api/auth/Users', 'GET', undefined, normalUserCookies)))
        .status,
      403
    );
    assert.equal(
      (
        await paymentsGET(
          jsonReq('http://localhost:3000/api/razorpay/Payments', 'GET', undefined, normalUserCookies)
        )
      ).status,
      403
    );
  });
});
