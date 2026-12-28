import { NextRequest, NextResponse } from 'next/server';
import User from '@/models/User';
import { withAuthNoStoreHeaders } from './auth';
import { enforceCsrfProtection } from './csrf';
import { type EmailSendResult, type EmailServiceDependencies } from './email';
import {
  applyTimingEqualizationDelay,
  createVerificationTokenRecord,
  hashVerificationToken,
  sendVerificationEmail,
  type VerificationEmailInput,
} from './email-verification';
import { connectToDatabase } from './mongodb';
import {
  isValidEmailAddress,
  sanitizeVerificationRedirectPath,
} from './password-policy';
import {
  enforceRateLimits,
  getTrustedClientIp,
  RATE_LIMIT_POLICIES,
  type RateLimitStoreDeps,
} from './rate-limit';
import {
  DEFAULT_MAX_JSON_BODY_BYTES,
  parseJsonObjectBody,
  sanitizeErrorForLog,
} from './validation';

export const GENERIC_VERIFY_ERROR_MESSAGE =
  'This verification link is invalid or has expired. Please request a new verification email.';

export const GENERIC_VERIFY_SUCCESS_MESSAGE =
  'Your email address has been verified successfully.';

export const GENERIC_RESEND_SUCCESS_MESSAGE =
  'If an eligible unverified account exists for that email, verification instructions have been sent.';

export interface ConsumedVerificationUser {
  id: string;
  isVerified: boolean;
  verifiedAt?: Date;
}

export interface RotatedVerificationUser {
  id: string;
  email: string;
  firstName?: string;
}

export interface VerificationPersistenceStore {
  consumeByTokenHash: (
    tokenHash: string,
    now: Date
  ) => Promise<ConsumedVerificationUser | null>;
  rotateForUnverifiedUser: (input: {
    email: string;
    tokenHash: string;
    expiresAt: Date;
  }) => Promise<RotatedVerificationUser | null>;
}

export interface VerificationServiceDependencies {
  store?: VerificationPersistenceStore;
  sendEmailFn?: (
    input: VerificationEmailInput,
    deps?: EmailServiceDependencies
  ) => Promise<EmailSendResult>;
  rateLimitStoreDeps?: Partial<RateLimitStoreDeps>;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
}

const defaultVerificationStore: VerificationPersistenceStore = {
  consumeByTokenHash: async (tokenHash, now) => {
    await connectToDatabase();

    const updated = await User.findOneAndUpdate(
      {
        verificationTokenHash: tokenHash,
        verificationTokenExpiresAt: { $gt: now },
        isVerified: { $ne: true },
      },
      {
        $set: {
          isVerified: true,
          verifiedAt: now,
        },
        $unset: {
          verificationTokenHash: 1,
          verificationTokenExpiresAt: 1,
          verificationToken: 1,
          requiresEmailVerification: 1,
        },
      },
      {
        returnDocument: 'after',
        projection: { _id: 1, isVerified: 1, verifiedAt: 1 },
      }
    ).lean<{ _id: { toString(): string }; isVerified: boolean; verifiedAt?: Date } | null>();

    if (!updated || updated.isVerified !== true) {
      return null;
    }

    return {
      id: updated._id.toString(),
      isVerified: true,
      verifiedAt: updated.verifiedAt,
    };
  },

  rotateForUnverifiedUser: async ({ email, tokenHash, expiresAt }) => {
    await connectToDatabase();

    const updated = await User.findOneAndUpdate(
      {
        email,
        isVerified: { $ne: true },
      },
      {
        $set: {
          verificationTokenHash: tokenHash,
          verificationTokenExpiresAt: expiresAt,
        },
        $unset: {
          verificationToken: 1,
        },
      },
      {
        returnDocument: 'after',
        projection: { _id: 1, email: 1, firstName: 1, isVerified: 1 },
      }
    ).lean<{
      _id: { toString(): string };
      email: string;
      firstName?: string;
      isVerified: boolean;
    } | null>();

    if (!updated || updated.isVerified === true) {
      return null;
    }

    return {
      id: updated._id.toString(),
      email: updated.email,
      firstName: updated.firstName,
    };
  },
};

