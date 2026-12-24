import { NextRequest, NextResponse } from 'next/server';
import mongoose from 'mongoose';
import {connectToDatabase} from '@/lib/mongodb';
import User, { type IUserLean } from '@/models/User';
import { getUserFromToken, isAdminEmail, withAuthNoStoreHeaders } from '@/lib/auth';
import { sanitizeErrorForLog } from '@/lib/validation';

export async function GET(request: NextRequest) {
  try {
    // Get user from active session access token (httpOnly cookie or Bearer header)
    const tokenPayload = await getUserFromToken(request);
    if (!tokenPayload || !tokenPayload.userId || !mongoose.Types.ObjectId.isValid(tokenPayload.userId)) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { 
            success: false, 
            message: 'Unauthorized' 
          },
          { status: 401 }
        )
      );
    }

    await connectToDatabase();

    // Find user in database without loading password or verification fields
    const user = await User.findById(tokenPayload.userId)
      .select('_id firstName lastName email subscribeNewsletter isVerified lastLogin createdAt updatedAt')
      .lean<
        Pick<
          IUserLean,
          | '_id'
          | 'firstName'
          | 'lastName'
          | 'email'
          | 'subscribeNewsletter'
          | 'isVerified'
          | 'lastLogin'
          | 'createdAt'
          | 'updatedAt'
        > | null
      >();
    if (!user) {
      return withAuthNoStoreHeaders(
        NextResponse.json(
          { 
            success: false, 
            message: 'User not found' 
          },
          { status: 404 }
        )
      );
    }

    return withAuthNoStoreHeaders(
      NextResponse.json({
        success: true,
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          subscribeNewsletter: user.subscribeNewsletter,
          isVerified: user.isVerified,
          isAdmin: isAdminEmail(user.email),
          lastLogin: user.lastLogin,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
        },
      })
    );

  } catch (error) {
    console.error('Get user error:', sanitizeErrorForLog(error, { omitMessage: true }));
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
