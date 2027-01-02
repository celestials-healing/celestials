import { NextRequest, NextResponse } from 'next/server';
import {
  hashPassword,
  withAuthNoStoreHeaders,
} from './auth';
import { enforceCsrfProtection } from './csrf';
import { type EmailSendResult, type EmailServiceDependencies } from './email';
import {
  createVerificationTokenRecord,
  type VerificationEmailInput,
} from './email-verification';
import { dispatchSignupVerificationEmail } from './email-verification-service';
import { connectToDatabase } from './mongodb';
import { sanitizeVerificationRedirectPath } from './password-policy';
import {
  enforceRateLimits,
  getTrustedClientIp,
  RATE_LIMIT_POLICIES,
} from './rate-limit';
import { parseJsonObjectBody, sanitizeErrorForLog, validateSignupData } from './validation';
import User from '@/models/User';

export interface SignupHandlerDependencies {
  sendEmailFn?: (
    input: VerificationEmailInput,
    deps?: EmailServiceDependencies
  ) => Promise<EmailSendResult>;
  env?: NodeJS.ProcessEnv;
}

const SIGNUP_ACCEPTED_MESSAGE =
  'If this email is eligible for registration, verification instructions have been sent. Please check your inbox or sign in if you already have an account.';

function createUniformSignupAcceptedResponse(): NextResponse {
  const response = withAuthNoStoreHeaders(
    NextResponse.json(
      {
        success: true,
        requiresVerification: true,
        message: SIGNUP_ACCEPTED_MESSAGE,
      },
      { status: 202 }
    )
  );
  response.cookies.delete('auth-token');
  response.cookies.delete('refresh-token');
  return response;
}

function isMongoDuplicateKeyError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const errObj = err as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === 11000 || errObj.cause?.code === 11000;
}

export async function handleSignupPost(
  request: NextRequest,
  deps: SignupHandlerDependencies = {}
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
    const burstLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.SIGNUP_BURST_IP, key: clientIp }],
      { exceededMessage: 'Too many signup requests. Please try again later.' }
    );
    if (burstLimitResponse) {
      return withAuthNoStoreHeaders(burstLimitResponse);
    }

    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return withAuthNoStoreHeaders(parsedBody.response);
    }

    const body = parsedBody.data;

    // Validate input data (including agreeToTerms === true)
    const validationErrors = validateSignupData(body);
    if (validationErrors.length > 0) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Validation failed',
            errors: validationErrors,
          },
          { status: 400 }
        )
      );
    }

    const firstName = (body.firstName as string).trim();
    const lastName = (body.lastName as string).trim();
    const email = (body.email as string).toLowerCase().trim();
    const password = body.password as string;
    const subscribeNewsletter = body.subscribeNewsletter === true;
    const safeRedirect =
      typeof body.redirectTo === 'string'
        ? sanitizeVerificationRedirectPath(body.redirectTo, '')
        : undefined;

    const createLimitResponse = await enforceRateLimits(
      [
        { ...RATE_LIMIT_POLICIES.SIGNUP_CREATE_IP, key: clientIp },
        { ...RATE_LIMIT_POLICIES.SIGNUP_EMAIL_TARGET, key: email },
      ],
      { exceededMessage: 'Too many signup attempts. Please try again later.' }
    );
    if (createLimitResponse) {
      return withAuthNoStoreHeaders(createLimitResponse);
    }

    // Perform password hashing before account existence check to minimize timing differences
    const hashedPassword = await hashPassword(password);

    await connectToDatabase();

    // Check if user already exists without revealing account status (prevents email enumeration)
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.isVerified !== true && existingUser.requiresEmailVerification === true) {
        const resendCooldown = await enforceRateLimits(
          [{ ...RATE_LIMIT_POLICIES.RESEND_VERIFICATION_COOLDOWN, key: email }],
          { exceededMessage: 'Verification email already sent recently.' }
        ).catch(() => null);

        if (!resendCooldown) {
          const verificationRecord = createVerificationTokenRecord({ env });
          await User.updateOne(
            {
              _id: existingUser._id,
              isVerified: { $ne: true },
              requiresEmailVerification: true,
            },
            {
              $set: {
                verificationTokenHash: verificationRecord.tokenHash,
                verificationTokenExpiresAt: verificationRecord.expiresAt,
              },
            }
          ).catch(() => undefined);

          await dispatchSignupVerificationEmail(
            {
              recipientEmail: existingUser.email,
              recipientFirstName: existingUser.firstName,
              rawToken: verificationRecord.rawToken,
              expiresAt: verificationRecord.expiresAt,
              ttlMs: verificationRecord.ttlMs,
              redirectTo: safeRedirect || undefined,
              env,
            },
            { sendEmailFn: deps.sendEmailFn, env }
          );
        }
      }

      return createUniformSignupAcceptedResponse();
    }

    // Issue a hashed expiring verification token (never store raw token)
    const verificationRecord = createVerificationTokenRecord({ env });

    const newUser = new User({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      subscribeNewsletter,
      verificationTokenHash: verificationRecord.tokenHash,
      verificationTokenExpiresAt: verificationRecord.expiresAt,
      isVerified: false,
      requiresEmailVerification: true,
      currentlyLoggedIn: false,
      actionType: 'signup',
      actionTimestamp: new Date(),
    });

    await newUser.save();

    // Send verification email to the user-provided email address without logging in until verified
    await dispatchSignupVerificationEmail(
      {
        recipientEmail: newUser.email,
        recipientFirstName: newUser.firstName,
        rawToken: verificationRecord.rawToken,
        expiresAt: verificationRecord.expiresAt,
        ttlMs: verificationRecord.ttlMs,
        redirectTo: safeRedirect || undefined,
        env,
      },
      { sendEmailFn: deps.sendEmailFn, env }
    );

    return createUniformSignupAcceptedResponse();
  } catch (error: unknown) {
    console.error('Signup error:', sanitizeErrorForLog(error, { omitMessage: true }));

    if (isMongoDuplicateKeyError(error)) {
      return createUniformSignupAcceptedResponse();
    }

    return withAuthNoStoreHeaders(
      NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 })
    );
  }
}
