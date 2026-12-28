import nodemailer from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import { sanitizeErrorForLog, type SafeLogErrorSummary } from './validation';

const SIMPLE_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const DEFAULT_FROM_NAME = 'Celestials Healing';

export class SmtpConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmtpConfigurationError';
  }
}

export class EmailValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailValidationError';
  }
}

export class EmailDeliveryError extends Error {
  readonly safeDetails: SafeLogErrorSummary;

  constructor(message = 'Failed to send email', safeDetails: SafeLogErrorSummary = { name: 'Error' }) {
    super(message);
    this.name = 'EmailDeliveryError';
    this.safeDetails = safeDetails;
  }
}

export interface ValidatedSmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth: {
    user: string;
    pass: string;
  };
  from: {
    name: string;
    address: string;
  };
}

export interface EmailSendPayload {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
}

export interface EmailSendResult {
  success: true;
  messageId: string;
  accepted: string[];
  rejected: string[];
  fromAddress: string;
}

export interface SmtpTransporterLike {
  sendMail: (options: {
    from: { name: string; address: string };
    to: string | string[];
    subject: string;
    text?: string;
    html?: string;
    replyTo?: string;
  }) => Promise<{
    messageId?: unknown;
    accepted?: unknown;
    rejected?: unknown;
  }>;
  verify?: () => Promise<unknown>;
  close?: () => void;
}

export interface EmailServiceDependencies {
  env?: NodeJS.ProcessEnv;
  createTransport?: (options: SMTPTransport.Options) => SmtpTransporterLike;
}

function assertServerRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new SmtpConfigurationError('SMTP utilities are strictly server-only');
  }
}

function hasControlChars(value: string): boolean {
  return /[\x00-\x1f\x7f]/.test(value);
}

function isValidEmailAddress(email: string): boolean {
  return (
    email.length >= 3 &&
    email.length <= 254 &&
    !hasControlChars(email) &&
    SIMPLE_EMAIL_REGEX.test(email)
  );
}

/**
 * Validates and builds strictly server-side SMTP configuration from environment
 * variables. Enforces TLS 1.2+ certificate verification and STARTTLS on port 587.
 */
export function resolveSmtpConfig(
  env: NodeJS.ProcessEnv = process.env
): ValidatedSmtpConfig {
  assertServerRuntime();

  const missing: string[] = [];
  const rawHost = env.SMTP_HOST?.trim() ?? '';
  const rawPort = env.SMTP_PORT?.trim() ?? '';
  const rawSecure = env.SMTP_SECURE?.trim().toLowerCase();
  const rawUser = env.SMTP_USER?.trim() ?? '';
  const rawPass = env.SMTP_PASS ?? '';
  const rawFromEmail = env.SMTP_FROM_EMAIL?.trim() ?? '';
  const rawFromName = env.SMTP_FROM_NAME?.trim() ?? '';

  if (!rawHost) missing.push('SMTP_HOST');
  if (!rawPort) missing.push('SMTP_PORT');
  if (!rawUser) missing.push('SMTP_USER');
  if (!rawPass.trim()) missing.push('SMTP_PASS');
  if (!rawFromEmail) missing.push('SMTP_FROM_EMAIL');

  if (missing.length > 0) {
    throw new SmtpConfigurationError(
      `Missing required SMTP environment variables: ${missing.join(', ')}`
    );
  }

  if (/[\s\x00-\x1f\x7f]/.test(rawHost) || rawHost.includes('/') || rawHost.includes('@')) {
    throw new SmtpConfigurationError('Invalid SMTP_HOST configuration');
  }

  if (!/^\d+$/.test(rawPort)) {
    throw new SmtpConfigurationError('Invalid SMTP_PORT: must be an integer between 1 and 65535');
  }
  const port = Number.parseInt(rawPort, 10);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new SmtpConfigurationError('Invalid SMTP_PORT: must be between 1 and 65535');
  }

  let secure: boolean;
  if (rawSecure === undefined || rawSecure === '') {
    secure = port === 465;
  } else if (rawSecure === 'true') {
    secure = true;
  } else if (rawSecure === 'false') {
    secure = false;
  } else {
    throw new SmtpConfigurationError('Invalid SMTP_SECURE value: expected "true" or "false"');
  }

  if (port === 587 && secure) {
    throw new SmtpConfigurationError(
      'Invalid SMTP configuration: SMTP_PORT=587 requires STARTTLS with SMTP_SECURE=false'
    );
  }

  if (port === 465 && !secure) {
    throw new SmtpConfigurationError(
      'Invalid SMTP configuration: SMTP_PORT=465 requires SMTP_SECURE=true'
    );
  }

  if (port === 25 && !secure) {
    throw new SmtpConfigurationError(
      'Insecure SMTP configuration: plain unencrypted port 25 is disallowed'
    );
  }

  if (hasControlChars(rawUser)) {
    throw new SmtpConfigurationError('Invalid SMTP_USER configuration');
  }

  if (hasControlChars(rawPass)) {
    throw new SmtpConfigurationError('Invalid SMTP_PASS configuration');
  }

  if (!isValidEmailAddress(rawFromEmail)) {
    throw new SmtpConfigurationError('Invalid SMTP_FROM_EMAIL configuration');
  }

  const fromName = rawFromName || DEFAULT_FROM_NAME;
  if (hasControlChars(fromName) || fromName.length > 100) {
    throw new SmtpConfigurationError('Invalid SMTP_FROM_NAME configuration');
  }

  return {
    host: rawHost,
    port,
    secure,
    requireTLS: !secure,
    auth: {
      user: rawUser,
      pass: rawPass,
    },
    from: {
      name: fromName,
      address: rawFromEmail.toLowerCase(),
    },
  };
}

