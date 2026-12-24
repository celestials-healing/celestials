import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { connectToDatabase } from '@/lib/mongodb';
import User, { IUserLean } from '@/models/User';
import Session from '@/models/Session';

const ACCESS_EXPIRES_SECONDS = 7 * 24 * 60 * 60;
const ACCESS_REMEMBER_EXPIRES_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_EXPIRES_SECONDS = 30 * 24 * 60 * 60;
const REFRESH_REMEMBER_EXPIRES_SECONDS = 90 * 24 * 60 * 60;

function getJwtSecret(): string | null {
  const secret = process.env.JWT_SECRET?.trim();
  return secret ? secret : null;
}

function getAdminAllowlist(): string[] {
  const raw = process.env.ADMIN_EMAIL || '';
  return raw
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string): boolean {
  const adminAllowlist = getAdminAllowlist();
  if (adminAllowlist.length === 0) return false;
  return adminAllowlist.includes(email.trim().toLowerCase());
}

export function withAuthNoStoreHeaders(response: NextResponse): NextResponse {
  response.headers.set(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private'
  );
  response.headers.set('Pragma', 'no-cache');
  return response;
}

export type TokenType = 'access' | 'refresh';

export interface JWTPayload {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  isVerified: boolean;
  sessionId: string;
  tokenType: TokenType;
  jti?: string;
  iat?: number;
  exp?: number;
}

export interface AdminUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  isVerified: boolean;
}

export type AdminAuthStatus =
  | { authorized: true; user: AdminUser }
  | { authorized: false; status: 401 | 403 | 500; message: string };

export type AdminAuthResult =
  | { authorized: true; user: AdminUser }
  | { authorized: false; response: NextResponse };

// Hash password
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

// Verify password
export async function verifyPassword(password: string, hashedPassword: string): Promise<boolean> {
  return bcrypt.compare(password, hashedPassword);
}

// Generate cryptographically secure session identifier
export function generateSessionId(): string {
  return crypto.randomBytes(32).toString('hex');
}

// Generate cryptographically secure single-use refresh token identifier (jti)
export function generateRefreshTokenId(): string {
  return crypto.randomBytes(24).toString('hex');
}

// Hash token identifier for secure storage in Session records
export function hashTokenIdentifier(jti: string): string {
  return crypto.createHash('sha256').update(jti).digest('hex');
}

// Generate JWT tokens bound to a session with single-use refresh jti and matching cookie maxAge
export function generateTokens(
  payload: Omit<JWTPayload, 'iat' | 'exp' | 'tokenType' | 'jti'>,
  rememberMe = false
) {
  const secret = getJwtSecret();
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }

  const accessMaxAge = rememberMe ? ACCESS_REMEMBER_EXPIRES_SECONDS : ACCESS_EXPIRES_SECONDS;
  const refreshMaxAge = rememberMe ? REFRESH_REMEMBER_EXPIRES_SECONDS : REFRESH_EXPIRES_SECONDS;
  const refreshJti = generateRefreshTokenId();
  const refreshJtiHash = hashTokenIdentifier(refreshJti);

  const accessToken = jwt.sign(
    { ...payload, tokenType: 'access' as const },
    secret,
    { expiresIn: accessMaxAge }
  );
  const refreshToken = jwt.sign(
    { ...payload, tokenType: 'refresh' as const, jti: refreshJti },
    secret,
    { expiresIn: refreshMaxAge }
  );

  return {
    accessToken,
    refreshToken,
    accessMaxAge,
    refreshMaxAge,
    refreshJti,
    refreshJtiHash,
  };
}

// Verify JWT token and enforce expected tokenType, sessionId, and refresh jti
export function verifyToken(token: string, expectedType: TokenType = 'access'): JWTPayload | null {
  const secret = getJwtSecret();
  if (!secret) {
    return null;
  }

  try {
    const decoded = jwt.verify(token, secret, {
      algorithms: ['HS256'],
    }) as Partial<JWTPayload>;

    if (
      !decoded ||
      decoded.tokenType !== expectedType ||
      typeof decoded.sessionId !== 'string' ||
      decoded.sessionId.length < 32
    ) {
      return null;
    }

    if (
      expectedType === 'refresh' &&
      (typeof decoded.jti !== 'string' || decoded.jti.length < 16)
    ) {
      return null;
    }

    return decoded as JWTPayload;
  } catch {
    return null;
  }
}

