import { NextResponse } from 'next/server';
import {
  getUtf8ByteLength,
  MAX_SIGNUP_PASSWORD_BYTES,
  validatePasswordComplexity,
} from './password-policy';

export { getUtf8ByteLength, MAX_SIGNUP_PASSWORD_BYTES };

export interface SignupData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  subscribeNewsletter?: boolean;
}

export interface LoginData {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface ValidationError {
  field: string;
  message: string;
}

export type ParsedJsonObjectResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: NextResponse };

export const DEFAULT_MAX_JSON_BODY_BYTES = 64 * 1024;
export const WEBHOOK_MAX_BODY_BYTES = 512 * 1024;
export const CATALOG_MAX_JSON_BODY_BYTES = 28 * 1024 * 1024;

export interface SafeLogErrorSummary {
  name: string;
  statusCode?: number;
  code?: string;
  message?: string;
}

const SENSITIVE_LOG_PATTERNS: RegExp[] = [
  /\bBearer\s+\S+/gi,
  /\brzp_(?:test|live)_[A-Za-z0-9_]+/gi,
  /\bmongodb(?:\+srv)?:\/\/\S+/gi,
  /\b(?:secret|password|passwd|token|authorization|auth|api[-_]?key|key[-_]?secret|signature)\s*[:=]\s*(?:Bearer\s+)?\S+/gi,
];

/**
 * Extracts only safe diagnostic fields from an unknown error without exposing raw
 * gateway SDK objects, request headers, credentials, or tokens.
 */
export function sanitizeErrorForLog(
  error: unknown,
  options?: { omitMessage?: boolean }
): SafeLogErrorSummary {
  if (typeof error !== 'object' || error === null) {
    return {
      name: typeof error,
      ...(options?.omitMessage ? {} : { message: String(error).slice(0, 120) }),
    };
  }

  const errObj = error as {
    name?: unknown;
    statusCode?: unknown;
    status?: unknown;
    code?: unknown;
    message?: unknown;
    error?: { code?: unknown };
  };

  const name =
    typeof errObj.name === 'string' && errObj.name.trim()
      ? errObj.name.trim().slice(0, 64)
      : 'Error';

  const statusRaw =
    typeof errObj.statusCode === 'number'
      ? errObj.statusCode
      : typeof errObj.status === 'number'
        ? errObj.status
        : undefined;
  const statusCode =
    typeof statusRaw === 'number' && Number.isInteger(statusRaw) && statusRaw >= 100 && statusRaw <= 599
      ? statusRaw
      : undefined;

  const rawCode =
    typeof errObj.code === 'string'
      ? errObj.code
      : typeof errObj.error?.code === 'string'
        ? errObj.error.code
        : undefined;
  const code =
    rawCode && /^[A-Za-z0-9_.-]{1,64}$/.test(rawCode.trim())
      ? rawCode.trim()
      : undefined;

  let message: string | undefined;
  if (!options?.omitMessage && typeof errObj.message === 'string' && errObj.message.trim()) {
    let sanitized = errObj.message.trim();
    for (const pattern of SENSITIVE_LOG_PATTERNS) {
      sanitized = sanitized.replace(pattern, '[REDACTED]');
    }
    message = sanitized.slice(0, 160);
  }

  return {
    name,
    ...(statusCode !== undefined ? { statusCode } : {}),
    ...(code !== undefined ? { code } : {}),
    ...(message !== undefined ? { message } : {}),
  };
}

export type BoundedTextReadResult =
  | { ok: true; text: string }
  | { ok: false; response: NextResponse };

function createPayloadTooLargeResponse(options?: {
  errorKey?: 'message' | 'error';
  extraPayload?: Record<string, unknown>;
}): NextResponse {
  const errorKey = options?.errorKey ?? 'message';
  return NextResponse.json(
    {
      ...(options?.extraPayload ?? {}),
      success: false,
      [errorKey]: 'Request payload too large',
    },
    { status: 413 }
  );
}

/**
 * Reads a request body as UTF-8 text while strictly enforcing maxBytes regardless
 * of missing or inaccurate Content-Length headers.
 */
export async function readBoundedRequestText(
  request: {
    headers?: { get?: (name: string) => string | null } | null;
    body?: ReadableStream<Uint8Array> | null;
    text?: () => Promise<string>;
  },
  options?: {
    maxBytes?: number;
    errorKey?: 'message' | 'error';
    extraPayload?: Record<string, unknown>;
  }
): Promise<BoundedTextReadResult> {
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_JSON_BODY_BYTES;
  const contentLengthRaw = request.headers?.get?.('content-length');
  if (typeof contentLengthRaw === 'string' && /^\d+$/.test(contentLengthRaw.trim())) {
    const declaredLength = Number.parseInt(contentLengthRaw.trim(), 10);
    if (Number.isSafeInteger(declaredLength) && declaredLength > maxBytes) {
      return {
        ok: false,
        response: createPayloadTooLargeResponse(options),
      };
    }
  }

  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            return {
              ok: false,
              response: createPayloadTooLargeResponse(options),
            };
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    return {
      ok: true,
      text: Buffer.concat(chunks, totalBytes).toString('utf8'),
    };
  }

  if (typeof request.text === 'function') {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
      return {
        ok: false,
        response: createPayloadTooLargeResponse(options),
      };
    }
    return { ok: true, text: rawText };
  }

  return { ok: true, text: '' };
}

/**
 * Parses a JSON request body safely with strict size bounds and guarantees a
 * non-array plain JSON object.
 */
