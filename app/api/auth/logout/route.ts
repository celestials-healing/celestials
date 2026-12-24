// app/api/auth/logout/route.ts
import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/mongodb';
import User from '@/models/User';
import Session from '@/models/Session';
import {
  extractBearerOrCookieToken,
  verifyToken,
  verifyRefreshToken,
  withAuthNoStoreHeaders,
} from '@/lib/auth';
import { enforceCsrfProtection } from '@/lib/csrf';
import { sanitizeErrorForLog } from '@/lib/validation';

export async function POST(request: NextRequest) {
  try {
    const csrfError = enforceCsrfProtection(request);
    if (csrfError) {
      return withAuthNoStoreHeaders(csrfError);
    }

    const accessToken = extractBearerOrCookieToken(request);
    const refreshToken = request.cookies.get('refresh-token')?.value;

    const tokenPayload =
      (accessToken ? verifyToken(accessToken, 'access') : null) ||
      (refreshToken ? verifyRefreshToken(refreshToken) : null);

    if (
      tokenPayload?.sessionId &&
      tokenPayload?.userId &&
      mongoose.Types.ObjectId.isValid(tokenPayload.userId)
    ) {
      try {
        await connectToDatabase();

        // Revoke only the current session so other independent sessions remain active
        await Session.updateOne(
          {
            sessionId: tokenPayload.sessionId,
            userId: tokenPayload.userId,
            revokedAt: null,
          },
          { $set: { revokedAt: new Date() } }
        );

        const hasOtherActiveSession = await Session.exists({
          userId: tokenPayload.userId,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        });

        if (!hasOtherActiveSession) {
          await User.findByIdAndUpdate(tokenPayload.userId, {
            currentlyLoggedIn: false,
          });
        }
      } catch (error) {
        console.error(
          'Error revoking session during logout:',
          sanitizeErrorForLog(error, { omitMessage: true })
        );
        // Continue clearing cookies even if DB update fails
      }
    }

    const response = withAuthNoStoreHeaders(
      NextResponse.json({
        success: true,
        message: 'Logged out successfully',
      })
    );

    // Clear the auth cookies
    response.cookies.set('auth-token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });

    response.cookies.set('refresh-token', '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 0,
      path: '/',
    });

    return response;

  } catch (error) {
    console.error('Logout error:', sanitizeErrorForLog(error, { omitMessage: true }));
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