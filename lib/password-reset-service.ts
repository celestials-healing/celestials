import { NextRequest, NextResponse } from 'next/server';
import { Types } from 'mongoose';
import Session from '@/models/Session';
import User from '@/models/User';
import { hashPassword, withAuthNoStoreHeaders } from './auth';
import { enforceCsrfProtection } from './csrf';
import { type EmailSendResult, type EmailServiceDependencies } from './email';
import {
  applyTimingEqualizationDelay,
  hashVerificationToken,
} from './email-verification';
import { connectToDatabase } from './mongodb';
import {
  createPasswordResetTokenRecord,
  sendPasswordResetEmail,
  type PasswordResetEmailInput,
} from './password-reset';
import {
  isValidEmailAddress,
  validatePasswordComplexity,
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

export const GENERIC_FORGOT_PASSWORD_MESSAGE =
  'If an account exists for that email, password reset instructions have been sent.';

export const GENERIC_RESET_ERROR_MESSAGE =
  'This password reset link is invalid or has expired. Please request a new reset link.';

export const GENERIC_RESET_SUCCESS_MESSAGE =
  'Your password has been reset successfully. You can now sign in with your new password.';

export interface PasswordResetIssuedUser {
  id: string;
  email: string;
  firstName?: string;
}

export interface PasswordResetPersistenceStore {
  issueResetTokenForEmail: (input: {
    email: string;
    tokenHash: string;
    expiresAt: Date;
  }) => Promise<PasswordResetIssuedUser | null>;
  consumeResetTokenAndUpdatePassword: (input: {
    tokenHash: string;
    newPasswordHash: string;
    now: Date;
  }) => Promise<{ id: string } | null>;
}

export interface PasswordResetServiceDependencies {
  store?: PasswordResetPersistenceStore;
  sendEmailFn?: (
    input: PasswordResetEmailInput,
    deps?: EmailServiceDependencies
  ) => Promise<EmailSendResult>;
  rateLimitStoreDeps?: Partial<RateLimitStoreDeps>;
  now?: () => Date;
  env?: NodeJS.ProcessEnv;
}

const defaultPasswordResetStore: PasswordResetPersistenceStore = {
  issueResetTokenForEmail: async ({ email, tokenHash, expiresAt }) => {
    await connectToDatabase();

    const updated = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          passwordResetTokenHash: tokenHash,
          passwordResetTokenExpiresAt: expiresAt,
        },
      },
      {
        returnDocument: 'after',
        projection: { _id: 1, email: 1, firstName: 1 },
      }
    ).lean<{ _id: { toString(): string }; email: string; firstName?: string } | null>();

    if (!updated) {
      return null;
    }

    return {
      id: updated._id.toString(),
      email: updated.email,
      firstName: updated.firstName,
    };
  },

  consumeResetTokenAndUpdatePassword: async ({ tokenHash, newPasswordHash, now }) => {
    await connectToDatabase();

    const updated = await User.findOneAndUpdate(
      {
        passwordResetTokenHash: tokenHash,
        passwordResetTokenExpiresAt: { $gt: now },
      },
      {
        $set: {
          password: newPasswordHash,
          passwordUpdatedAt: now,
          currentlyLoggedIn: false,
        },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetTokenExpiresAt: 1,
        },
      },
      {
        returnDocument: 'after',
        projection: { _id: 1 },
      }
    ).lean<{ _id: Types.ObjectId } | null>();

    if (!updated) {
      return null;
    }

    // Invalidate all active sessions for this user once password is changed
    await Session.updateMany(
      { userId: updated._id, revokedAt: null },
      { $set: { revokedAt: now } }
    );

    return { id: updated._id.toString() };
  },
};