export async function parseJsonObjectBody(
  request: {
    headers?: { get?: (name: string) => string | null } | null;
    body?: ReadableStream<Uint8Array> | null;
    text?: () => Promise<string>;
    json: () => Promise<unknown>;
  },
  options?: { errorKey?: 'message' | 'error'; maxBytes?: number }
): Promise<ParsedJsonObjectResult> {
  const errorKey = options?.errorKey ?? 'message';
  const maxBytes = options?.maxBytes ?? DEFAULT_MAX_JSON_BODY_BYTES;
  let rawBody: unknown;

  const canReadBoundedText =
    (request.body && typeof request.body.getReader === 'function') ||
    typeof request.text === 'function';

  if (canReadBoundedText) {
    let textResult: BoundedTextReadResult;
    try {
      textResult = await readBoundedRequestText(request, { maxBytes, errorKey });
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            [errorKey]: 'Invalid JSON payload',
            ...(errorKey === 'message'
              ? { errors: [{ field: 'general', message: 'Malformed JSON in request body' }] }
              : {}),
          },
          { status: 400 }
        ),
      };
    }

    if (!textResult.ok) {
      return textResult;
    }

    try {
      rawBody = JSON.parse(textResult.text);
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            [errorKey]: 'Invalid JSON payload',
            ...(errorKey === 'message'
              ? { errors: [{ field: 'general', message: 'Malformed JSON in request body' }] }
              : {}),
          },
          { status: 400 }
        ),
      };
    }
  } else {
    try {
      rawBody = await request.json();
    } catch {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            [errorKey]: 'Invalid JSON payload',
            ...(errorKey === 'message'
              ? { errors: [{ field: 'general', message: 'Malformed JSON in request body' }] }
              : {}),
          },
          { status: 400 }
        ),
      };
    }
  }

  if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          [errorKey]: 'Invalid request body',
          ...(errorKey === 'message'
            ? { errors: [{ field: 'general', message: 'Request body must be a JSON object' }] }
            : {}),
        },
        { status: 400 }
      ),
    };
  }

  return { ok: true, data: rawBody as Record<string, unknown> };
}

// Enhanced email validation
function isValidEmail(email: string): boolean {
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  return emailRegex.test(email);
}

// Enhanced password validation for signup (enforces bcryptjs 72-byte UTF-8 ceiling)
function isValidPassword(password: string): { valid: boolean; errors: string[] } {
  return validatePasswordComplexity(password);
}

// Validate signup data
export function validateSignupData(data: SignupData | Record<string, unknown>): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push({ field: 'general', message: 'Invalid request body' });
    return errors;
  }

  const record = data as Record<string, unknown>;

  // First name validation
  const firstName = typeof record.firstName === 'string' ? record.firstName.trim() : '';
  if (typeof record.firstName !== 'string' || !firstName) {
    errors.push({ field: 'firstName', message: 'First name is required' });
  } else if (firstName.length < 2) {
    errors.push({ field: 'firstName', message: 'First name must be at least 2 characters' });
  } else if (firstName.length > 50) {
    errors.push({ field: 'firstName', message: 'First name cannot exceed 50 characters' });
  }

  // Last name validation
  const lastName = typeof record.lastName === 'string' ? record.lastName.trim() : '';
  if (typeof record.lastName !== 'string' || !lastName) {
    errors.push({ field: 'lastName', message: 'Last name is required' });
  } else if (lastName.length < 2) {
    errors.push({ field: 'lastName', message: 'Last name must be at least 2 characters' });
  } else if (lastName.length > 50) {
    errors.push({ field: 'lastName', message: 'Last name cannot exceed 50 characters' });
  }

  // Email validation
  const email = typeof record.email === 'string' ? record.email.trim() : '';
  if (typeof record.email !== 'string' || !email) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else if (email.length > 254 || !isValidEmail(email)) {
    errors.push({ field: 'email', message: 'Please enter a valid email address' });
  }

  // Password validation
  if (typeof record.password !== 'string' || !record.password) {
    errors.push({ field: 'password', message: 'Password is required' });
  } else {
    const passwordValidation = isValidPassword(record.password);
    if (!passwordValidation.valid) {
      passwordValidation.errors.forEach((error) => {
        errors.push({ field: 'password', message: error });
      });
    }
  }

  // Confirm password validation
  if (
    typeof record.confirmPassword !== 'string' ||
    record.password !== record.confirmPassword
  ) {
    errors.push({ field: 'confirmPassword', message: 'Passwords do not match' });
  }

  if (
    record.subscribeNewsletter !== undefined &&
    typeof record.subscribeNewsletter !== 'boolean'
  ) {
    errors.push({ field: 'subscribeNewsletter', message: 'subscribeNewsletter must be a boolean' });
  }

  return errors;
}

// Validate login data (does not enforce signup byte limit so existing accounts can sign in)
export function validateLoginData(data: LoginData | Record<string, unknown>): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push({ field: 'general', message: 'Invalid request body' });
    return errors;
  }

  const record = data as Record<string, unknown>;

  const email = typeof record.email === 'string' ? record.email.trim() : '';
  if (typeof record.email !== 'string' || !email) {
    errors.push({ field: 'email', message: 'Email is required' });
  } else if (email.length > 254 || !isValidEmail(email)) {
    errors.push({ field: 'email', message: 'Please enter a valid email address' });
  }

  if (typeof record.password !== 'string' || !record.password) {
    errors.push({ field: 'password', message: 'Password is required' });
  }

  if (record.rememberMe !== undefined && typeof record.rememberMe !== 'boolean') {
    errors.push({ field: 'rememberMe', message: 'rememberMe must be a boolean' });
  }

  return errors;
}
