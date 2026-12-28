import { NextRequest, NextResponse } from 'next/server';
import {
  hashPassword,
  isAdminEmail,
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

    // Validate input data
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

    const createLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.SIGNUP_CREATE_IP, key: clientIp }],
      { exceededMessage: 'Too many accounts created from this network. Please try again later.' }
    );
    if (createLimitResponse) {
      return withAuthNoStoreHeaders(createLimitResponse);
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

    await connectToDatabase();

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.isVerified !== true && existingUser.requiresEmailVerification === true) {
        return withAuthNoStoreHeaders(
          NextResponse.json(
            {
              success: false,
              code: 'EMAIL_PENDING_VERIFICATION',
              requiresVerification: true,
              message:
                'This email is already registered and pending verification. Click "Resend Verification Email" below to receive a fresh link.',
              errors: [
                {
                  field: 'email',
                  message:
                    'This email is already registered and awaiting verification. Use the resend button below to send a new verification link.',
                },
              ],
            },
            { status: 409 }
          )
        );
      }

      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'User already exists with this email',
            errors: [{ field: 'email', message: 'An account with this email already exists' }],
          },
          { status: 409 }
        )
      );
    }

    // Hash password and issue a hashed expiring verification token (never store raw token)
    const hashedPassword = await hashPassword(password);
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
    const verificationEmailSent = await dispatchSignupVerificationEmail(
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

    const response = withAuthNoStoreHeaders(
      NextResponse.json(
        {
          success: true,
          message: verificationEmailSent
            ? 'Verification email sent. Please check your inbox and click the verification link to verify your email before signing in.'
            : 'Your account was created, though we could not send the verification email right now. Please click Resend Verification Email below.',
          verificationEmailSent,
          requiresVerification: true,
          user: {
            id: newUser._id,
            firstName: newUser.firstName,
            lastName: newUser.lastName,
            email: newUser.email,
            subscribeNewsletter: newUser.subscribeNewsletter,
            isVerified: newUser.isVerified,
            requiresEmailVerification: true,
            isAdmin: isAdminEmail(newUser.email),
            createdAt: newUser.createdAt,
          },
        },
        { status: 201 }
      )
    );

    response.cookies.delete('auth-token');
    response.cookies.delete('refresh-token');

    return response;
  } catch (error: unknown) {
    console.error('Signup error:', sanitizeErrorForLog(error, { omitMessage: true }));

    if (isMongoDuplicateKeyError(error)) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            message: 'Email already exists',
            errors: [{ field: 'email', message: 'An account with this email already exists' }],
          },
          { status: 409 }
        )
      );
    }

    return withAuthNoStoreHeaders(
      NextResponse.json({ success: false, message: 'Internal server error' }, { status: 500 })
    );
  }
}
