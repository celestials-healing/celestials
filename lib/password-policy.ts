export const MAX_SIGNUP_PASSWORD_BYTES = 72;

export const PASSWORD_REQUIREMENTS_HINT =
  'Must be at least 8 characters (max 72 UTF-8 bytes) and include uppercase, lowercase, and a number.';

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

/**
 * Validates that a post-login/post-signup redirect target is a safe relative internal path.
 * Rejects external URLs, protocol-relative URLs, backslashes, encoded slashes, and malformed inputs.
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

  // Reject backslashes, control characters, @ authority confusion, and percent-encoded slashes
  if (
    /[\x00-\x1f\x7f\\]/.test(trimmed) ||
    /%2f|%5c/i.test(trimmed)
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
