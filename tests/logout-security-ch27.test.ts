import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';

const ROOT = process.cwd();

describe('CH-27 Secure Logout, Admin Identity & Home Redirect', () => {
  it('redirects both admin and customer logouts to / without redirecting to /login', () => {
    const navbar = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'navbar.tsx'),
      'utf8'
    );
    const logoutConfirmBlock = navbar.slice(
      navbar.indexOf('const handleConfirmLogout'),
      navbar.indexOf('const closeMobileMenu')
    );

    assert.match(logoutConfirmBlock, /window\.location\.replace\('\/'\)/);
    assert.doesNotMatch(logoutConfirmBlock, /\/login/);
  });

  it('prevents stale bfcache/Back-button restoration and client cache leakage on /admin and /api/auth/me', () => {
    const identityCtx = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', '_components', 'AdminIdentityContext.tsx'),
      'utf8'
    );
    const adminLayout = fs.readFileSync(
      path.join(ROOT, 'app', 'admin', 'layout.tsx'),
      'utf8'
    );
    const apiClientSource = fs.readFileSync(
      path.join(ROOT, 'lib', 'api-client.ts'),
      'utf8'
    );

    assert.match(identityCtx, /addEventListener\(["']pageshow["']/);
    assert.match(identityCtx, /event\.persisted/);
    assert.match(identityCtx, /window\.location\.reload\(\)/);
    assert.match(identityCtx, /restoredFromCache\s*\|\|\s*sessionLost/);
    assert.match(identityCtx, /return\s+null;/);

    assert.match(adminLayout, /export const dynamic = ['"]force-dynamic['"]/);
    assert.match(adminLayout, /requireAdminFromCookies\(\)/);

    assert.match(
      apiClientSource,
      /getCurrentUser[\s\S]*request<User>\('\/auth\/me',\s*\{\s*cache:\s*'no-store'\s*\}/
    );
  });

  it('clears auth cookies on POST /api/auth/logout and preserves ADMIN_EMAIL identity rules', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origAdminEmail = process.env.ADMIN_EMAIL;
    const origMongoUri = process.env.MONGODB_URI;

    process.env.JWT_SECRET = 'ch27_logout_test_jwt_secret_value_12345';
    process.env.ADMIN_EMAIL = 'admin-ch27@example.com';
    process.env.MONGODB_URI =
      process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/never_connects_mock';

    try {
      const { POST: logoutPOST } = await import('../app/api/auth/logout/route');
      const { isAdminEmail, generateTokens, generateSessionId, verifyToken } = await import(
        '../lib/auth'
      );

      // Admin logout clears cookies cleanly without modifying ADMIN_EMAIL
      const req = new NextRequest('http://localhost:3000/api/auth/logout', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      });
      const res = await logoutPOST(req);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);

      const headerBag = res.headers as unknown as { getSetCookie?: () => string[] };
      const cookies =
        typeof headerBag.getSetCookie === 'function'
          ? headerBag.getSetCookie()
          : [res.headers.get('set-cookie') || ''].filter(Boolean);
      const cookieHeader = cookies.join('\n');
      assert.match(cookieHeader, /auth-token=;\s*.*Max-Age=0/i);
      assert.match(cookieHeader, /refresh-token=;\s*.*Max-Age=0/i);

      // ADMIN_EMAIL recognition remains intact after logout for subsequent re-login
      assert.equal(isAdminEmail('admin-ch27@example.com'), true);
      assert.equal(isAdminEmail('customer-ch27@example.com'), false);

      // Fresh re-login token generation works normally for both admin and customer
      const adminRelogin = generateTokens(
        {
          userId: '507f1f77bcf86cd799439011',
          email: 'admin-ch27@example.com',
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
          sessionId: generateSessionId(),
        },
        false
      );
      const decodedAdmin = verifyToken(adminRelogin.accessToken, 'access');
      assert.equal(decodedAdmin?.email, 'admin-ch27@example.com');
      assert.equal(isAdminEmail(decodedAdmin!.email), true);

      const customerRelogin = generateTokens(
        {
          userId: '507f1f77bcf86cd799439012',
          email: 'customer-ch27@example.com',
          firstName: 'Customer',
          lastName: 'User',
          isVerified: true,
          sessionId: generateSessionId(),
        },
        false
      );
      const decodedCustomer = verifyToken(customerRelogin.accessToken, 'access');
      assert.equal(decodedCustomer?.email, 'customer-ch27@example.com');
      assert.equal(isAdminEmail(decodedCustomer!.email), false);
    } finally {
      process.env.JWT_SECRET = origSecret;
      process.env.ADMIN_EMAIL = origAdminEmail;
      process.env.MONGODB_URI = origMongoUri;
    }
  });
});