/**
 * Atomically consumes a single-use verification token via its SHA-256 hash.
 * Never creates a session, issues cookies, or exposes raw tokens/hashes.
 */
export async function consumeVerificationToken(
  input: { rawToken: unknown; now?: Date },
  deps: Pick<VerificationServiceDependencies, 'store'> = {}
): Promise<{ verified: true } | { verified: false }> {
  let tokenHash: string;
  try {
    tokenHash = hashVerificationToken(input.rawToken);
  } catch {
    return { verified: false };
  }

  const store = deps.store ?? defaultVerificationStore;
  const now = input.now ?? new Date();
  const consumed = await store.consumeByTokenHash(tokenHash, now);
  return consumed ? { verified: true } : { verified: false };
}

/**
 * Atomically rotates a verification token for an existing unverified account,
 * invalidates previous tokens + clears any legacy plaintext token, and dispatches
 * the verification email without failing the caller if SMTP errors occur.
 */
export async function rotateVerificationTokenAndSend(
  input: {
    email: string;
    redirectTo?: string | null;
    ttlMs?: number;
  },
  deps: VerificationServiceDependencies = {}
): Promise<{ rotated: boolean; emailDispatched: boolean }> {
  const nowDate = deps.now ? deps.now() : new Date();
  const env = deps.env ?? process.env;
  const store = deps.store ?? defaultVerificationStore;
  const sendFn = deps.sendEmailFn ?? sendVerificationEmail;

  const tokenRecord = createVerificationTokenRecord({
    now: nowDate,
    ttlMs: input.ttlMs,
    env,
  });

  const rotatedUser = await store.rotateForUnverifiedUser({
    email: input.email.toLowerCase().trim(),
    tokenHash: tokenRecord.tokenHash,
    expiresAt: tokenRecord.expiresAt,
  });

  if (!rotatedUser) {
    return { rotated: false, emailDispatched: false };
  }

  try {
    await sendFn(
      {
        recipientEmail: rotatedUser.email,
        recipientFirstName: rotatedUser.firstName,
        rawToken: tokenRecord.rawToken,
        expiresAt: tokenRecord.expiresAt,
        ttlMs: tokenRecord.ttlMs,
        redirectTo: input.redirectTo,
        env,
      },
      { env }
    );
    return { rotated: true, emailDispatched: true };
  } catch (error) {
    console.error(
      'Verification resend email delivery failed:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return { rotated: true, emailDispatched: false };
  }
}

/**
 * Sends the initial post-signup verification email safely in non-blocking mode.
 * Returns false (with redacted diagnostic log only) if SMTP delivery or config fails.
 */
export async function dispatchSignupVerificationEmail(
  input: VerificationEmailInput,
  deps: Pick<VerificationServiceDependencies, 'sendEmailFn' | 'env'> = {}
): Promise<boolean> {
  const env = input.env ?? deps.env ?? process.env;
  const sendFn = deps.sendEmailFn ?? sendVerificationEmail;

  try {
    await sendFn({ ...input, env }, { env });
    return true;
  } catch (error) {
    console.error(
      'Signup verification email delivery failed:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return false;
  }
}

/**
 * Handler for `POST /api/auth/verify-email`.
 */
export async function handleVerifyEmailPost(
  request: NextRequest,
  deps: VerificationServiceDependencies = {}
): Promise<NextResponse> {
  try {
    const env = deps.env ?? process.env;

    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
      env,
    });
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const clientIp = getTrustedClientIp(request, env);
    const ipLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.VERIFY_EMAIL_IP, key: clientIp }],
      {
        exceededMessage: 'Too many verification attempts. Please try again later.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (ipLimitResponse) {
      return withAuthNoStoreHeaders(ipLimitResponse);
    }

    const parsedBody = await parseJsonObjectBody(request, {
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return withAuthNoStoreHeaders(parsedBody.response);
    }

    const rawToken = parsedBody.data.token;
    const result = await consumeVerificationToken(
      {
        rawToken,
        now: deps.now ? deps.now() : undefined,
      },
      { store: deps.store }
    );

    if (!result.verified) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: GENERIC_VERIFY_ERROR_MESSAGE,
          },
          { status: 400 }
        )
      );
    }

    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: true,
          message: GENERIC_VERIFY_SUCCESS_MESSAGE,
        },
        { status: 200 }
      )
    );
  } catch (error) {
    console.error(
      'Verify email error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          message: 'Unable to verify email right now. Please try again later.',
        },
        { status: 500 }
      )
    );
  }
}

