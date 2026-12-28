export const MAX_SIGNUP_PASSWORD_BYTES = 72;
export const MAX_EMAIL_LENGTH = 254;

export const PASSWORD_REQUIREMENTS_HINT =
  'Must be at least 8 characters (max 72 UTF-8 bytes) and include uppercase, lowercase, and a number.';

const EMAIL_LOCAL_PART_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+$/;
const EMAIL_DOMAIN_LABEL_RE = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const EMAIL_TLD_LABEL_RE = /^(?:[a-zA-Z]{2,63}|xn--[a-zA-Z0-9-]{2,59})$/i;

/**
 * Validates and normalizes an email address with strict local-part, domain label,
 * dot, length, and TLD rules shared between UI and API handlers.
 */
export function validateEmailAddress(rawEmail: unknown): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  if (typeof rawEmail !== 'string') {
    return { valid: false, normalized: '', error: 'Email is required' };
  }

  const trimmed = rawEmail.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: 'Email is required' };
  }

  const normalized = trimmed.toLowerCase();

  if (trimmed.length > MAX_EMAIL_LENGTH || /[\s\x00-\x1f\x7f]/.test(trimmed)) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  const atIndex = trimmed.indexOf('@');
  if (atIndex <= 0 || trimmed.indexOf('@', atIndex + 1) !== -1) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1);

  if (
    localPart.length > 64 ||
    localPart.startsWith('.') ||
    localPart.endsWith('.') ||
    localPart.includes('..') ||
    !EMAIL_LOCAL_PART_RE.test(localPart)
  ) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  if (
    domainPart.length < 3 ||
    domainPart.length > 253 ||
    domainPart.startsWith('.') ||
    domainPart.endsWith('.') ||
    domainPart.includes('..')
  ) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  const labels = domainPart.split('.');
  if (labels.length < 2 || labels.some((label) => !EMAIL_DOMAIN_LABEL_RE.test(label))) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  const tld = labels[labels.length - 1];
  if (!EMAIL_TLD_LABEL_RE.test(tld)) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a valid email address',
    };
  }

  return { valid: true, normalized };
}

export function isValidEmailAddress(rawEmail: unknown): boolean {
  return validateEmailAddress(rawEmail).valid;
}

export function getUtf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

/**
 * Shared password complexity validation used by both the signup UI and /api/auth/signup.
 */
export function validatePasswordComplexity(password: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (password.length < 8) {
    errors.push('Password must be at least 8 characters long');
  }

  if (getUtf8ByteLength(password) > MAX_SIGNUP_PASSWORD_BYTES) {
    errors.push(`Password must not exceed ${MAX_SIGNUP_PASSWORD_BYTES} bytes`);
  }

  if (!/(?=.*[a-z])/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }

  if (!/(?=.*[A-Z])/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }

  if (!/(?=.*\d)/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export const ALLOWED_VERIFICATION_REDIRECT_PREFIXES = [
  '/',
  '/courses',
  '/products',
  '/about',
  '/ContactUs',
  '/Astrology',
  '/Yoga',
  '/login',
] as const;

/**
 * Validates that a post-login/post-signup redirect target is a safe relative internal path.
 * Rejects external URLs, protocol-relative URLs, backslashes, encoded/double-encoded slashes,
 * whitespace, control characters, and malformed inputs.
 */
export function sanitizeRedirectPath(
  rawPath: string | null | undefined,
  fallback = '/'
): string {
  if (typeof rawPath !== 'string') {
    return fallback;
  }

  const trimmed = rawPath.trim();
  if (!trimmed || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }

  // Reject whitespace, backslashes, control characters, @ authority confusion, and encoded/double-encoded slashes
  if (
    /[\s\x00-\x1f\x7f\\]/.test(trimmed) ||
    /%2f|%5c|%25/i.test(trimmed)
  ) {
    return fallback;
  }

  const pathPartBeforeQuery = trimmed.split(/[?#]/, 1)[0] || '';
  if (pathPartBeforeQuery.includes('@') || pathPartBeforeQuery.includes(':')) {
    return fallback;
  }

  try {
    const parsed = new URL(trimmed, 'http://celestials.local');
    if (parsed.origin !== 'http://celestials.local') {
      return fallback;
    }

    const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    if (!normalized.startsWith('/') || normalized.startsWith('//')) {
      return fallback;
    }

    return normalized;
  } catch {
    return fallback;
  }
}

/**
 * Restricts email-verification redirect targets to an explicit allowlist of safe
 * internal application destinations after validating relative-path safety.
 */
export function sanitizeVerificationRedirectPath(
  rawPath: string | null | undefined,
  fallback = '/'
): string {
  const safePath = sanitizeRedirectPath(rawPath, '');
  if (!safePath) {
    return fallback;
  }

  const pathnameOnly = safePath.split(/[?#]/, 1)[0] || '/';
  const isAllowed = ALLOWED_VERIFICATION_REDIRECT_PREFIXES.some((prefix) => {
    if (prefix === '/') {
      return pathnameOnly === '/';
    }
    return pathnameOnly === prefix || pathnameOnly.startsWith(`${prefix}/`);
  });

  return isAllowed ? safePath : fallback;
}
