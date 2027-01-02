import crypto from 'crypto';
import net from 'net';
import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from './mongodb';
import RateLimitBucket from '@/models/RateLimitBucket';

export interface RateLimitPolicy {
  namespace: string;
  key: string;
  max: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: Date;
}

export interface RateLimitStoreDeps {
  connectDb: () => Promise<unknown>;
  incrementBucket: (
    keyHash: string,
    namespace: string,
    windowMs: number,
    now: Date
  ) => Promise<{ count: number; resetAt: Date }>;
  readBucket: (keyHash: string, now: Date) => Promise<{ count: number; resetAt: Date } | null>;
  deleteBucket: (keyHash: string) => Promise<void>;
}

export const RATE_LIMIT_POLICIES = {
  LOGIN_IP: { namespace: 'auth-login-ip', max: 20, windowMs: 15 * 60 * 1000 },
  LOGIN_FAIL_IP_ACCOUNT: { namespace: 'auth-login-fail-ip-acct', max: 5, windowMs: 15 * 60 * 1000 },
  LOGIN_FAIL_ACCOUNT: { namespace: 'auth-login-fail-acct', max: 10, windowMs: 15 * 60 * 1000 },
  SIGNUP_BURST_IP: { namespace: 'auth-signup-burst-ip', max: 20, windowMs: 15 * 60 * 1000 },
  SIGNUP_CREATE_IP: { namespace: 'auth-signup-create-ip', max: 20, windowMs: 60 * 60 * 1000 },
  SIGNUP_EMAIL_TARGET: { namespace: 'auth-signup-email', max: 5, windowMs: 60 * 60 * 1000 },
  VERIFY_EMAIL_IP: { namespace: 'auth-verify-email-ip', max: 20, windowMs: 15 * 60 * 1000 },
  RESEND_VERIFICATION_IP: { namespace: 'auth-resend-verify-ip', max: 10, windowMs: 15 * 60 * 1000 },
  RESEND_VERIFICATION_EMAIL: { namespace: 'auth-resend-verify-email', max: 3, windowMs: 15 * 60 * 1000 },
  RESEND_VERIFICATION_COOLDOWN: { namespace: 'auth-resend-verify-cooldown', max: 1, windowMs: 60 * 1000 },
  FORGOT_PASSWORD_IP: { namespace: 'auth-forgot-password-ip', max: 10, windowMs: 15 * 60 * 1000 },
  FORGOT_PASSWORD_COOLDOWN: { namespace: 'auth-forgot-password-cooldown', max: 1, windowMs: 60 * 1000 },
  FORGOT_PASSWORD_EMAIL: { namespace: 'auth-forgot-password-email', max: 3, windowMs: 15 * 60 * 1000 },
  RESET_PASSWORD_IP: { namespace: 'auth-reset-password-ip', max: 15, windowMs: 15 * 60 * 1000 },
  REFRESH_IP: { namespace: 'auth-refresh-ip', max: 30, windowMs: 15 * 60 * 1000 },
  REFRESH_USER: { namespace: 'auth-refresh-user', max: 30, windowMs: 15 * 60 * 1000 },
  CONTACT_SUBMIT_IP: { namespace: 'contact-submit-ip', max: 5, windowMs: 15 * 60 * 1000 },
  RAZORPAY_ORDER_USER: { namespace: 'razorpay-order-user', max: 10, windowMs: 10 * 60 * 1000 },
  RAZORPAY_ORDER_IP: { namespace: 'razorpay-order-ip', max: 20, windowMs: 10 * 60 * 1000 },
  RAZORPAY_VERIFY_USER: { namespace: 'razorpay-verify-user', max: 20, windowMs: 10 * 60 * 1000 },
  RAZORPAY_VERIFY_IP: { namespace: 'razorpay-verify-ip', max: 30, windowMs: 10 * 60 * 1000 },
  RAZORPAY_RECONCILE_ADMIN: { namespace: 'razorpay-reconcile-admin', max: 10, windowMs: 10 * 60 * 1000 },
  ADMIN_UPLOAD_USER: { namespace: 'admin-catalog-upload', max: 20, windowMs: 15 * 60 * 1000 },
  ADMIN_PAYMENTS_SEEN: { namespace: 'admin-payments-seen', max: 60, windowMs: 15 * 60 * 1000 },
} as const;

function isDuplicateKeyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const errObj = error as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === 11000 || errObj.cause?.code === 11000;
}

