import crypto from 'node:crypto';
import {
  EmailValidationError,
  sendEmail,
  type EmailSendPayload,
  type EmailSendResult,
  type EmailServiceDependencies,
} from './email';
import { sanitizeVerificationRedirectPath } from './password-policy';

export const EMAIL_VERIFICATION_TOKEN_BYTES = 32;
export const EMAIL_VERIFICATION_TOKEN_HEX_LENGTH = EMAIL_VERIFICATION_TOKEN_BYTES * 2;
export const EMAIL_VERIFICATION_HASH_HEX_LENGTH = 64;

export const MIN_VERIFICATION_TOKEN_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_VERIFICATION_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const DEFAULT_VERIFICATION_TOKEN_TTL_HOURS = 24;
export const DEFAULT_VERIFICATION_TOKEN_TTL_MS =
  DEFAULT_VERIFICATION_TOKEN_TTL_HOURS * 60 * 60 * 1000; // 24 hours

export const VERIFICATION_EMAIL_SUBJECT =
  'Verify your Celestials Healing email address';

const HEX_64_RE = /^[a-f0-9]{64}$/;
const HEX_64_CASE_INSENSITIVE_RE = /^[a-f0-9]{64}$/i;
const SIMPLE_EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

export type VerificationTokenErrorCode =
  | 'MISSING_TOKEN'
  | 'INVALID_TOKEN_FORMAT'
  | 'INVALID_TOKEN_HASH';

export class VerificationTokenError extends Error {
  readonly code: VerificationTokenErrorCode;

  constructor(code: VerificationTokenErrorCode, message: string) {
    super(message);
    this.name = 'VerificationTokenError';
    this.code = code;
  }
}

export class VerificationConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VerificationConfigError';
  }
}

export interface VerificationTokenRecord {
  /** Secret single-use token sent strictly in the user's verification email. Never log or persist. */
  rawToken: string;
  /** One-way SHA-256 hex digest suitable for database storage. */
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  ttlMs: number;
}

export interface VerificationTokenMatchInput {
  rawToken: unknown;
  storedTokenHash: unknown;
  expiresAt: Date | string | number | null | undefined;
  isAlreadyVerified?: boolean;
  now?: Date;
}

export type VerificationTokenMatchResult =
  | { valid: true; tokenHash: string }
  | { valid: false; reason: 'invalid' | 'expired' | 'already_verified' };

export interface VerificationEmailInput {
  recipientEmail: string;
  recipientFirstName?: string | null;
  rawToken: string;
  expiresAt?: Date;
  ttlMs?: number;
  redirectTo?: string | null;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}

export interface BuiltVerificationEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  verificationUrl: string;
  expiresAt: Date;
}

function assertServerRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new VerificationConfigError(
      'Email verification utilities are strictly server-only'
    );
  }
}

function hasControlChars(value: string): boolean {
  return /[\x00-\x1f\x7f]/.test(value);
}

/**
 * Escapes dynamic text before embedding in HTML email templates to prevent HTML injection.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeDisplayName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== 'string') {
    return null;
  }
  const cleaned = rawName.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.slice(0, 60);
}

function normalizeRecipientEmail(rawEmail: string): string {
  if (typeof rawEmail !== 'string') {
    throw new EmailValidationError('Recipient email must be a string');
  }
  const trimmed = rawEmail.trim().toLowerCase();
  if (
    trimmed.length < 3 ||
    trimmed.length > 254 ||
    hasControlChars(trimmed) ||
    !SIMPLE_EMAIL_RE.test(trimmed)
  ) {
    throw new EmailValidationError('Invalid recipient email address');
  }
  return trimmed;
}

/**
 * Resolves verification token lifetime in milliseconds (defaults to 24 hours).
 * Optionally reads `EMAIL_VERIFICATION_TTL_HOURS` when `ttlMs` is not explicitly supplied.
 */
