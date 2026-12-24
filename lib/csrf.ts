import { NextRequest, NextResponse } from 'next/server';

const SAFE_HTTP_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
const VALID_TRUST_PROXY_MODES = new Set(['vercel', 'cloudflare', 'true', '1']);
const VALID_PROTOCOLS = new Set(['http', 'https']);

// Matches either hostname[:port] or [ipv6][:port] without whitespace, slashes, commas, or @
const SINGLE_HOST_HEADER_RE =
  /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*|\[[0-9a-f:]+\])(?::\d{1,5})?$/i;

export interface CsrfValidationOptions {
  /**
   * When true (default), requests using Authorization: Bearer with NO auth cookies
   * and NO Origin/Referer headers are treated as non-browser API calls and allowed.
   * Set to false for browser-only or cookie-only endpoints (login, signup, refresh).
   */
  allowBearerWithoutCookies?: boolean;
  /**
   * JSON field used for the error message in the 403 response body.
   */
  errorKey?: 'message' | 'error';
  /**
   * Optional dependency overrides for unit testing environment or trusted-proxy resolution.
   */
  env?: NodeJS.ProcessEnv;
}

export type CsrfValidationResult =
  | { ok: true; reason: 'safe-method' | 'same-origin' | 'referer-fallback' | 'bearer-non-browser' }
  | { ok: false; message: string };

/**
 * Parses a raw Origin header value strictly into a canonical `scheme://host[:port]` origin.
 * Rejects empty values, `"null"`, embedded credentials, paths, query strings, fragments,
 * multiple values, and non-HTTP(S) schemes.
 */
export function parseStrictOriginHeader(rawOrigin: string): string | null {
  const trimmed = rawOrigin.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null' || /[\s,]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    return null;
  }

  // Reject inputs that had an explicit trailing path like "https://example.com/"
  const authorityPart = trimmed.slice(parsed.protocol.length + 2);
  if (!authorityPart || authorityPart.includes('/')) {
    return null;
  }

  if (!parsed.origin || parsed.origin === 'null') {
    return null;
  }

  return parsed.origin;
}

/**
 * Parses a raw Referer header URL strictly and returns its canonical `scheme://host[:port]` origin.
 */
export function parseRefererOrigin(rawReferer: string): string | null {
  const trimmed = rawReferer.trim();
  if (!trimmed || /[\x00-\x1f\x7f]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (!parsed.origin || parsed.origin === 'null') {
    return null;
  }

  return parsed.origin;
}

/**
 * Normalizes a configured URL/origin value from environment variables into a canonical origin.
 */
function parseConfiguredOrigin(rawValue: string): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed || trimmed === '*' || trimmed.toLowerCase() === 'null') {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  if (parsed.username || parsed.password || !parsed.origin || parsed.origin === 'null') {
    return null;
  }

  return parsed.origin;
}

function isValidHostPort(hostValue: string): boolean {
  if (!SINGLE_HOST_HEADER_RE.test(hostValue)) {
    return false;
  }

  // Validate optional port range 1..65535
  const portMatch = hostValue.match(/:(\d+)$/);
  if (portMatch && !hostValue.endsWith(']')) {
    const port = Number.parseInt(portMatch[1], 10);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
      return false;
    }
  }

  return true;
}

function resolveTrustedProxyOrigin(
  request: NextRequest,
  env: NodeJS.ProcessEnv
): string | null {
  const trustMode = (env.TRUST_PROXY || '').trim().toLowerCase();
  if (!VALID_TRUST_PROXY_MODES.has(trustMode)) {
    return null;
  }

  const forwardedHostRaw = request.headers.get('x-forwarded-host');
  if (!forwardedHostRaw) {
    return null;
  }

  const hopsRaw = Number.parseInt(env.TRUSTED_PROXY_HOPS || '1', 10);
  const hops = Number.isSafeInteger(hopsRaw) && hopsRaw >= 1 ? hopsRaw : 1;

  const hostParts = forwardedHostRaw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (hostParts.length === 0) {
    return null;
  }

  const selectedHost = hostParts[Math.max(0, hostParts.length - hops)];
  if (!selectedHost || !isValidHostPort(selectedHost)) {
    return null;
  }

  const protoRaw = request.headers.get('x-forwarded-proto');
  const protoParts = protoRaw
    ? protoRaw
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .filter(Boolean)
    : [];
  const selectedProto =
    protoParts[Math.max(0, protoParts.length - hops)] ||
    request.nextUrl.protocol.replace(/:$/, '').toLowerCase();

  if (!VALID_PROTOCOLS.has(selectedProto)) {
    return null;
  }

  return parseConfiguredOrigin(`${selectedProto}://${selectedHost}`);
}

/**
 * Resolves the explicit set of trusted same-origin origins for this request:
 * - Configured explicit origins (`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_URL`,
 *   `CSRF_ALLOWED_ORIGINS`, `ALLOWED_ORIGINS`)
 * - In trusted-proxy deployments (`TRUST_PROXY`), the proxy-verified external origin
 * - In non-production local development, the runtime's own loopback origin (`localhost`/`127.0.0.1`/`::1`)
 */
