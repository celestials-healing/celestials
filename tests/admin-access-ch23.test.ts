import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeRedirectPath } from '../lib/password-policy';

const ROOT = process.cwd();

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('CH-23 Admin Panel Access & Navigation Integrity', () => {
  it('ensures no client component under app/ or lib/ imports server-only modules', () => {
    const files = [
      ...collectTsFiles(path.join(ROOT, 'app')),
      ...collectTsFiles(path.join(ROOT, 'lib')),
    ];

    const forbiddenServerImports = [
      /from\s+['"]next\/headers['"]/,
      /from\s+['"]@\/lib\/auth['"]/,
      /from\s+['"]@\/lib\/mongodb['"]/,
      /from\s+['"]@\/lib\/admin-analytics['"]/,
      /from\s+['"]@\/models\//,
    ];

    for (const filePath of files) {
      const source = fs.readFileSync(filePath, 'utf8');
      const trimmed = source.trimStart();
      const isClientComponent =
        trimmed.startsWith("'use client'") || trimmed.startsWith('"use client"');
      if (!isClientComponent) continue;

      for (const pattern of forbiddenServerImports) {
        assert.equal(
          pattern.test(source),
          false,
          `Client component ${path.relative(ROOT, filePath)} matched forbidden server import ${pattern}`
        );
      }
    }
  });

  it('uses shared browser-safe analytics module in admin dashboard UI components', () => {
    const dashboardPage = fs.readFileSync(path.join(ROOT, 'app', 'admin', 'page.tsx'), 'utf8');
    const saleChart = fs.readFileSync(path.join(ROOT, 'app', 'admin', 'salechart.tsx'), 'utf8');

    assert.match(dashboardPage, /@\/lib\/admin-analytics-shared/);
    assert.doesNotMatch(dashboardPage, /from\s+['"]@\/lib\/admin-analytics['"]/);
    assert.match(saleChart, /@\/lib\/admin-analytics-shared/);
    assert.doesNotMatch(saleChart, /from\s+['"]@\/lib\/admin-analytics['"]/);
  });

  it('performs full document navigation after login and validates admin redirect targets safely', () => {
    const loginPage = fs.readFileSync(path.join(ROOT, 'app', 'login', 'page.tsx'), 'utf8');
    assert.match(loginPage, /window\.location\.assign\(safeRedirect\)/);
    assert.doesNotMatch(loginPage, /router\.push\(safeRedirect\)/);

    assert.equal(sanitizeRedirectPath('/admin', '/'), '/admin');
    assert.equal(sanitizeRedirectPath('/admin/Users', '/'), '/admin/Users');
    assert.equal(sanitizeRedirectPath('https://evil.example/admin', '/'), '/');
    assert.equal(sanitizeRedirectPath('//evil.example/admin', '/'), '/');
  });

  it('preserves strict server-side admin guard and non-admin account switch link in AdminLayout', () => {
    const layoutSource = fs.readFileSync(path.join(ROOT, 'app', 'admin', 'layout.tsx'), 'utf8');
    assert.match(layoutSource, /export const dynamic = ['"]force-dynamic['"]/);
    assert.match(layoutSource, /requireAdminFromCookies\(\)/);
    assert.match(layoutSource, /redirect\(['"]\/login\?redirect=%2Fadmin['"]\)/);
    assert.match(layoutSource, /auth\.status === 403/);
    assert.match(layoutSource, /href="\/login\?redirect=%2Fadmin"/);
    assert.match(layoutSource, /<AdminIdentityProvider/);
  });

  it('disables prefetch on navbar Admin links so router cache cannot hold stale redirects', () => {
    const navbarSource = fs.readFileSync(
      path.join(ROOT, 'app', 'components', 'navbar.tsx'),
      'utf8'
    );
    const matches = navbarSource.match(/href="\/admin"\s+prefetch=\{false\}/g) ?? [];
    assert.equal(matches.length, 2);
  });

  it('enforces access vs refresh token separation and case-insensitive ADMIN_EMAIL allowlist', async () => {
    const originalSecret = process.env.JWT_SECRET;
    const originalAdmin = process.env.ADMIN_EMAIL;
    const originalMongoUri = process.env.MONGODB_URI;
    process.env.JWT_SECRET = 'ch23_test_secret_key_for_unit_verification';
    process.env.ADMIN_EMAIL = 'Admin@Example.com, second-admin@example.com';
    process.env.MONGODB_URI =
      process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/never_connects_mock';

    try {
      const {
        generateTokens,
        generateSessionId,
        verifyToken,
        verifyRefreshToken,
        isAdminEmail,
      } = await import('../lib/auth');

      assert.equal(isAdminEmail('admin@example.com'), true);
      assert.equal(isAdminEmail('  SECOND-ADMIN@EXAMPLE.COM '), true);
      assert.equal(isAdminEmail('user@example.com'), false);

      const sessionId = generateSessionId();
      const issued = generateTokens(
        {
          userId: '507f1f77bcf86cd799439011',
          email: 'admin@example.com',
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
          sessionId,
        },
        false
      );

      const validAccess = verifyToken(issued.accessToken, 'access');
      assert.ok(validAccess);
      assert.equal(validAccess?.userId, '507f1f77bcf86cd799439011');
      assert.equal(verifyToken(issued.refreshToken, 'access'), null);
      assert.equal(verifyRefreshToken(issued.accessToken), null);

      const validRefresh = verifyRefreshToken(issued.refreshToken);
      assert.ok(validRefresh);
      assert.equal(validRefresh?.jti, issued.refreshJti);
    } finally {
      process.env.JWT_SECRET = originalSecret;
      process.env.ADMIN_EMAIL = originalAdmin;
      process.env.MONGODB_URI = originalMongoUri;
    }
  });
});