export function buildSmtpTransportOptions(
  config: ValidatedSmtpConfig
): SMTPTransport.Options {
  return {
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: config.requireTLS,
    ignoreTLS: false,
    auth: {
      user: config.auth.user,
      pass: config.auth.pass,
    },
    tls: {
      rejectUnauthorized: true,
      minVersion: 'TLSv1.2',
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  };
}

export function createSmtpTransporter(
  deps: EmailServiceDependencies = {}
): { config: ValidatedSmtpConfig; transporter: SmtpTransporterLike } {
  assertServerRuntime();

  const config = resolveSmtpConfig(deps.env ?? process.env);
  const options = buildSmtpTransportOptions(config);
  const factory =
    deps.createTransport ??
    ((opts: SMTPTransport.Options) =>
      nodemailer.createTransport(opts) as unknown as SmtpTransporterLike);

  return {
    config,
    transporter: factory(options),
  };
}

function normalizeRecipientList(rawTo: string | string[]): string[] {
  const candidates = Array.isArray(rawTo) ? rawTo : [rawTo];
  if (candidates.length === 0 || candidates.length > 50) {
    throw new EmailValidationError('Email recipients list is empty or exceeds maximum allowed count');
  }

  const normalized: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') {
      throw new EmailValidationError('Recipient email must be a string');
    }
    const trimmed = candidate.trim().toLowerCase();
    if (!isValidEmailAddress(trimmed)) {
      throw new EmailValidationError('Invalid recipient email address');
    }
    normalized.push(trimmed);
  }
  return normalized;
}

function validateSendPayload(payload: EmailSendPayload): {
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
} {
  if (!payload || typeof payload !== 'object') {
    throw new EmailValidationError('Email payload is required');
  }

  const to = normalizeRecipientList(payload.to);

  if (typeof payload.subject !== 'string') {
    throw new EmailValidationError('Email subject must be a string');
  }
  const subject = payload.subject.trim();
  if (!subject || subject.length > 200 || hasControlChars(subject)) {
    throw new EmailValidationError('Invalid email subject');
  }

  const text = typeof payload.text === 'string' ? payload.text : undefined;
  const html = typeof payload.html === 'string' ? payload.html : undefined;
  if (!text?.trim() && !html?.trim()) {
    throw new EmailValidationError('Email must include text or html content');
  }

  let replyTo: string | undefined;
  if (payload.replyTo !== undefined) {
    if (typeof payload.replyTo !== 'string' || !isValidEmailAddress(payload.replyTo.trim())) {
      throw new EmailValidationError('Invalid replyTo email address');
    }
    replyTo = payload.replyTo.trim().toLowerCase();
  }

  return { to, subject, text, html, replyTo };
}