const defaultStoreDeps: RateLimitStoreDeps = {
  connectDb: () => connectToDatabase(),
  incrementBucket: async (keyHash, namespace, windowMs, now) => {
    const windowExpiresAt = new Date(now.getTime() + windowMs);
    const runUpsert = () =>
      RateLimitBucket.findOneAndUpdate(
        { keyHash },
        [
          {
            $set: {
              namespace,
              count: {
                $cond: [
                  { $lte: [{ $ifNull: ['$resetAt', new Date(0)] }, now] },
                  1,
                  { $add: [{ $ifNull: ['$count', 0] }, 1] },
                ],
              },
              resetAt: {
                $cond: [
                  { $lte: [{ $ifNull: ['$resetAt', new Date(0)] }, now] },
                  windowExpiresAt,
                  '$resetAt',
                ],
              },
            },
          },
        ],
        {
          upsert: true,
          returnDocument: 'after',
          updatePipeline: true,
        }
      )
        .select('count resetAt')
        .lean<{ count: number; resetAt: Date } | null>();

    let updated: { count: number; resetAt: Date } | null = null;
    try {
      updated = await runUpsert();
    } catch (err) {
      // Retry once if two concurrent requests raced on initial unique keyHash insert
      if (isDuplicateKeyError(err)) {
        updated = await runUpsert();
      } else {
        throw err;
      }
    }

    if (!updated) {
      throw new Error('Failed to update rate-limit bucket');
    }

    return {
      count: updated.count,
      resetAt: new Date(updated.resetAt),
    };
  },
  readBucket: async (keyHash, now) => {
    const existing = await RateLimitBucket.findOne({
      keyHash,
      resetAt: { $gt: now },
    })
      .select('count resetAt')
      .lean<{ count: number; resetAt: Date } | null>();
    if (!existing) return null;
    return { count: existing.count, resetAt: new Date(existing.resetAt) };
  },
  deleteBucket: async (keyHash) => {
    await RateLimitBucket.deleteOne({ keyHash });
  },
};

function normalizeIpCandidate(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let candidate = raw.trim();
  if (!candidate) return null;

  // Strip IPv6 brackets and optional IPv4 :port
  if (candidate.startsWith('[')) {
    const endBracket = candidate.indexOf(']');
    if (endBracket > 1) {
      candidate = candidate.slice(1, endBracket);
    }
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }

  return net.isIP(candidate) !== 0 ? candidate : null;
}

export function isTrustedIpIdentifier(clientIp: string): boolean {
  return clientIp.startsWith('ip:');
}

function extractForwardedHeaderIps(headerValue: string | null): string[] {
  if (!headerValue || typeof headerValue !== 'string') return [];
  const extracted: string[] = [];
  for (const segment of headerValue.split(',')) {
    const match = segment.match(/(?:^|;)\s*for\s*=\s*"?([^";,\s]+)"?/i);
    if (!match?.[1]) continue;
    let rawFor = match[1].trim();
    if (rawFor.toLowerCase().startsWith('unknown') || rawFor.startsWith('_')) continue;
    // Handle quoted IPv6 with optional port like "[::1]:1234" or IPv4:port
    const normalized = normalizeIpCandidate(rawFor);
    if (normalized) {
      extracted.push(normalized);
      continue;
    }
    if (rawFor.includes(':') && !rawFor.startsWith('[')) {
      rawFor = rawFor.replace(/^"|"$/g, '');
      const fallback = normalizeIpCandidate(rawFor);
      if (fallback) extracted.push(fallback);
    }
  }
  return extracted;
}

/**
 * Extracts a trustworthy client identifier without blindly trusting attacker-controlled
 * forwarding headers.
 * - By default (when TRUST_PROXY is unset/false), client-supplied X-Forwarded-For /
 *   X-Real-IP / CF-Connecting-IP headers are ignored completely.
 * - When TRUST_PROXY=vercel, uses x-vercel-forwarded-for.
 * - When TRUST_PROXY=cloudflare, uses cf-connecting-ip.
 * - When TRUST_PROXY=true (or 1), selects the rightmost untrusted hop from x-forwarded-for
 *   (or RFC 7239 Forwarded) according to TRUSTED_PROXY_HOPS (default 1), never the client-spoofable leftmost value.
 */
export function getTrustedClientIp(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env
): string {
  const trustMode = (env.TRUST_PROXY || '').trim().toLowerCase();

  if (trustMode === 'vercel') {
    const vercelHeader = request.headers.get('x-vercel-forwarded-for');
    if (vercelHeader) {
      const parts = vercelHeader.split(',').map((p) => normalizeIpCandidate(p)).filter(Boolean);
      const rightmost = parts[parts.length - 1];
      if (rightmost) return `ip:${rightmost}`;
    }
  } else if (trustMode === 'cloudflare') {
    const cfIp = normalizeIpCandidate(request.headers.get('cf-connecting-ip'));
    if (cfIp) return `ip:${cfIp}`;
  } else if (trustMode === 'true' || trustMode === '1') {
    const hopsRaw = Number.parseInt(env.TRUSTED_PROXY_HOPS || '1', 10);
    const hops = Number.isSafeInteger(hopsRaw) && hopsRaw >= 1 && hopsRaw <= 10 ? hopsRaw : 1;

    const xff = request.headers.get('x-forwarded-for');
    if (xff) {
      const validIps = xff
        .split(',')
        .map((p) => normalizeIpCandidate(p))
        .filter((ip): ip is string => Boolean(ip));
      if (validIps.length > 0) {
        const targetIndex = Math.max(0, validIps.length - hops);
        return `ip:${validIps[targetIndex]}`;
      }
    }

    const forwardedIps = extractForwardedHeaderIps(request.headers.get('forwarded'));
    if (forwardedIps.length > 0) {
      const targetIndex = Math.max(0, forwardedIps.length - hops);
      return `ip:${forwardedIps[targetIndex]}`;
    }

    const realIp = normalizeIpCandidate(request.headers.get('x-real-ip'));
    if (realIp) return `ip:${realIp}`;
  }

  const runtimeIp = normalizeIpCandidate(
    (request as unknown as { ip?: string }).ip
  );
  if (runtimeIp) {
    return `ip:${runtimeIp}`;
  }

  return 'direct:untrusted';
}

