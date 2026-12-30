import type { NextConfig } from "next";

function buildContentSecurityPolicy({
  isDevelopment,
  upgradeInsecureRequests,
}: {
  isDevelopment: boolean;
  upgradeInsecureRequests: boolean;
}): string {
  // 'unsafe-inline' is required for styles because React inline style={{...}} props,
  // Recharts SVG styles, and Next.js runtime styles are used without nonces.
  // Static next.config.ts CSP also retains 'unsafe-inline' in script-src for Next.js
  // App Router hydration scripts; switching to nonces would require proxy.ts and force
  // dynamic rendering across all routes. 'unsafe-eval' is strictly limited to local dev.
  const scriptSrc = [
    "'self'",
    "'unsafe-inline'",
    ...(isDevelopment ? ["'unsafe-eval'"] : []),
    "https://checkout.razorpay.com",
  ].join(" ");

  const connectSrc = [
    "'self'",
    ...(isDevelopment ? ["ws:", "wss:"] : []),
    "https://api.razorpay.com",
    "https://checkout.razorpay.com",
    "https://lumberjack.razorpay.com",
  ].join(" ");

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data: https://res.cloudinary.com https://images.unsplash.com https://checkout.razorpay.com https://cdn.razorpay.com",
    "font-src 'self'",
    `connect-src ${connectSrc}`,
    "frame-src 'self' https://checkout.razorpay.com https://api.razorpay.com https://www.youtube.com https://www.youtube-nocookie.com https://drive.google.com",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(upgradeInsecureRequests ? ["upgrade-insecure-requests"] : []),
  ];

  return directives.join("; ");
}

const nextConfig: NextConfig = {
  /* config options here */
  reactStrictMode: true,
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    const nodeEnv = process.env.NODE_ENV;
    const isDevelopment = nodeEnv === "development";
    const isProduction = nodeEnv === "production";

    const baselineCsp = buildContentSecurityPolicy({
      isDevelopment,
      upgradeInsecureRequests: false,
    });

    const rules: Awaited<ReturnType<NonNullable<NextConfig["headers"]>>> = [
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: baselineCsp,
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value:
              'camera=(), microphone=(), geolocation=(), browsing-topics=(), payment=(self "https://checkout.razorpay.com" "https://api.razorpay.com")',
          },
        ],
      },
    ];

    if (isProduction) {
      const productionHttpsCsp = buildContentSecurityPolicy({
        isDevelopment: false,
        upgradeInsecureRequests: true,
      });

      rules.push({
        source: "/:path*",
        has: [
          {
            type: "header",
            key: "x-forwarded-proto",
            value: "https",
          },
        ],
        headers: [
          {
            key: "Content-Security-Policy",
            value: productionHttpsCsp,
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
        ],
      });
    }

    // Applied last so route-specific no-referrer and no-store policies cleanly
    // override global /:path* headers on sensitive token pages in both dev and prod.
    const sensitiveTokenPageHeaders = [
      {
        key: "Referrer-Policy",
        value: "no-referrer",
      },
      {
        key: "Cache-Control",
        value: "no-store, no-cache, must-revalidate, private",
      },
      {
        key: "Pragma",
        value: "no-cache",
      },
      {
        key: "X-Robots-Tag",
        value: "noindex, nofollow",
      },
    ];

    rules.push(
      {
        source: "/verify-email",
        headers: sensitiveTokenPageHeaders,
      },
      {
        source: "/forgot-password",
        headers: sensitiveTokenPageHeaders,
      },
      {
        source: "/reset-password",
        headers: sensitiveTokenPageHeaders,
      }
    );

    return rules;
  },
};

export default nextConfig;