// Verify refresh token explicitly
export function verifyRefreshToken(token: string): JWTPayload | null {
  return verifyToken(token, 'refresh');
}

// Generate verification token
export function generateVerificationToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function extractBearerOrCookieToken(request: NextRequest): string | undefined {
  const authHeader = request.headers.get('authorization');
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    return bearer || undefined;
  }
  return request.cookies.get('auth-token')?.value;
}

/**
 * Checks whether a session is active (exists, matches userId, not revoked, not expired).
 */
export async function isSessionActive(sessionId: string, userId: string): Promise<boolean> {
  if (!sessionId || !mongoose.Types.ObjectId.isValid(userId)) {
    return false;
  }

  await connectToDatabase();

  const activeSession = await Session.findOne({
    sessionId,
    userId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .select('_id')
    .lean();

  return Boolean(activeSession);
}

// Extract and validate user and active session from request (access token only)
export async function getUserFromToken(request: NextRequest): Promise<JWTPayload | null> {
  const token = extractBearerOrCookieToken(request);
  if (!token) return null;

  const payload = verifyToken(token, 'access');
  if (!payload || !payload.userId || !mongoose.Types.ObjectId.isValid(payload.userId)) {
    return null;
  }

  const active = await isSessionActive(payload.sessionId, payload.userId);
  if (!active) {
    return null;
  }

  return payload;
}

/**
 * Verifies a raw JWT string, loads the user from MongoDB, and checks the
 * database email against the server-side ADMIN_EMAIL allowlist.
 */
export async function verifyAdminToken(token: string | undefined): Promise<AdminAuthStatus> {
  const secret = getJwtSecret();
  const adminAllowlist = getAdminAllowlist();

  if (!secret || adminAllowlist.length === 0) {
    console.error('Admin authorization failed: missing JWT_SECRET or ADMIN_EMAIL configuration');
    return {
      authorized: false,
      status: 500,
      message: 'Server authorization configuration error',
    };
  }

  if (!token) {
    return {
      authorized: false,
      status: 401,
      message: 'Unauthorized',
    };
  }

  const tokenPayload = verifyToken(token, 'access');
  if (!tokenPayload || !tokenPayload.userId || !mongoose.Types.ObjectId.isValid(tokenPayload.userId)) {
    return {
      authorized: false,
      status: 401,
      message: 'Unauthorized',
    };
  }

  await connectToDatabase();

  const active = await isSessionActive(tokenPayload.sessionId, tokenPayload.userId);
  if (!active) {
    return {
      authorized: false,
      status: 401,
      message: 'Unauthorized',
    };
  }

  const dbUser = await User.findById(tokenPayload.userId)
    .select('_id email firstName lastName isVerified')
    .lean<Pick<IUserLean, '_id' | 'email' | 'firstName' | 'lastName' | 'isVerified'> | null>();

  if (!dbUser) {
    return {
      authorized: false,
      status: 401,
      message: 'Unauthorized',
    };
  }

  if (!isAdminEmail(dbUser.email)) {
    return {
      authorized: false,
      status: 403,
      message: 'Forbidden',
    };
  }

  return {
    authorized: true,
    user: {
      id: dbUser._id.toString(),
      email: dbUser.email,
      firstName: dbUser.firstName,
      lastName: dbUser.lastName,
      isVerified: dbUser.isVerified,
    },
  };
}

/**
 * Verifies admin authentication from Next.js Server Component cookies.
 */
export async function requireAdminFromCookies(): Promise<AdminAuthStatus> {
  const cookieStore = await cookies();
  const token = cookieStore.get('auth-token')?.value;
  return verifyAdminToken(token);
}

/**
 * Verifies the caller's JWT (from Bearer header or auth-token cookie),
 * loads the user from MongoDB, and checks the database email against ADMIN_EMAIL.
 */
export async function requireAdmin(request: NextRequest): Promise<AdminAuthResult> {
  const token = extractBearerOrCookieToken(request);

  const result = await verifyAdminToken(token);
  if (!result.authorized) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, message: result.message },
        { status: result.status }
      ),
    };
  }

  return result;
}