export function hashRateLimitKey(namespace: string, rawKey: string): string {
  const secret = process.env.JWT_SECRET?.trim() || 'celestials-rate-limit-v1';
  return crypto
    .createHmac('sha256', secret)
    .update(`${namespace}:${rawKey}`)
    .digest('hex');
}

function toRetryAfterSeconds(resetAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000));
}

export async function consumeRateLimit(
  policy: RateLimitPolicy,
  options?: { now?: Date; storeDeps?: Partial<RateLimitStoreDeps> }
): Promise<RateLimitResult> {
  const now = options?.now ?? new Date();
  const deps: RateLimitStoreDeps = { ...defaultStoreDeps, ...options?.storeDeps };
  const keyHash = hashRateLimitKey(policy.namespace, policy.key);

  await deps.connectDb();
  const { count, resetAt } = await deps.incrementBucket(
    keyHash,
    policy.namespace,
    policy.windowMs,
    now
  );

  return {
    allowed: count <= policy.max,
    count,
    remaining: Math.max(0, policy.max - count),
    retryAfterSeconds: toRetryAfterSeconds(resetAt, now),
    resetAt,
  };
}

export async function inspectRateLimit(
  policy: RateLimitPolicy,
  options?: { now?: Date; storeDeps?: Partial<RateLimitStoreDeps> }
): Promise<RateLimitResult> {
  const now = options?.now ?? new Date();
  const deps: RateLimitStoreDeps = { ...defaultStoreDeps, ...options?.storeDeps };
  const keyHash = hashRateLimitKey(policy.namespace, policy.key);

  await deps.connectDb();
  const existing = await deps.readBucket(keyHash, now);

  if (!existing) {
    return {
      allowed: true,
      count: 0,
      remaining: policy.max,
      retryAfterSeconds: Math.ceil(policy.windowMs / 1000),
      resetAt: new Date(now.getTime() + policy.windowMs),
    };
  }

  return {
    allowed: existing.count < policy.max,
    count: existing.count,
    remaining: Math.max(0, policy.max - existing.count),
    retryAfterSeconds: toRetryAfterSeconds(existing.resetAt, now),
    resetAt: existing.resetAt,
  };
}

export async function clearRateLimit(
  namespace: string,
  rawKey: string,
  options?: { storeDeps?: Partial<RateLimitStoreDeps> }
): Promise<void> {
  const deps: RateLimitStoreDeps = { ...defaultStoreDeps, ...options?.storeDeps };
  const keyHash = hashRateLimitKey(namespace, rawKey);
  await deps.connectDb();
  await deps.deleteBucket(keyHash);
}

export function createRateLimitExceededResponse(
  retryAfterSeconds: number,
  message = 'Too many requests. Please try again later.',
  errorKey: 'message' | 'error' = 'message'
): NextResponse {
  return NextResponse.json(
    {
      success: false,
      [errorKey]: message,
    },
    {
      status: 429,
      headers: {
        'Retry-After': String(Math.max(1, retryAfterSeconds)),
        'X-RateLimit-Remaining': '0',
      },
    }
  );
}

/**
 * Evaluates one or more rate-limit policies sequentially. Returns a NextResponse (429/503)
 * when blocked, or null when allowed.
 */
export async function enforceRateLimits(
  policies: Array<RateLimitPolicy & { mode?: 'consume' | 'checkOnly' }>,
  options?: {
    failOpen?: boolean;
    errorKey?: 'message' | 'error';
    exceededMessage?: string;
    now?: Date;
    storeDeps?: Partial<RateLimitStoreDeps>;
  }
): Promise<NextResponse | null> {
  const errorKey = options?.errorKey ?? 'message';
  const exceededMessage =
    options?.exceededMessage ?? 'Too many requests. Please try again later.';

  try {
    let blockedRetryAfter = 0;

    for (const policy of policies) {
      const result =
        policy.mode === 'checkOnly'
          ? await inspectRateLimit(policy, options)
          : await consumeRateLimit(policy, options);

      if (!result.allowed) {
        blockedRetryAfter = Math.max(blockedRetryAfter, result.retryAfterSeconds);
      }
    }

    if (blockedRetryAfter > 0) {
      return createRateLimitExceededResponse(
        blockedRetryAfter,
        exceededMessage,
        errorKey
      );
    }

    return null;
  } catch {
    console.error('Rate limit storage error');
    if (options?.failOpen) {
      return null;
    }
    return NextResponse.json(
      {
        success: false,
        [errorKey]: 'Service temporarily unavailable. Please try again shortly.',
      },
      {
        status: 503,
        headers: {
          'Retry-After': '60',
        },
      }
    );
  }
}
