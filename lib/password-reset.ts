import {
  EmailValidationError,
  sendEmail,
  type EmailSendPayload,
  type EmailSendResult,
  type EmailServiceDependencies,
} from './email';
import {
  escapeHtml,
  generateVerificationToken,
  hashVerificationToken,
  resolveVerificationBaseUrl,
  validateVerificationToken,
  VerificationConfigError,
} from './email-verification';

export const MIN_PASSWORD_RESET_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const MAX_PASSWORD_RESET_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
export const DEFAULT_PASSWORD_RESET_TTL_MINUTES = 60;
export const DEFAULT_PASSWORD_RESET_TTL_MS =
  DEFAULT_PASSWORD_RESET_TTL_MINUTES * 60 * 1000; // 1 hour

export const PASSWORD_RESET_EMAIL_SUBJECT =
  'Reset your Celestials Healing password';

const SIMPLE_EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export interface PasswordResetTokenRecord {
  /** Single-use reset secret sent only in the email link. Never log or persist. */
  rawToken: string;
  /** SHA-256 hex digest stored in MongoDB. */
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  ttlMs: number;
}

export interface PasswordResetEmailInput {
  recipientEmail: string;
  recipientFirstName?: string | null;
  rawToken: string;
  expiresAt?: Date;
  ttlMs?: number;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}

export interface BuiltPasswordResetEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  resetUrl: string;
  expiresAt: Date;
}

function assertServerRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new VerificationConfigError(
      'Password reset utilities are strictly server-only'
    );
  }
}

function normalizeRecipientEmail(rawEmail: string): string {
  if (typeof rawEmail !== 'string') {
    throw new EmailValidationError('Recipient email must be a string');
  }
  const trimmed = rawEmail.trim().toLowerCase();
  if (
    trimmed.length < 3 ||
    trimmed.length > 254 ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    !SIMPLE_EMAIL_RE.test(trimmed)
  ) {
    throw new EmailValidationError('Invalid recipient email address');
  }
  return trimmed;
}

function normalizeDisplayName(rawName: string | null | undefined): string | null {
  if (typeof rawName !== 'string') return null;
  const cleaned = rawName.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  return cleaned ? cleaned.slice(0, 60) : null;
}

export function resolvePasswordResetTtlMs(options?: {
  ttlMs?: number;
  env?: NodeJS.ProcessEnv;
}): number {
  if (options?.ttlMs !== undefined) {
    if (
      typeof options.ttlMs !== 'number' ||
      !Number.isFinite(options.ttlMs) ||
      options.ttlMs < MIN_PASSWORD_RESET_TTL_MS ||
      options.ttlMs > MAX_PASSWORD_RESET_TTL_MS
    ) {
      throw new VerificationConfigError(
        'Password reset TTL must be between 5 minutes and 24 hours'
      );
    }
    return Math.floor(options.ttlMs);
  }

  const env = options?.env ?? process.env;
  const rawMinutes = env.PASSWORD_RESET_TTL_MINUTES?.trim();
  if (!rawMinutes) {
    return DEFAULT_PASSWORD_RESET_TTL_MS;
  }

  const parsedMinutes = Number(rawMinutes);
  if (!Number.isFinite(parsedMinutes)) {
    throw new VerificationConfigError(
      'Invalid PASSWORD_RESET_TTL_MINUTES configuration'
    );
  }

  const computedMs = Math.floor(parsedMinutes * 60 * 1000);
  if (
    computedMs < MIN_PASSWORD_RESET_TTL_MS ||
    computedMs > MAX_PASSWORD_RESET_TTL_MS
  ) {
    throw new VerificationConfigError(
      'PASSWORD_RESET_TTL_MINUTES must produce a TTL between 5 minutes and 24 hours'
    );
  }

  return computedMs;
}