export function resolveVerificationTokenTtlMs(options?: {
  ttlMs?: number;
  env?: NodeJS.ProcessEnv;
}): number {
  if (options?.ttlMs !== undefined) {
    if (
      typeof options.ttlMs !== 'number' ||
      !Number.isFinite(options.ttlMs) ||
      options.ttlMs < MIN_VERIFICATION_TOKEN_TTL_MS ||
      options.ttlMs > MAX_VERIFICATION_TOKEN_TTL_MS
    ) {
      throw new VerificationConfigError(
        'Verification token TTL must be between 5 minutes and 7 days'
      );
    }
    return Math.floor(options.ttlMs);
  }

  const env = options?.env ?? process.env;
  const rawHours = env.EMAIL_VERIFICATION_TTL_HOURS?.trim();
  if (!rawHours) {
    return DEFAULT_VERIFICATION_TOKEN_TTL_MS;
  }

  const parsedHours = Number(rawHours);
  if (!Number.isFinite(parsedHours)) {
    throw new VerificationConfigError(
      'Invalid EMAIL_VERIFICATION_TTL_HOURS configuration'
    );
  }

  const computedMs = Math.floor(parsedHours * 60 * 60 * 1000);
  if (
    computedMs < MIN_VERIFICATION_TOKEN_TTL_MS ||
    computedMs > MAX_VERIFICATION_TOKEN_TTL_MS
  ) {
    throw new VerificationConfigError(
      'EMAIL_VERIFICATION_TTL_HOURS must produce a TTL between 5 minutes and 7 days'
    );
  }

  return computedMs;
}

/**
 * Generates a 256-bit cryptographically random verification token (64 lowercase hex chars).
 */
export function generateVerificationToken(): string {
  assertServerRuntime();
  return crypto.randomBytes(EMAIL_VERIFICATION_TOKEN_BYTES).toString('hex');
}

/**
 * Checks whether an untrusted input matches the strict 64-hex verification token format
 * without whitespace, control characters, or URL fragments.
 */
export function isValidVerificationTokenFormat(token: unknown): token is string {
  return typeof token === 'string' && HEX_64_CASE_INSENSITIVE_RE.test(token);
}

/**
 * Validates an untrusted verification token without ever echoing it in thrown errors.
 */
export function validateVerificationToken(rawToken: unknown): string {
  if (rawToken === undefined || rawToken === null || rawToken === '') {
    throw new VerificationTokenError(
      'MISSING_TOKEN',
      'Verification token is required'
    );
  }

  if (typeof rawToken !== 'string' || !HEX_64_CASE_INSENSITIVE_RE.test(rawToken)) {
    throw new VerificationTokenError(
      'INVALID_TOKEN_FORMAT',
      'Invalid verification token format'
    );
  }

  return rawToken.toLowerCase();
}

/**
 * Computes the deterministic SHA-256 hex digest of a validated verification token.
 */
