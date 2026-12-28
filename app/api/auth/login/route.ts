// app/api/auth/login/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import User from '@/models/User';
import Session from '@/models/Session';
import { verifyPassword, generateTokens, generateSessionId, isAdminEmail, withAuthNoStoreHeaders } from '@/lib/auth';
import { parseJsonObjectBody, sanitizeErrorForLog, validateLoginData } from '@/lib/validation';
import { enforceCsrfProtection } from '@/lib/csrf';
import {
  clearRateLimit,
  enforceRateLimits,
  getTrustedClientIp,
  RATE_LIMIT_POLICIES,
} from '@/lib/rate-limit';

// Valid bcrypt cost-12 hash used when an account does not exist to equalize timing
const DUMMY_PASSWORD_HASH =
  '$2b$12$Dd8zKejUMf1CKbka/F0Wnuc31DqBdGFmG0eCO/5baJGiOUNzc7hyq';

const INVALID_CREDENTIALS_RESPONSE = {
  success: false,
  message: 'Invalid credentials',
  errors: [{ field: 'general', message: 'Invalid email or password' }],
};

export async function POST(request: NextRequest) {
  try {
    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
    });
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const clientIp = getTrustedClientIp(request);
    const ipLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.LOGIN_IP, key: clientIp }],
      { exceededMessage: 'Too many login attempts. Please try again later.' }
    );
    if (ipLimitResponse) {
      return withAuthNoStoreHeaders(ipLimitResponse);
    }

    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return withAuthNoStoreHeaders(parsedBody.response);
    }

    const body = parsedBody.data;

    // Validate input data
    const validationErrors = validateLoginData(body);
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

    const email = (body.email as string).toLowerCase().trim();
    const password = body.password as string;
    const rememberMe = body.rememberMe === true;

    const failedCheckResponse = await enforceRateLimits(
      [
        {
          ...RATE_LIMIT_POLICIES.LOGIN_FAIL_IP_ACCOUNT,
          key: `${clientIp}:${email}`,
          mode: 'checkOnly',
        },
        {
          ...RATE_LIMIT_POLICIES.LOGIN_FAIL_ACCOUNT,
          key: email,
          mode: 'checkOnly',
        },
      ],
      { exceededMessage: 'Too many failed login attempts. Please try again later.' }
    );
    if (failedCheckResponse) {
      return withAuthNoStoreHeaders(failedCheckResponse);
    }

    await connectToDatabase();

    // Find user by email
    const user = await User.findOne({ email });
    if (!user) {
      await verifyPassword(password, DUMMY_PASSWORD_HASH);
      const failLimitResponse = await enforceRateLimits(
        [
          { ...RATE_LIMIT_POLICIES.LOGIN_FAIL_IP_ACCOUNT, key: `${clientIp}:${email}` },
          { ...RATE_LIMIT_POLICIES.LOGIN_FAIL_ACCOUNT, key: email },
        ],
        { exceededMessage: 'Too many failed login attempts. Please try again later.' }
      );
      return withAuthNoStoreHeaders(
        failLimitResponse ?? NextResponse.json(INVALID_CREDENTIALS_RESPONSE, { status: 401 })
      );
    }

    // Verify password
    const isValidPassword = await verifyPassword(password, user.password);
    if (!isValidPassword) {
      const failLimitResponse = await enforceRateLimits(
        [
          { ...RATE_LIMIT_POLICIES.LOGIN_FAIL_IP_ACCOUNT, key: `${clientIp}:${email}` },
          { ...RATE_LIMIT_POLICIES.LOGIN_FAIL_ACCOUNT, key: email },
        ],
        { exceededMessage: 'Too many failed login attempts. Please try again later.' }
      );
      return withAuthNoStoreHeaders(
        failLimitResponse ?? NextResponse.json(INVALID_CREDENTIALS_RESPONSE, { status: 401 })
      );
    }

    if (
      user.isVerified !== true &&
      user.requiresEmailVerification === true &&
      !isAdminEmail(user.email)
    ) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          {
            success: false,
            code: 'EMAIL_NOT_VERIFIED',
            message:
              'Please verify your email address before signing in. Check your inbox for the verification link.',
            errors: [
              {
                field: 'general',
                message:
                  'Please verify your email address before signing in. Check your inbox for the verification link.',
              },
            ],
          },
          { status: 403 }
        )
      );
    }

    try {
      await clearRateLimit(
        RATE_LIMIT_POLICIES.LOGIN_FAIL_IP_ACCOUNT.namespace,
        `${clientIp}:${email}`
      );
    } catch {
      // Non-fatal if cleanup of cleared login penalty fails
    }

    // Update user login status and tracking
    user.lastLogin = new Date();
    user.currentlyLoggedIn = true;
    user.actionType = 'login';
    user.actionTimestamp = new Date();
    await user.save();

    const sessionId = generateSessionId();

    // Generate JWT tokens bound to this session
    const { accessToken, refreshToken, accessMaxAge, refreshMaxAge, refreshJtiHash } = generateTokens(
      {
        userId: user._id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        isVerified: user.isVerified,
        sessionId,
      },
      rememberMe
    );

    await Session.create({
      sessionId,
      userId: user._id,
      refreshJtiHash,
      revokedAt: null,
      expiresAt: new Date(Date.now() + refreshMaxAge * 1000),
    });

    // Create response without exposing raw tokens in JSON
    const response = withAuthNoStoreHeaders(
      NextResponse.json({
        success: true,
        message: 'Login successful',
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          subscribeNewsletter: user.subscribeNewsletter,
          isVerified: user.isVerified,
          isAdmin: isAdminEmail(user.email),
          lastLogin: user.lastLogin,
        },
      })
    );

    // Delete old cookies before setting new ones
    response.cookies.delete('auth-token');
    response.cookies.delete('refresh-token');

    // Set HTTP-only cookies matching token expiration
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

  } catch (error) {
    console.error('Login error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return withAuthNoStoreHeaders(
      NextResponse.json(
        { 
          success: false, 
          message: 'Internal server error' 
        },
        { status: 500 }
      )
    );
  }
}