function extractSafeSmtpError(
  error: unknown,
  config?: ValidatedSmtpConfig
): SafeLogErrorSummary {
  const base = sanitizeErrorForLog(error, { omitMessage: true });

  const responseCode =
    typeof error === 'object' &&
    error !== null &&
    'responseCode' in error &&
    typeof (error as { responseCode?: unknown }).responseCode === 'number'
      ? (error as { responseCode: number }).responseCode
      : undefined;

  const command =
    typeof error === 'object' &&
    error !== null &&
    'command' in error &&
    typeof (error as { command?: unknown }).command === 'string'
      ? (error as { command: string }).command.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24)
      : undefined;

  // Never include auth secrets, user, or base64 credentials in logs
  const safe: SafeLogErrorSummary & { responseCode?: number; command?: string } = {
    name: base.name,
    ...(base.statusCode !== undefined ? { statusCode: base.statusCode } : {}),
    ...(base.code !== undefined ? { code: base.code } : {}),
    ...(responseCode !== undefined ? { responseCode } : {}),
    ...(command ? { command } : {}),
  };

  if (config) {
    const serialized = JSON.stringify(safe);
    if (
      serialized.includes(config.auth.pass) ||
      serialized.includes(config.auth.user)
    ) {
      return { name: safe.name };
    }
  }

  return safe;
}

/**
 * Verifies SMTP transporter connectivity and TLS handshake safely without
 * exposing secrets in error logs or thrown errors.
 */
export async function verifySmtpConnection(
  deps: EmailServiceDependencies = {}
): Promise<boolean> {
  const { config, transporter } = createSmtpTransporter(deps);

  try {
    if (typeof transporter.verify === 'function') {
      await transporter.verify();
    }
    return true;
  } catch (error) {
    const safeDetails = extractSafeSmtpError(error, config);
    console.error('SMTP connection verification failed:', safeDetails);
    throw new EmailDeliveryError('SMTP verification failed', safeDetails);
  } finally {
    if (typeof transporter.close === 'function') {
      transporter.close();
    }
  }
}

/**
 * Sends an email via the validated SMTP transporter. Reuses strict TLS settings,
 * structured sender identity, header-injection guards, and redacted error logging.
 */
export async function sendEmail(
  payload: EmailSendPayload,
  deps: EmailServiceDependencies = {}
): Promise<EmailSendResult> {
  const validatedPayload = validateSendPayload(payload);
  const { config, transporter } = createSmtpTransporter(deps);

  try {
    const info = await transporter.sendMail({
      from: config.from,
      to: validatedPayload.to.length === 1 ? validatedPayload.to[0] : validatedPayload.to,
      subject: validatedPayload.subject,
      ...(validatedPayload.text !== undefined ? { text: validatedPayload.text } : {}),
      ...(validatedPayload.html !== undefined ? { html: validatedPayload.html } : {}),
      ...(validatedPayload.replyTo !== undefined ? { replyTo: validatedPayload.replyTo } : {}),
    });

    const accepted = Array.isArray(info?.accepted)
      ? info.accepted.map((v) => String(v))
      : validatedPayload.to;
    const rejected = Array.isArray(info?.rejected)
      ? info.rejected.map((v) => String(v))
      : [];

    return {
      success: true,
      messageId: typeof info?.messageId === 'string' ? info.messageId : '',
      accepted,
      rejected,
      fromAddress: config.from.address,
    };
  } catch (error) {
    const safeDetails = extractSafeSmtpError(error, config);
    console.error('SMTP send failed:', safeDetails);
    throw new EmailDeliveryError('Failed to send email', safeDetails);
  } finally {
    if (typeof transporter.close === 'function') {
      transporter.close();
    }
  }
}