export function hashVerificationToken(rawToken: unknown): string {
  assertServerRuntime();
  const normalized = validateVerificationToken(rawToken);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Creates a fresh single-use verification token pair (`rawToken` + `tokenHash`) and expiration timestamp.
 */
export function createVerificationTokenRecord(options?: {
  ttlMs?: number;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): VerificationTokenRecord {
  assertServerRuntime();

  const issuedAt = options?.now ? new Date(options.now.getTime()) : new Date();
  if (Number.isNaN(issuedAt.getTime())) {
    throw new VerificationConfigError('Invalid timestamp supplied for verification token');
  }

  const ttlMs = resolveVerificationTokenTtlMs({
    ttlMs: options?.ttlMs,
    env: options?.env,
  });

  const rawToken = generateVerificationToken();
  const tokenHash = hashVerificationToken(rawToken);
  const expiresAt = new Date(issuedAt.getTime() + ttlMs);

  return {
    rawToken,
    tokenHash,
    issuedAt,
    expiresAt,
    ttlMs,
  };
}

/**
 * Parses and checks whether a verification token expiry timestamp has elapsed.
 * Missing, null, or malformed expiry dates fail closed and are treated as expired.
 */
export function isVerificationTokenExpired(
  expiresAt: Date | string | number | null | undefined,
  now: Date = new Date()
): boolean {
  if (expiresAt === null || expiresAt === undefined) {
    return true;
  }

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    return true;
  }

  const parsedExpiry =
    expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  const expiryMs = parsedExpiry.getTime();
  if (!Number.isFinite(expiryMs)) {
    return true;
  }

  // Exact expiry boundary is treated as expired (consistent with MongoDB `{ $gt: now }`).
  return nowMs >= expiryMs;
}

/**
 * Safely compares a candidate verification token against a stored SHA-256 hash using
 * constant-time comparison and checks expiry / already-verified state.
 */
export function verifyTokenMatchAndExpiry(
  input: VerificationTokenMatchInput
): VerificationTokenMatchResult {
  let candidateHash: string;
  try {
    candidateHash = hashVerificationToken(input.rawToken);
  } catch {
    return { valid: false, reason: 'invalid' };
  }

  if (
    typeof input.storedTokenHash !== 'string' ||
    !HEX_64_RE.test(input.storedTokenHash)
  ) {
    return { valid: false, reason: 'invalid' };
  }

  const candidateBuf = Buffer.from(candidateHash, 'hex');
  const storedBuf = Buffer.from(input.storedTokenHash, 'hex');
  if (
    candidateBuf.length !== storedBuf.length ||
    !crypto.timingSafeEqual(candidateBuf, storedBuf)
  ) {
    return { valid: false, reason: 'invalid' };
  }

  if (input.isAlreadyVerified) {
    return { valid: false, reason: 'already_verified' };
  }

  if (isVerificationTokenExpired(input.expiresAt, input.now)) {
    return { valid: false, reason: 'expired' };
  }

  return { valid: true, tokenHash: candidateHash };
}

/**
 * Resolves the canonical trusted site origin for verification links from
 * `NEXT_PUBLIC_SITE_URL` (or explicit `baseUrl`), requiring HTTPS in production.
 */
export function resolveVerificationBaseUrl(options?: {
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}): string {
  assertServerRuntime();

  const env = options?.env ?? process.env;
  const rawUrl = (options?.baseUrl ?? env.NEXT_PUBLIC_SITE_URL ?? '').trim();

  if (
    !rawUrl ||
    rawUrl === '*' ||
    rawUrl.toLowerCase() === 'null' ||
    /[\s\x00-\x1f\x7f]/.test(rawUrl)
  ) {
    throw new VerificationConfigError(
      'Site URL configuration (NEXT_PUBLIC_SITE_URL) is missing or invalid'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new VerificationConfigError(
      'Site URL configuration (NEXT_PUBLIC_SITE_URL) must be a valid URL'
    );
  }

  if (parsed.username || parsed.password) {
    throw new VerificationConfigError(
      'Site URL configuration must not contain embedded credentials'
    );
  }

  if (parsed.search || parsed.hash || parsed.pathname !== '/') {
    throw new VerificationConfigError(
      'Site URL configuration must be an origin without query, hash, or subpaths'
    );
  }

  const isProd = env.NODE_ENV === 'production';
  if (isProd) {
    if (parsed.protocol !== 'https:') {
      throw new VerificationConfigError(
        'Production site URL (NEXT_PUBLIC_SITE_URL) must use HTTPS'
      );
    }
  } else {
    const hostname = parsed.hostname.toLowerCase();
    const isHttpLoopback =
      parsed.protocol === 'http:' && LOOPBACK_HOSTNAMES.has(hostname);
    if (parsed.protocol !== 'https:' && !isHttpLoopback) {
      throw new VerificationConfigError(
        'Non-production HTTP site URLs are restricted to loopback hosts; use HTTPS otherwise'
      );
    }
  }

  if (!parsed.origin || parsed.origin === 'null') {
    throw new VerificationConfigError('Invalid site URL origin');
  }

  return parsed.origin;
}

/**
 * Constructs a safe verification page URL (`/verify-email?token=...`) without
 * trusting incoming Host headers or allowing open redirect targets.
 */
export function buildVerificationUrl(options: {
  rawToken: unknown;
  redirectTo?: string | null;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const normalizedToken = validateVerificationToken(options.rawToken);
  const origin = resolveVerificationBaseUrl({
    baseUrl: options.baseUrl,
    env: options.env,
  });

  const url = new URL('/verify-email', origin);
  url.searchParams.set('token', normalizedToken);

  if (options.redirectTo !== undefined && options.redirectTo !== null) {
    const safeRedirect = sanitizeVerificationRedirectPath(options.redirectTo, '');
    if (safeRedirect && safeRedirect !== '/') {
      url.searchParams.set('redirect', safeRedirect);
    }
  }

  return url.toString();
}

function formatExpiryDurationLabel(ttlMs: number): string {
  const totalMinutes = Math.max(1, Math.round(ttlMs / 60_000));
  if (totalMinutes < 60) {
    return `${totalMinutes} minute${totalMinutes === 1 ? '' : 's'}`;
  }
  const hours = Math.round(totalMinutes / 60);
  if (hours <= 24 || hours % 24 !== 0) {
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'}`;
}

/**
 * Builds branded plain-text and HTML verification emails for Celestials Healing
 * with dynamic values escaped and zero remote assets or tracking scripts.
 */
export function buildVerificationEmail(
  input: VerificationEmailInput
): BuiltVerificationEmail {
  assertServerRuntime();

  const to = normalizeRecipientEmail(input.recipientEmail);
  const ttlMs = resolveVerificationTokenTtlMs({
    ttlMs: input.ttlMs,
    env: input.env,
  });
  const expiresAt = input.expiresAt
    ? new Date(input.expiresAt.getTime())
    : new Date(Date.now() + ttlMs);

  if (Number.isNaN(expiresAt.getTime())) {
    throw new VerificationConfigError('Invalid expiration timestamp for verification email');
  }

  const verificationUrl = buildVerificationUrl({
    rawToken: input.rawToken,
    redirectTo: input.redirectTo,
    baseUrl: input.baseUrl,
    env: input.env,
  });

  const expiryDurationLabel = formatExpiryDurationLabel(ttlMs);
  const expiryUtcLabel = expiresAt.toUTCString();
  const displayName = normalizeDisplayName(input.recipientFirstName);
  const plainGreeting = displayName ? `Namaste ${displayName},` : 'Namaste,';
  const safeHtmlGreeting = displayName
    ? `Namaste ${escapeHtml(displayName)},`
    : 'Namaste,';
  const safeHtmlUrl = escapeHtml(verificationUrl);
  const safeHtmlExpiry = escapeHtml(expiryUtcLabel);
  const safeHtmlDuration = escapeHtml(expiryDurationLabel);

  const text = [
    plainGreeting,
    '',
    'Thank you for creating an account with Celestials Healing.',
    'Please confirm your email address by opening the link below and completing verification on the page:',
    '',
    verificationUrl,
    '',
    `This verification link expires in ${expiryDurationLabel} (at ${expiryUtcLabel}) and can only be used once.`,
    '',
    'Did not request this email?',
    'If you did not create a Celestials Healing account or request email verification, you can safely ignore this message. Your email address will remain unverified unless confirmed.',
    '',
    'Warm regards,',
    'Celestials Healing',
  ].join('\n');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${escapeHtml(VERIFICATION_EMAIL_SUBJECT)}</title>`,
    '</head>',
    '<body style="margin:0;padding:0;background-color:#fdf5e9;font-family:Georgia, \'Times New Roman\', serif;color:#2c2c2c;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fdf5e9;padding:32px 16px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e6d5b8;border-radius:16px;overflow:hidden;">',
    '          <tr>',
    '            <td style="background-color:#4a1708;padding:24px 28px;text-align:center;">',
    '              <h1 style="margin:0;font-size:24px;font-weight:bold;font-style:italic;color:#f6cf92;letter-spacing:0.4px;">Celestials Healing</h1>',
    '              <p style="margin:6px 0 0;font-size:13px;color:#fdf5e9;">Verify Your Email Address</p>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="padding:28px;font-family:Arial, Helvetica, sans-serif;font-size:15px;line-height:1.6;color:#2c2c2c;">',
    `              <p style="margin:0 0 16px;font-size:16px;color:#4a1a11;"><strong>${safeHtmlGreeting}</strong></p>`,
    '              <p style="margin:0 0 16px;">Thank you for joining Celestials Healing. Please confirm your email address using the button below to complete your verification.</p>',
    '              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">',
    '                <tr>',
    '                  <td align="center" style="border-radius:9999px;background-color:#4a1a11;">',
    `                    <a href="${safeHtmlUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:9999px;">Verify Email Address</a>`,
    '                  </td>',
    '                </tr>',
    '              </table>',
    `              <p style="margin:0 0 14px;font-size:13px;color:#494949;">This one-time verification link expires in <strong>${safeHtmlDuration}</strong> (at ${safeHtmlExpiry}).</p>`,
    '              <p style="margin:0 0 8px;font-size:13px;color:#494949;">If the button above does not work, copy and paste this link into your browser:</p>',
    `              <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#4a1a11;">${safeHtmlUrl}</p>`,
    '              <hr style="border:none;border-top:1px solid #efe4d2;margin:20px 0;">',
    '              <p style="margin:0;font-size:12px;color:#494949;"><strong>Did not request this email?</strong> If you did not create an account with Celestials Healing or request verification, you can safely ignore this message. Your account will not be verified unless you confirm on the verification page.</p>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="background-color:#fdf5e9;padding:16px 28px;text-align:center;font-family:Arial, Helvetica, sans-serif;font-size:12px;color:#494949;">',
    '              Celestials Healing &middot; Holistic Wellness &amp; Spiritual Guidance',
    '            </td>',
    '          </tr>',
    '        </table>',
    '      </td>',
    '    </tr>',
    '  </table>',
    '</body>',
    '</html>',
  ].join('\n');

  return {
    to,
    subject: VERIFICATION_EMAIL_SUBJECT,
    text,
    html,
    verificationUrl,
    expiresAt,
  };
}

/**
 * Constructs a branded verification email and dispatches it via `lib/email.ts`.
 * Never logs the raw verification token or verification URL.
 */
export async function sendVerificationEmail(
  input: VerificationEmailInput,
  deps: EmailServiceDependencies = {}
): Promise<EmailSendResult> {
  const emailPayload = buildVerificationEmail({
    ...input,
    env: input.env ?? deps.env,
  });

  const payload: EmailSendPayload = {
    to: emailPayload.to,
    subject: emailPayload.subject,
    text: emailPayload.text,
    html: emailPayload.html,
  };

  return sendEmail(payload, deps);
}

/**
 * Adds a jittered timing floor when an anti-enumeration branch skips real SMTP
 * network delivery, reducing timing side-channels without stalling unit tests.
 */
export async function applyTimingEqualizationDelay(options: {
  enabled: boolean;
  minDelayMs?: number;
  maxDelayMs?: number;
}): Promise<void> {
  if (!options.enabled) {
    return;
  }
  const minMs = options.minDelayMs ?? 250;
  const maxMs = options.maxDelayMs ?? 450;
  const delayMs = crypto.randomInt(minMs, maxMs + 1);
  await new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });
}