/**
 * Handler for `POST /api/auth/resend-verification`.
 * Enforces anti-enumeration uniform responses, CSRF validation, IP limits,
 * per-email cooldowns, and atomic token rotation.
 */
export async function handleResendVerificationPost(
  request: NextRequest,
  deps: VerificationServiceDependencies = {}
): Promise<NextResponse> {
  try {
    const env = deps.env ?? process.env;

    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
      env,
    });
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const clientIp = getTrustedClientIp(request, env);
    const ipLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.RESEND_VERIFICATION_IP, key: clientIp }],
      {
        exceededMessage: 'Too many verification requests. Please try again later.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (ipLimitResponse) {
      return withAuthNoStoreHeaders(ipLimitResponse);
    }

    const parsedBody = await parseJsonObjectBody(request, {
      maxBytes: DEFAULT_MAX_JSON_BODY_BYTES,
    });
    if (!parsedBody.ok) {
      return withAuthNoStoreHeaders(parsedBody.response);
    }

    const rawEmail = parsedBody.data.email;
    const normalizedEmail =
      typeof rawEmail === 'string' ? rawEmail.toLowerCase().trim() : '';

    if (!normalizedEmail || !isValidEmailAddress(normalizedEmail)) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Validation failed',
            errors: [{ field: 'email', message: 'Please enter a valid email address' }],
          },
          { status: 400 }
        )
      );
    }

    // Enforce cooldown first so cooldown-blocked retries do not consume the
    // 15-minute resend email quota, and evaluate both BEFORE querying DB so
    // existing and nonexistent accounts behave identically.
    const cooldownLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.RESEND_VERIFICATION_COOLDOWN, key: normalizedEmail }],
      {
        exceededMessage:
          'Please wait before requesting another verification email.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (cooldownLimitResponse) {
      return withAuthNoStoreHeaders(cooldownLimitResponse);
    }

    const emailWindowLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.RESEND_VERIFICATION_EMAIL, key: normalizedEmail }],
      {
        exceededMessage:
          'Too many verification emails requested for this address. Please try again later.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (emailWindowLimitResponse) {
      return withAuthNoStoreHeaders(emailWindowLimitResponse);
    }

    const rawRedirect = parsedBody.data.redirectTo;
    const safeRedirect =
      typeof rawRedirect === 'string'
        ? sanitizeVerificationRedirectPath(rawRedirect, '')
        : undefined;

    const rotateOutcome = await rotateVerificationTokenAndSend(
      {
        email: normalizedEmail,
        redirectTo: safeRedirect || undefined,
      },
      deps
    );

    if (!rotateOutcome.rotated) {
      await applyTimingEqualizationDelay({
        enabled: !deps.sendEmailFn,
      });
    }

    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: true,
          message: GENERIC_RESEND_SUCCESS_MESSAGE,
        },
        { status: 200 }
      )
    );
  } catch (error) {
    console.error(
      'Resend verification error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          message: 'Unable to process verification request right now. Please try again later.',
        },
        { status: 500 }
      )
    );
  }
}
