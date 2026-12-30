import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import nextConfig from '../next.config';

function toHeaderMap(headers: Array<{ key: string; value: string }>): Record<string, string> {
  const map: Record<string, string> = {};
  for (const h of headers) {
    map[h.key] = h.value;
  }
  return map;
}

describe('Batch 5E — Browser Security Headers & CSP configuration', () => {
  it('disables X-Powered-By and preserves existing Cloudinary image config', () => {
    assert.equal(nextConfig.poweredByHeader, false);
    assert.equal(nextConfig.reactStrictMode, true);
    assert.deepEqual(nextConfig.images, {
      remotePatterns: [
        { protocol: 'https', hostname: 'res.cloudinary.com' },
        { protocol: 'https', hostname: 'images.unsplash.com' },
      ],
    });
    assert.equal(typeof nextConfig.headers, 'function');
  });

  it('configures development headers without HSTS or upgrade-insecure-requests', async () => {
    const envBag = process.env as Record<string, string | undefined>;
    const originalEnv = envBag.NODE_ENV;
    envBag.NODE_ENV = 'development';

    try {
      const rules = await nextConfig.headers!();
      assert.equal(rules.length, 4);
      assert.equal(rules[0].source, '/:path*');
      assert.equal(rules[1].source, '/verify-email');
      assert.equal(rules[2].source, '/forgot-password');
      assert.equal(rules[3].source, '/reset-password');
      for (const idx of [1, 2, 3]) {
        const sensitiveMap = toHeaderMap(rules[idx].headers);
        assert.equal(sensitiveMap['Referrer-Policy'], 'no-referrer');
        assert.match(sensitiveMap['Cache-Control'] || '', /no-store/i);
        assert.equal(sensitiveMap['X-Robots-Tag'], 'noindex, nofollow');
      }

      const map = toHeaderMap(rules[0].headers);
      assert.equal(map['X-Frame-Options'], 'DENY');
      assert.equal(map['X-Content-Type-Options'], 'nosniff');
      assert.equal(map['Referrer-Policy'], 'strict-origin-when-cross-origin');
      assert.ok(map['Permissions-Policy']?.includes('camera=()'));
      assert.ok(map['Permissions-Policy']?.includes('microphone=()'));
      assert.ok(map['Permissions-Policy']?.includes('geolocation=()'));
      assert.ok(map['Permissions-Policy']?.includes('https://checkout.razorpay.com'));
      assert.equal(map['Strict-Transport-Security'], undefined);

      const csp = map['Content-Security-Policy'];
      assert.ok(csp);
      assert.ok(csp.includes("default-src 'self'"));
      assert.ok(csp.includes("'unsafe-eval'"));
      assert.ok(csp.includes("script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com"));
      assert.ok(csp.includes("style-src 'self' 'unsafe-inline'"));
      assert.ok(csp.includes('https://res.cloudinary.com'));
      assert.ok(csp.includes('blob:'));
      assert.ok(csp.includes('data:'));
      assert.ok(csp.includes('https://images.unsplash.com'));
      assert.ok(csp.includes('https://www.youtube.com'));
      assert.ok(csp.includes('https://www.youtube-nocookie.com'));
      assert.ok(csp.includes('https://drive.google.com'));
      assert.ok(csp.includes('https://api.razorpay.com'));
      assert.ok(csp.includes('https://lumberjack.razorpay.com'));
      assert.ok(csp.includes("object-src 'none'"));
      assert.ok(csp.includes("base-uri 'self'"));
      assert.ok(csp.includes("form-action 'self'"));
      assert.ok(csp.includes("frame-ancestors 'none'"));
      assert.equal(csp.includes('upgrade-insecure-requests'), false);
    } finally {
      if (originalEnv === undefined) {
        delete envBag.NODE_ENV;
      } else {
        envBag.NODE_ENV = originalEnv;
      }
    }
  });

  it('omits unsafe-eval in production and applies HSTS + upgrade-insecure-requests only on HTTPS', async () => {
    const envBag = process.env as Record<string, string | undefined>;
    const originalEnv = envBag.NODE_ENV;
    envBag.NODE_ENV = 'production';

    try {
      const rules = await nextConfig.headers!();
      assert.equal(rules.length, 5);

      // Baseline rule (safe for HTTP production local checks)
      assert.equal(rules[0].source, '/:path*');
      assert.equal(rules[0].has, undefined);
      const baseMap = toHeaderMap(rules[0].headers);
      assert.equal(baseMap['Strict-Transport-Security'], undefined);
      assert.equal(baseMap['X-Frame-Options'], 'DENY');
      assert.equal(baseMap['X-Content-Type-Options'], 'nosniff');
      assert.equal(baseMap['Referrer-Policy'], 'strict-origin-when-cross-origin');

      const baseCsp = baseMap['Content-Security-Policy'];
      assert.equal(baseCsp.includes('unsafe-eval'), false);
      assert.equal(baseCsp.includes('upgrade-insecure-requests'), false);
      assert.equal(baseCsp.includes('*'), false, 'Production CSP must not use wildcard origins');
      assert.equal(baseCsp.includes('ws:'), false);
      assert.equal(baseCsp.includes('wss:'), false);

      // HTTPS production override rule
      assert.equal(rules[1].source, '/:path*');
      assert.deepEqual(rules[1].has, [
        { type: 'header', key: 'x-forwarded-proto', value: 'https' },
      ]);
      const httpsMap = toHeaderMap(rules[1].headers);
      assert.equal(
        httpsMap['Strict-Transport-Security'],
        'max-age=31536000; includeSubDomains'
      );
      const httpsCsp = httpsMap['Content-Security-Policy'];
      assert.ok(httpsCsp.includes('upgrade-insecure-requests'));
      assert.equal(httpsCsp.includes('unsafe-eval'), false);
      assert.equal(httpsCsp.includes('*'), false);

      // /verify-email, /forgot-password, and /reset-password sensitive-route override rules applied last
      assert.equal(rules[2].source, '/verify-email');
      assert.equal(rules[3].source, '/forgot-password');
      assert.equal(rules[4].source, '/reset-password');
      for (const idx of [2, 3, 4]) {
        const sensitiveMap = toHeaderMap(rules[idx].headers);
        assert.equal(sensitiveMap['Referrer-Policy'], 'no-referrer');
        assert.match(sensitiveMap['Cache-Control'] || '', /no-store/i);
        assert.equal(sensitiveMap['X-Robots-Tag'], 'noindex, nofollow');
      }
    } finally {
      if (originalEnv === undefined) {
        delete envBag.NODE_ENV;
      } else {
        envBag.NODE_ENV = originalEnv;
      }
    }
  });
});