export function resolveAllowedOrigins(
  request: NextRequest,
  env: NodeJS.ProcessEnv = process.env
): Set<string> {
  const allowed = new Set<string>();

  const configuredSingleVars = [env.NEXT_PUBLIC_SITE_URL, env.NEXT_PUBLIC_API_URL];
  for (const candidate of configuredSingleVars) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const origin = parseConfiguredOrigin(candidate);
      if (origin) {
        allowed.add(origin);
      }
    }
  }

  const configuredListVars = [env.CSRF_ALLOWED_ORIGINS, env.ALLOWED_ORIGINS];
  for (const rawList of configuredListVars) {
    if (typeof rawList === 'string' && rawList.trim()) {
      for (const item of rawList.split(',')) {
        const origin = parseConfiguredOrigin(item);
        if (origin) {
          allowed.add(origin);
        }
      }
    }
  }

  const proxyOrigin = resolveTrustedProxyOrigin(request, env);
  if (proxyOrigin) {
    allowed.add(proxyOrigin);
  }

  // Allow the local loopback server origin in non-production without blindly trusting Host headers
  if (env.NODE_ENV !== 'production') {
    const runtimeHostname = request.nextUrl.hostname.toLowerCase();
    const runtimeOrigin = request.nextUrl.origin;
    if (
      LOOPBACK_HOSTNAMES.has(runtimeHostname) &&
      runtimeOrigin &&
      runtimeOrigin !== 'null'
    ) {
      allowed.add(runtimeOrigin);
      const protocol = request.nextUrl.protocol;
      const port = request.nextUrl.port ? `:${request.nextUrl.port}` : '';
      if (protocol === 'http:' || protocol === 'https:') {
        allowed.add(`${protocol}//localhost${port}`);
        allowed.add(`${protocol}//127.0.0.1${port}`);
      }
    }
  }

  return allowed;
}

/**
 * Validates Origin (and Referer when Origin is absent) for state-changing requests.
 */
export function validateCsrfRequest(
  request: NextRequest,
  options: CsrfValidationOptions = {}
): CsrfValidationResult {
  const method = request.method.toUpperCase();
  if (SAFE_HTTP_METHODS.has(method)) {
    return { ok: true, reason: 'safe-method' };
  }

  const rawOrigin = request.headers.get('origin');
  const rawReferer = request.headers.get('referer');

  const hasAuthCookies = Boolean(
    request.cookies.get('auth-token')?.value ||
      request.cookies.get('refresh-token')?.value
  );

  const authHeader = request.headers.get('authorization');
  const hasBearerHeader = Boolean(
    authHeader && /^Bearer\s+\S+/i.test(authHeader.trim())
  );

  const allowBearerWithoutCookies = options.allowBearerWithoutCookies ?? true;
  if (
    allowBearerWithoutCookies &&
    hasBearerHeader &&
    !hasAuthCookies &&
    rawOrigin === null &&
    rawReferer === null
  ) {
    return { ok: true, reason: 'bearer-non-browser' };
  }

  const allowedOrigins = resolveAllowedOrigins(request, options.env ?? process.env);
  if (allowedOrigins.size === 0) {
    return {
      ok: false,
      message: 'Forbidden: Request origin could not be verified',
    };
  }

  // Validate Origin when header is present; never fall back to Referer on malformed/null Origin
  if (rawOrigin !== null) {
    const parsedOrigin = parseStrictOriginHeader(rawOrigin);
    if (!parsedOrigin || !allowedOrigins.has(parsedOrigin)) {
      return {
        ok: false,
        message: 'Forbidden: Invalid request origin',
      };
    }
    return { ok: true, reason: 'same-origin' };
  }

  // Fallback to Referer only when Origin is completely absent
  if (rawReferer !== null) {
    const parsedRefererOrigin = parseRefererOrigin(rawReferer);
    if (!parsedRefererOrigin || !allowedOrigins.has(parsedRefererOrigin)) {
      return {
        ok: false,
        message: 'Forbidden: Invalid request referer',
      };
    }
    return { ok: true, reason: 'referer-fallback' };
  }

  return {
    ok: false,
    message: 'Forbidden: Missing request origin',
  };
}

/**
 * Enforces CSRF Origin/Referer protection on mutating requests.
 * Returns a 403 NextResponse on failure, or null when the request is valid.
 */
export function enforceCsrfProtection(
  request: NextRequest,
  options: CsrfValidationOptions = {}
): NextResponse | null {
  const result = validateCsrfRequest(request, options);
  if (result.ok) {
    return null;
  }

  const errorKey = options.errorKey ?? 'message';
  return NextResponse.json(
    {
      success: false,
      [errorKey]: result.message,
    },
    { status: 403 }
  );
}
