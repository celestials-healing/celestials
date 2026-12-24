import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import {connectToDatabase} from '@/lib/mongodb';
import User, { type IUserLean } from '@/models/User';
import Session from '@/models/Session';
import {
  verifyRefreshToken,
  generateTokens,
  hashTokenIdentifier,
  withAuthNoStoreHeaders,
} from '@/lib/auth';
import { enforceCsrfProtection } from '@/lib/csrf';
import { sanitizeErrorForLog } from '@/lib/validation';
import {
  enforceRateLimits,
  getTrustedClientIp,
  isTrustedIpIdentifier,
  RATE_LIMIT_POLICIES,
  type RateLimitPolicy,
} from '@/lib/rate-limit';

const REFRESH_STANDARD_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_REMEMBER_SECONDS = 90 * 24 * 60 * 60;

export async function POST(request: NextRequest) {
  try {
    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
    });
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const clientIp = getTrustedClientIp(request);
    const refreshToken = request.cookies.get('refresh-token')?.value;
    const payload = refreshToken ? verifyRefreshToken(refreshToken) : null;
    const hasValidTokenUser = Boolean(
      payload?.userId &&
        payload?.jti &&
        mongoose.Types.ObjectId.isValid(payload.userId)
    );

    const ratePolicies: Array<RateLimitPolicy & { mode?: 'consume' | 'checkOnly' }> = [];
    if (isTrustedIpIdentifier(clientIp) || !hasValidTokenUser) {
      ratePolicies.push({ ...RATE_LIMIT_POLICIES.REFRESH_IP, key: clientIp });
    }
    if (hasValidTokenUser && payload?.userId) {
      ratePolicies.push({ ...RATE_LIMIT_POLICIES.REFRESH_USER, key: payload.userId });
    }

    const rateLimitResponse = await enforceRateLimits(
      ratePolicies,
      { exceededMessage: 'Too many token refresh attempts. Please try again later.' }
    );
    if (rateLimitResponse) {
      return withAuthNoStoreHeaders(rateLimitResponse);
    }

    if (!refreshToken) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'Refresh token not found' },
          { status: 401 }
        )
      );
    }

    if (
      !payload ||
      !payload.userId ||
      !payload.jti ||
      !mongoose.Types.ObjectId.isValid(payload.userId)
    ) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'Invalid refresh token' },
          { status: 401 }
        )
      );
    }

    await connectToDatabase();

    // Verify user still exists without loading password hash or verification fields
    const user = await User.findById(payload.userId)
      .select('_id email firstName lastName isVerified')
      .lean<Pick<IUserLean, '_id' | 'email' | 'firstName' | 'lastName' | 'isVerified'> | null>();
    if (!user) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'Session is invalid or has been revoked' },
          { status: 401 }
        )
      );
    }

    // Preserve Remember Me duration if the original refresh token had >30d lifetime
    const isRememberMe =
      typeof payload.exp === 'number' &&
      typeof payload.iat === 'number' &&
      payload.exp - payload.iat > REFRESH_STANDARD_SECONDS;

    const sessionDurationSeconds = isRememberMe
      ? REFRESH_REMEMBER_SECONDS
      : REFRESH_STANDARD_SECONDS;

    const presentedJtiHash = hashTokenIdentifier(payload.jti);

    // Generate rotated tokens preserving the same sessionId with a fresh jti
    const {
      accessToken,
      refreshToken: newRefreshToken,
      accessMaxAge,
      refreshMaxAge,
      refreshJtiHash: newRefreshJtiHash,
    } = generateTokens(
      {
        userId: user._id.toString(),
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        isVerified: user.isVerified,
        sessionId: payload.sessionId,
      },
      isRememberMe
    );

    // Atomically verify active session + matching current jti hash and replace with new jti hash
    const rotatedSession = await Session.findOneAndUpdate(
      {
        sessionId: payload.sessionId,
        userId: payload.userId,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
        refreshJtiHash: presentedJtiHash,
      },
      {
        $set: {
          refreshJtiHash: newRefreshJtiHash,
          expiresAt: new Date(Date.now() + sessionDurationSeconds * 1000),
        },
      },
      { returnDocument: 'after' }
    )
      .select('_id')
      .lean();

    if (!rotatedSession) {
      const existingSession = await Session.findOne({
        sessionId: payload.sessionId,
        userId: payload.userId,
      })
        .select('_id revokedAt expiresAt refreshJtiHash')
        .lean();

      // If the session is still marked active & unexpired, a rotated jti was reused: revoke the session
      if (
        existingSession &&
        existingSession.revokedAt === null &&
        existingSession.expiresAt > new Date() &&
        existingSession.refreshJtiHash !== presentedJtiHash
      ) {
        await Session.updateOne(
          { _id: existingSession._id, revokedAt: null },
          { $set: { revokedAt: new Date() } }
        );

        const hasOtherActiveSession = await Session.exists({
          userId: payload.userId,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        });
        if (!hasOtherActiveSession) {
          await User.findByIdAndUpdate(payload.userId, {
            currentlyLoggedIn: false,
          });
        }

        return withAuthNoStoreHeaders(
          NextResponse.json(
            { success: false, message: 'Refresh token reuse detected. Session revoked.' },
            { status: 401 }
          )
        );
      }

      return withAuthNoStoreHeaders(
        NextResponse.json(
          { success: false, message: 'Session is invalid or has been revoked' },
          { status: 401 }
        )
      );
    }

    const response = withAuthNoStoreHeaders(
      NextResponse.json({
        success: true,
        message: 'Tokens refreshed successfully',
      })
    );

    response.cookies.delete('auth-token');
    response.cookies.delete('refresh-token');

    // Update cookies
    response.cookies.set('auth-token', accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: accessMaxAge,
      path: '/',
    });

    response.cookies.set('refresh-token', newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: refreshMaxAge,
      path: '/',
    });

    return response;

  } catch (error) {
    console.error('Refresh token error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return withAuthNoStoreHeaders(
      NextResponse.json(
        { success: false, message: 'Internal server error' },
        { status: 500 }
      )
    );
  }
}
