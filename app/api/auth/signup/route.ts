// app/api/auth/signup/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import User from '@/models/User';
import Session from '@/models/Session';
import { hashPassword, generateTokens, generateVerificationToken, generateSessionId, isAdminEmail, withAuthNoStoreHeaders } from '@/lib/auth';
import { parseJsonObjectBody, sanitizeErrorForLog, validateSignupData } from '@/lib/validation';
import { enforceCsrfProtection } from '@/lib/csrf';
import {
  enforceRateLimits,
  getTrustedClientIp,
  RATE_LIMIT_POLICIES,
} from '@/lib/rate-limit';

function isMongoDuplicateKeyError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const errObj = err as { code?: unknown; cause?: { code?: unknown } };
  return errObj.code === 11000 || errObj.cause?.code === 11000;
}

export async function POST(request: NextRequest) {
  try {
    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
    });
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const clientIp = getTrustedClientIp(request);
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

    await connectToDatabase();

    // Check if user already exists
    const existingUser = await User.findOne({ email });
    if (existingUser) {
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

    // Hash password and create verification token
    const hashedPassword = await hashPassword(password);
    const verificationToken = generateVerificationToken();

    const newUser = new User({
      firstName,
      lastName,
      email,
      password: hashedPassword,
      subscribeNewsletter,
      verificationToken,
      isVerified: false,
      currentlyLoggedIn: true,
      actionType: 'signup',
      actionTimestamp: new Date(),
    });

    await newUser.save();

    const sessionId = generateSessionId();

    const { accessToken, refreshToken, accessMaxAge, refreshMaxAge, refreshJtiHash } = generateTokens({
      userId: newUser._id.toString(),
      email: newUser.email,
      firstName: newUser.firstName,
      lastName: newUser.lastName,
      isVerified: newUser.isVerified,
      sessionId,
    });

    await Session.create({
      sessionId,
      userId: newUser._id,
      refreshJtiHash,
      revokedAt: null,
      expiresAt: new Date(Date.now() + refreshMaxAge * 1000),
    });

    const response = withAuthNoStoreHeaders(
      NextResponse.json({
        success: true,
        message: 'Account created successfully',
        user: {
          id: newUser._id,
          firstName: newUser.firstName,
          lastName: newUser.lastName,
          email: newUser.email,
          subscribeNewsletter: newUser.subscribeNewsletter,
          isVerified: newUser.isVerified,
          isAdmin: isAdminEmail(newUser.email),
          createdAt: newUser.createdAt,
        },
      }, { status: 201 })
    );

    response.cookies.delete('auth-token');
    response.cookies.delete('refresh-token');

    response.cookies.set('auth-token', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: accessMaxAge,
      path: '/',
    });

    response.cookies.set('refresh-token', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: refreshMaxAge,
      path: '/',
    });

    return response;

  } catch (error: unknown) {
    console.error('Signup error:', sanitizeErrorForLog(error, { omitMessage: true }));

    if (isMongoDuplicateKeyError(error)) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { 
            success: false, 
            message: 'Email already exists',
            errors: [{ field: 'email', message: 'An account with this email already exists' }]
          },
          { status: 409 }
        )
      );
    }

    return withAuthNoStoreHeaders(
      NextResponse.json(
        { success: false, message: 'Internal server error' },
        { status: 500 }
      )
    );
  }
}