export function createPasswordResetTokenRecord(options?: {
  ttlMs?: number;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): PasswordResetTokenRecord {
  assertServerRuntime();

  const issuedAt = options?.now ? new Date(options.now.getTime()) : new Date();
  if (Number.isNaN(issuedAt.getTime())) {
    throw new VerificationConfigError('Invalid timestamp supplied for password reset');
  }

  const ttlMs = resolvePasswordResetTtlMs({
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

export function buildPasswordResetUrl(options: {
  rawToken: unknown;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const normalizedToken = validateVerificationToken(options.rawToken);
  const origin = resolveVerificationBaseUrl({
    baseUrl: options.baseUrl,
    env: options.env,
  });

  const url = new URL('/reset-password', origin);
  url.searchParams.set('token', normalizedToken);
  return url.toString();
}

function formatResetDurationLabel(ttlMs: number): string {
  const totalMinutes = Math.max(1, Math.round(ttlMs / 60_000));
  if (totalMinutes < 60 || totalMinutes % 60 !== 0) {
    return `${totalMinutes} minute${totalMinutes === 1 ? '' : 's'}`;
  }
  const hours = Math.round(totalMinutes / 60);
  return `${hours} hour${hours === 1 ? '' : 's'}`;
}

export function buildPasswordResetEmail(
  input: PasswordResetEmailInput
): BuiltPasswordResetEmail {
  assertServerRuntime();

  const to = normalizeRecipientEmail(input.recipientEmail);
  const ttlMs = resolvePasswordResetTtlMs({
    ttlMs: input.ttlMs,
    env: input.env,
  });
  const expiresAt = input.expiresAt
    ? new Date(input.expiresAt.getTime())
    : new Date(Date.now() + ttlMs);

  if (Number.isNaN(expiresAt.getTime())) {
    throw new VerificationConfigError('Invalid expiration timestamp for password reset email');
  }

  const resetUrl = buildPasswordResetUrl({
    rawToken: input.rawToken,
    baseUrl: input.baseUrl,
    env: input.env,
  });

  const durationLabel = formatResetDurationLabel(ttlMs);
  const expiryUtcLabel = expiresAt.toUTCString();
  const displayName = normalizeDisplayName(input.recipientFirstName);
  const plainGreeting = displayName ? `Namaste ${displayName},` : 'Namaste,';
  const safeHtmlGreeting = displayName
    ? `Namaste ${escapeHtml(displayName)},`
    : 'Namaste,';
  const safeHtmlUrl = escapeHtml(resetUrl);
  const safeHtmlExpiry = escapeHtml(expiryUtcLabel);
  const safeHtmlDuration = escapeHtml(durationLabel);

  const text = [
    plainGreeting,
    '',
    'We received a request to reset the password for your Celestials Healing account.',
    'Open the link below to choose a new password:',
    '',
    resetUrl,
    '',
    `This single-use reset link expires in ${durationLabel} (at ${expiryUtcLabel}).`,
    '',
    'Did not request this reset?',
    'If you did not request a password reset, you can safely ignore this email. Your existing password will remain unchanged.',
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
    `  <title>${escapeHtml(PASSWORD_RESET_EMAIL_SUBJECT)}</title>`,
    '</head>',
    '<body style="margin:0;padding:0;background-color:#fdf5e9;font-family:Georgia, \'Times New Roman\', serif;color:#2c2c2c;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fdf5e9;padding:32px 16px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e6d5b8;border-radius:16px;overflow:hidden;">',
    '          <tr>',
    '            <td style="background-color:#4a1708;padding:24px 28px;text-align:center;">',
    '              <h1 style="margin:0;font-size:24px;font-weight:bold;font-style:italic;color:#f6cf92;letter-spacing:0.4px;">Celestials Healing</h1>',
    '              <p style="margin:6px 0 0;font-size:13px;color:#fdf5e9;">Password Reset Request</p>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="padding:28px;font-family:Arial, Helvetica, sans-serif;font-size:15px;line-height:1.6;color:#2c2c2c;">',
    `              <p style="margin:0 0 16px;font-size:16px;color:#4a1a11;"><strong>${safeHtmlGreeting}</strong></p>`,
    '              <p style="margin:0 0 16px;">We received a request to reset your Celestials Healing account password. Click the button below to choose a new password.</p>',
    '              <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;">',
    '                <tr>',
    '                  <td align="center" style="border-radius:9999px;background-color:#4a1a11;">',
    `                    <a href="${safeHtmlUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 28px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:9999px;">Reset Password</a>`,
    '                  </td>',
    '                </tr>',
    '              </table>',
    `              <p style="margin:0 0 14px;font-size:13px;color:#494949;">This one-time reset link expires in <strong>${safeHtmlDuration}</strong> (at ${safeHtmlExpiry}).</p>`,
    '              <p style="margin:0 0 8px;font-size:13px;color:#494949;">If the button above does not work, copy and paste this link into your browser:</p>',
    `              <p style="margin:0 0 20px;font-size:12px;word-break:break-all;color:#4a1a11;">${safeHtmlUrl}</p>`,
    '              <hr style="border:none;border-top:1px solid #efe4d2;margin:20px 0;">',
    '              <p style="margin:0;font-size:12px;color:#494949;"><strong>Did not request this reset?</strong> If you did not ask to reset your password, you can safely ignore this message. Your existing password will not be changed.</p>',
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
    subject: PASSWORD_RESET_EMAIL_SUBJECT,
    text,
    html,
    resetUrl,
    expiresAt,
  };
}

export async function sendPasswordResetEmail(
  input: PasswordResetEmailInput,
  deps: EmailServiceDependencies = {}
): Promise<EmailSendResult> {
  const emailPayload = buildPasswordResetEmail({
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