export async function requestPasswordResetAndSend(
  input: { email: string; ttlMs?: number },
  deps: PasswordResetServiceDependencies = {}
): Promise<{ issued: boolean; emailDispatched: boolean }> {
  const nowDate = deps.now ? deps.now() : new Date();
  const env = deps.env ?? process.env;
  const store = deps.store ?? defaultPasswordResetStore;
  const sendFn = deps.sendEmailFn ?? sendPasswordResetEmail;

  const resetRecord = createPasswordResetTokenRecord({
    now: nowDate,
    ttlMs: input.ttlMs,
    env,
  });

  const user = await store.issueResetTokenForEmail({
    email: input.email.toLowerCase().trim(),
    tokenHash: resetRecord.tokenHash,
    expiresAt: resetRecord.expiresAt,
  });

  if (!user) {
    return { issued: false, emailDispatched: false };
  }

  try {
    await sendFn(
      {
        recipientEmail: user.email,
        recipientFirstName: user.firstName,
        rawToken: resetRecord.rawToken,
        expiresAt: resetRecord.expiresAt,
        ttlMs: resetRecord.ttlMs,
        env,
      },
      { env }
    );
    return { issued: true, emailDispatched: true };
  } catch (error) {
    console.error(
      'Password reset email delivery failed:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return { issued: true, emailDispatched: false };
  }
}

export async function handleForgotPasswordPost(
  request: NextRequest,
  deps: PasswordResetServiceDependencies = {}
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
      [{ ...RATE_LIMIT_POLICIES.FORGOT_PASSWORD_IP, key: clientIp }],
      {
        exceededMessage: 'Too many password reset requests. Please try again later.',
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

    const cooldownResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.FORGOT_PASSWORD_COOLDOWN, key: normalizedEmail }],
      {
        exceededMessage:
          'Please wait a minute before requesting another password reset email.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (cooldownResponse) {
      return withAuthNoStoreHeaders(cooldownResponse);
    }

    const emailQuotaResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.FORGOT_PASSWORD_EMAIL, key: normalizedEmail }],
      {
        exceededMessage:
          'Too many password reset requests for this email. Please try again later.',
        now: deps.now ? deps.now() : undefined,
        storeDeps: deps.rateLimitStoreDeps,
      }
    );
    if (emailQuotaResponse) {
      return withAuthNoStoreHeaders(emailQuotaResponse);
    }

    const resetOutcome = await requestPasswordResetAndSend(
      { email: normalizedEmail },
      deps
    );

    if (!resetOutcome.issued) {
      await applyTimingEqualizationDelay({
        enabled: !deps.sendEmailFn,
      });
    }

    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: true,
          message: GENERIC_FORGOT_PASSWORD_MESSAGE,
        },
        { status: 200 }
      )
    );
  } catch (error) {
    console.error(
      'Forgot password error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          message: 'Unable to process password reset request right now. Please try again later.',
        },
        { status: 500 }
      )
    );
  }
}

export async function handleResetPasswordPost(
  request: NextRequest,
  deps: PasswordResetServiceDependencies = {}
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
      [{ ...RATE_LIMIT_POLICIES.RESET_PASSWORD_IP, key: clientIp }],
      {
        exceededMessage: 'Too many password reset attempts. Please try again later.',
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

    const { token, password, confirmPassword } = parsedBody.data;

    let tokenHash: string;
    try {
      tokenHash = hashVerificationToken(token);
    } catch {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: GENERIC_RESET_ERROR_MESSAGE,
          },
          { status: 400 }
        )
      );
    }

    if (typeof password !== 'string' || !password) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Validation failed',
            errors: [{ field: 'password', message: 'New password is required' }],
          },
          { status: 400 }
        )
      );
    }

    const complexity = validatePasswordComplexity(password);
    if (!complexity.valid) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Validation failed',
            errors: [{ field: 'password', message: complexity.errors[0] }],
          },
          { status: 400 }
        )
      );
    }

    if (typeof confirmPassword !== 'string' || password !== confirmPassword) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Validation failed',
            errors: [{ field: 'confirmPassword', message: 'Passwords do not match' }],
          },
          { status: 400 }
        )
      );
    }

    const newPasswordHash = await hashPassword(password);
    const store = deps.store ?? defaultPasswordResetStore;
    const nowDate = deps.now ? deps.now() : new Date();

    const updated = await store.consumeResetTokenAndUpdatePassword({
      tokenHash,
      newPasswordHash,
      now: nowDate,
    });

    if (!updated) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: GENERIC_RESET_ERROR_MESSAGE,
          },
          { status: 400 }
        )
      );
    }

    const response = withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: true,
          message: GENERIC_RESET_SUCCESS_MESSAGE,
        },
        { status: 200 }
      )
    );
    response.cookies.delete('auth-token');
    response.cookies.delete('refresh-token');
    return response;
  } catch (error) {
    console.error(
      'Reset password error:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: false,
          message: 'Unable to reset password right now. Please try again later.',
        },
        { status: 500 }
      )
    );
  }
}
