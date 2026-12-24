import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import {
  handleGetAdminUserDetail,
  handleGetAdminUsers,
  isActiveSessionRecord,
  isStrictMongoObjectId,
  mapActiveSessionsToSummary,
  normalizeAdminUsersSummary,
  type AdminUsersBaseFilterMongoQuery,
  type AdminUsersQueryDependencies,
  type RawActiveSessionDoc,
} from '../lib/admin-users';
import type { IUserLean } from '../models/User';

type MockUserDoc = IUserLean & {
  password?: string;
  verificationToken?: string;
};

type MockSessionDoc = RawActiveSessionDoc & {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  sessionId?: string;
  refreshJtiHash?: string;
  token?: string;
};

function matchesBaseFilter(user: MockUserDoc, filter: AdminUsersBaseFilterMongoQuery): boolean {
  if (filter.isVerified === true && user.isVerified !== true) return false;
  if (
    typeof filter.isVerified === 'object' &&
    '$ne' in filter.isVerified &&
    user.isVerified === true
  ) {
    return false;
  }

  if (filter.subscribeNewsletter === true && user.subscribeNewsletter !== true) return false;
  if (
    typeof filter.subscribeNewsletter === 'object' &&
    '$ne' in filter.subscribeNewsletter &&
    user.subscribeNewsletter === true
  ) {
    return false;
  }

  if (Array.isArray(filter.$or) && filter.$or.length > 0) {
    const anyMatch = filter.$or.some((clause) => {
      if (clause.firstName && clause.firstName.test(user.firstName)) return true;
      if (clause.lastName && clause.lastName.test(user.lastName)) return true;
      if (clause.email && clause.email.test(user.email)) return true;
      return false;
    });
    if (!anyMatch) return false;
  }

  return true;
}

describe('CH-26 Admin User Details & Accurate Session Visibility', () => {
  const fixedNow = new Date('2026-12-23T10:00:00.000Z');

  const adminId = new mongoose.Types.ObjectId('65a000000000000000000001');
  const multiSessionCustomerId = new mongoose.Types.ObjectId('65a000000000000000000002');
  const staleFlagCustomerId = new mongoose.Types.ObjectId('65a000000000000000000003');
  const neverLoggedCustomerId = new mongoose.Types.ObjectId('65a000000000000000000004');
  const missingUserId = new mongoose.Types.ObjectId('65a000000000000000009999');

  const fixtureUsers: MockUserDoc[] = [
    {
      _id: adminId,
      firstName: 'Durgesh',
      lastName: 'Admin',
      email: 'TwDurgesh226@gmail.com',
      password: '$2b$12$hidden_password_hash',
      verificationToken: 'hidden-verify-token',
      subscribeNewsletter: false,
      isVerified: true,
      lastLogin: new Date('2026-12-23T08:00:00.000Z'),
      createdAt: new Date('2026-01-10T08:00:00.000Z'),
      updatedAt: new Date('2026-12-23T08:00:00.000Z'),
      currentlyLoggedIn: false, // Intentionally stale DB flag (false while 1 active session exists)
      actionType: 'login',
      actionTimestamp: new Date('2026-12-23T08:00:00.000Z'),
    },
    {
      _id: multiSessionCustomerId,
      firstName: 'Meera',
      lastName: 'Kapoor',
      email: 'meera@example.com',
      password: '$2b$12$hidden_meera_hash',
      verificationToken: 'hidden-meera-token',
      subscribeNewsletter: true,
      isVerified: true,
      lastLogin: new Date('2026-12-23T09:00:00.000Z'),
      createdAt: new Date('2026-02-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-23T09:00:00.000Z'),
      currentlyLoggedIn: true,
      actionType: 'login',
      actionTimestamp: new Date('2026-12-23T09:00:00.000Z'),
    },
    {
      _id: staleFlagCustomerId,
      firstName: 'Rohan',
      lastName: 'StaleFlag',
      email: 'rohan.stale@example.com',
      password: '$2b$12$hidden_rohan_hash',
      subscribeNewsletter: true,
      isVerified: false,
      lastLogin: new Date('2026-12-01T08:00:00.000Z'),
      createdAt: new Date('2026-03-01T08:00:00.000Z'),
      updatedAt: new Date('2026-12-01T08:00:00.000Z'),
      currentlyLoggedIn: true, // Intentionally stale DB flag: all sessions are expired or revoked
      actionType: 'login',
      actionTimestamp: new Date('2026-12-01T08:00:00.000Z'),
    },
    {
      _id: neverLoggedCustomerId,
      firstName: 'Ananya',
      lastName: 'Nair',
      email: 'ananya@example.com',
      subscribeNewsletter: false,
      isVerified: false,
      createdAt: new Date('2026-04-01T08:00:00.000Z'),
      updatedAt: new Date('2026-04-01T08:00:00.000Z'),
      currentlyLoggedIn: false,
      actionType: 'signup',
      actionTimestamp: new Date('2026-04-01T08:00:00.000Z'),
    },
  ];

  const fixtureSessions: MockSessionDoc[] = [
    // Admin: 1 active session, 1 revoked session
    {
      _id: new mongoose.Types.ObjectId(),
      userId: adminId,
      sessionId: 'secret-admin-session-1',
      refreshJtiHash: 'secret-admin-jti-1',
      revokedAt: null,
      createdAt: new Date('2026-12-23T08:00:00.000Z'),
      expiresAt: new Date('2026-12-30T08:00:00.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: adminId,
      sessionId: 'secret-admin-session-revoked',
      refreshJtiHash: 'secret-admin-jti-revoked',
      revokedAt: new Date('2026-12-22T12:00:00.000Z'),
      createdAt: new Date('2026-12-20T08:00:00.000Z'),
      expiresAt: new Date('2026-12-29T08:00:00.000Z'),
    },
    // Meera: 2 active sessions, 1 expired session, 1 revoked session
    {
      _id: new mongoose.Types.ObjectId(),
      userId: multiSessionCustomerId,
      sessionId: 'secret-meera-active-1',
      refreshJtiHash: 'secret-meera-jti-1',
      revokedAt: null,
      createdAt: new Date('2026-12-23T09:00:00.000Z'),
      expiresAt: new Date('2026-12-28T09:00:00.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: multiSessionCustomerId,
      sessionId: 'secret-meera-active-2',
      refreshJtiHash: 'secret-meera-jti-2',
      revokedAt: null,
      createdAt: new Date('2026-12-23T09:30:00.000Z'),
      expiresAt: new Date('2027-01-15T09:30:00.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: multiSessionCustomerId,
      sessionId: 'secret-meera-expired',
      refreshJtiHash: 'secret-meera-jti-expired',
      revokedAt: null,
      createdAt: new Date('2026-11-01T08:00:00.000Z'),
      expiresAt: new Date('2026-12-23T09:59:59.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: multiSessionCustomerId,
      sessionId: 'secret-meera-revoked',
      refreshJtiHash: 'secret-meera-jti-revoked',
      revokedAt: new Date('2026-12-23T07:00:00.000Z'),
      createdAt: new Date('2026-12-22T08:00:00.000Z'),
      expiresAt: new Date('2026-12-29T08:00:00.000Z'),
    },
    // Rohan (stale User.currentlyLoggedIn = true): ONLY expired and revoked sessions -> 0 active
    {
      _id: new mongoose.Types.ObjectId(),
      userId: staleFlagCustomerId,
      sessionId: 'secret-rohan-expired',
      refreshJtiHash: 'secret-rohan-jti-1',
      revokedAt: null,
      createdAt: new Date('2026-11-01T08:00:00.000Z'),
      expiresAt: new Date('2026-12-10T08:00:00.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId(),
      userId: staleFlagCustomerId,
      sessionId: 'secret-rohan-revoked',
      refreshJtiHash: 'secret-rohan-jti-2',
      revokedAt: new Date('2026-12-05T08:00:00.000Z'),
      createdAt: new Date('2026-12-01T08:00:00.000Z'),
      expiresAt: new Date('2026-12-30T08:00:00.000Z'),
    },
    // Orphaned active session for deleted user (must not inflate summary loggedInUsers)
    {
      _id: new mongoose.Types.ObjectId(),
      userId: missingUserId,
      sessionId: 'secret-orphan',
      refreshJtiHash: 'secret-orphan-jti',
      revokedAt: null,
      createdAt: new Date('2026-12-23T09:00:00.000Z'),
      expiresAt: new Date('2026-12-30T09:00:00.000Z'),
    },
  ];

  function makeDeps(authorized: true | 401 | 403 = true): Partial<AdminUsersQueryDependencies> {
    const countActiveForUser = (uid: string) =>
      fixtureSessions.filter(
        (s) => String(s.userId) === uid && isActiveSessionRecord(s, fixedNow)
      ).length;

    return {
      requireAdminAuth: async () => {
        if (authorized === true) {
          return {
            authorized: true,
            user: {
              id: String(adminId),
              email: 'twdurgesh226@gmail.com',
              firstName: 'Durgesh',
              lastName: 'Admin',
              isVerified: true,
            },
          };
        }
        return {
          authorized: false,
          response: NextResponse.json(
            { success: false, message: authorized === 401 ? 'Unauthorized' : 'Forbidden' },
            { status: authorized }
          ),
        };
      },
      connectDb: async () => undefined,
      now: () => fixedNow,
      fetchSummary: async () => {
        const loggedInUsers = fixtureUsers.filter(
          (u) => countActiveForUser(String(u._id)) > 0
        ).length;
        return normalizeAdminUsersSummary({
          totalUsers: fixtureUsers.length,
          verifiedUsers: fixtureUsers.filter((u) => u.isVerified).length,
          newsletterSubscribers: fixtureUsers.filter((u) => u.subscribeNewsletter).length,
          loggedInUsers,
        });
      },
      fetchPage: async (baseFilter, loginStatus, pagination) => {
        const sorted = [...fixtureUsers].sort(
          (a, b) => b.createdAt.getTime() - a.createdAt.getTime()
        );
        const filtered = sorted.filter((u) => {
          if (!matchesBaseFilter(u, baseFilter)) return false;
          const activeCount = countActiveForUser(String(u._id));
          if (loginStatus === 'loggedIn' && activeCount === 0) return false;
          if (loginStatus === 'loggedOut' && activeCount > 0) return false;
          return true;
        });

        return {
          items: filtered.slice(pagination.skip, pagination.skip + pagination.limit).map((u) => ({
            user: u,
            activeSessionCount: countActiveForUser(String(u._id)),
          })),
          totalCount: filtered.length,
        };
      },
      fetchUserById: async (id) =>
        fixtureUsers.find((u) => String(u._id) === id) ?? null,
      fetchUserActiveSessions: async (userId, now) =>
        fixtureSessions.filter(
          (s) => String(s.userId) === userId && isActiveSessionRecord(s, now)
        ),
    };
  }

  it('derives Admin vs Customer server-side from ADMIN_EMAIL allowlist and active session counts', async () => {
    const origAdminEmail = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = 'twdurgesh226@gmail.com';

    try {
      const res = await handleGetAdminUsers(
        new NextRequest('http://localhost:3000/api/auth/Users'),
        makeDeps(true)
      );
      assert.equal(res.status, 200);
      const data = await res.json();

      // Summary reflects real active sessions (Admin + Meera = 2 logged in; Rohan + Ananya = 2 logged out)
      assert.deepEqual(data.summary, {
        totalUsers: 4,
        verifiedUsers: 2,
        unverifiedUsers: 2,
        loggedInUsers: 2,
        loggedOutUsers: 2,
        newsletterSubscribers: 2,
      });

      const byEmail = new Map<string, Record<string, unknown>>(
        data.users.map((u: Record<string, unknown>) => [String(u.email), u])
      );

      const adminRow = byEmail.get('TwDurgesh226@gmail.com')!;
      assert.equal(adminRow.isAdmin, true);
      assert.equal(adminRow.accountType, 'Admin');
      assert.equal(adminRow.activeSessionCount, 1);
      assert.equal(adminRow.currentlyLoggedIn, true); // Overrides stale DB User.currentlyLoggedIn=false

      const meeraRow = byEmail.get('meera@example.com')!;
      assert.equal(meeraRow.isAdmin, false);
      assert.equal(meeraRow.accountType, 'Customer');
      assert.equal(meeraRow.activeSessionCount, 2);
      assert.equal(meeraRow.currentlyLoggedIn, true);

      const rohanRow = byEmail.get('rohan.stale@example.com')!;
      assert.equal(rohanRow.accountType, 'Customer');
      assert.equal(rohanRow.activeSessionCount, 0);
      assert.equal(rohanRow.currentlyLoggedIn, false); // Overrides stale DB User.currentlyLoggedIn=true

      const ananyaRow = byEmail.get('ananya@example.com')!;
      assert.equal(ananyaRow.activeSessionCount, 0);
      assert.equal(ananyaRow.currentlyLoggedIn, false);
    } finally {
      process.env.ADMIN_EMAIL = origAdminEmail;
    }
  });

  it('filters loggedIn and loggedOut accurately by active sessions while preserving CH-25 search and filters', async () => {
    const origAdminEmail = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = 'twdurgesh226@gmail.com';

    try {
      const loggedInRes = await handleGetAdminUsers(
        new NextRequest('http://localhost:3000/api/auth/Users?loginStatus=loggedIn'),
        makeDeps(true)
      );
      const loggedInJson = await loggedInRes.json();
      assert.equal(loggedInJson.pagination.totalCount, 2);
      assert.deepEqual(
        loggedInJson.users.map((u: { email: string }) => u.email).sort(),
        ['TwDurgesh226@gmail.com', 'meera@example.com']
      );

      const loggedOutRes = await handleGetAdminUsers(
        new NextRequest('http://localhost:3000/api/auth/Users?loginStatus=loggedOut'),
        makeDeps(true)
      );
      const loggedOutJson = await loggedOutRes.json();
      assert.equal(loggedOutJson.pagination.totalCount, 2);
      assert.deepEqual(
        loggedOutJson.users.map((u: { email: string }) => u.email).sort(),
        ['ananya@example.com', 'rohan.stale@example.com']
      );

      // Combined search + newsletter + session-derived loginStatus
      const combinedRes = await handleGetAdminUsers(
        new NextRequest(
          'http://localhost:3000/api/auth/Users?search=example.com&newsletter=subscribed&loginStatus=loggedIn'
        ),
        makeDeps(true)
      );
      const combinedJson = await combinedRes.json();
      assert.equal(combinedJson.pagination.totalCount, 1);
      assert.equal(combinedJson.users[0].email, 'meera@example.com');
    } finally {
      process.env.ADMIN_EMAIL = origAdminEmail;
    }
  });

  it('returns detailed user info with active session summary and excludes all sensitive session/user fields', async () => {
    const origAdminEmail = process.env.ADMIN_EMAIL;
    process.env.ADMIN_EMAIL = 'twdurgesh226@gmail.com';

    try {
      const detailRes = await handleGetAdminUserDetail(
        new NextRequest(`http://localhost:3000/api/auth/Users/${String(multiSessionCustomerId)}`),
        { params: Promise.resolve({ id: String(multiSessionCustomerId) }) },
        makeDeps(true)
      );
      assert.equal(detailRes.status, 200);
      const detailJson = await detailRes.json();
      assert.equal(detailJson.success, true);

      const user = detailJson.user;
      assert.equal(user.email, 'meera@example.com');
      assert.equal(user.accountType, 'Customer');
      assert.equal(user.isAdmin, false);
      assert.equal(user.activeSessionCount, 2);
      assert.equal(user.currentlyLoggedIn, true);
      assert.equal(user.activeSessions.length, 2);
      assert.equal(user.nextSessionExpiresAt, '2026-12-28T09:00:00.000Z');
      assert.equal(user.latestSessionExpiresAt, '2027-01-15T09:30:00.000Z');

      // Ensure sensitive user & session fields are never exposed
      assert.equal('password' in user, false);
      assert.equal('verificationToken' in user, false);
      for (const s of user.activeSessions) {
        assert.deepEqual(Object.keys(s).sort(), ['createdAt', 'expiresAt', 'isActive']);
        assert.equal('sessionId' in s, false);
        assert.equal('refreshJtiHash' in s, false);
        assert.equal('token' in s, false);
        assert.equal('_id' in s, false);
        assert.equal('userId' in s, false);
      }

      // Admin detail check
      const adminDetailRes = await handleGetAdminUserDetail(
        new NextRequest(`http://localhost:3000/api/auth/Users/${String(adminId)}`),
        { params: Promise.resolve({ id: String(adminId) }) },
        makeDeps(true)
      );
      const adminDetailJson = await adminDetailRes.json();
      assert.equal(adminDetailJson.user.accountType, 'Admin');
      assert.equal(adminDetailJson.user.isAdmin, true);
      assert.equal(adminDetailJson.user.activeSessionCount, 1);

      // Zero active session user detail (stale User.currentlyLoggedIn=true ignored)
      const rohanRes = await handleGetAdminUserDetail(
        new NextRequest(`http://localhost:3000/api/auth/Users/${String(staleFlagCustomerId)}`),
        { params: Promise.resolve({ id: String(staleFlagCustomerId) }) },
        makeDeps(true)
      );
      const rohanJson = await rohanRes.json();
      assert.equal(rohanJson.user.activeSessionCount, 0);
      assert.equal(rohanJson.user.currentlyLoggedIn, false);
      assert.deepEqual(rohanJson.user.activeSessions, []);
      assert.equal(rohanJson.user.nextSessionExpiresAt, undefined);
    } finally {
      process.env.ADMIN_EMAIL = origAdminEmail;
    }
  });

  it('validates ObjectId, rejects 401/403, and returns 404 for missing users', async () => {
    const unauth = await handleGetAdminUserDetail(
      new NextRequest(`http://localhost:3000/api/auth/Users/${String(adminId)}`),
      { params: Promise.resolve({ id: String(adminId) }) },
      makeDeps(401)
    );
    assert.equal(unauth.status, 401);

    const nonAdmin = await handleGetAdminUserDetail(
      new NextRequest(`http://localhost:3000/api/auth/Users/${String(adminId)}`),
      { params: Promise.resolve({ id: String(adminId) }) },
      makeDeps(403)
    );
    assert.equal(nonAdmin.status, 403);

    for (const invalidId of ['not-an-id', '123456789012', 'zzzzzzzzzzzzzzzzzzzzzzzz']) {
      assert.equal(isStrictMongoObjectId(invalidId), false);
      const badRes = await handleGetAdminUserDetail(
        new NextRequest(`http://localhost:3000/api/auth/Users/${invalidId}`),
        { params: Promise.resolve({ id: invalidId }) },
        makeDeps(true)
      );
      assert.equal(badRes.status, 400, `Expected 400 for invalid id "${invalidId}"`);
    }

    const notFoundRes = await handleGetAdminUserDetail(
      new NextRequest(`http://localhost:3000/api/auth/Users/${String(missingUserId)}`),
      { params: Promise.resolve({ id: String(missingUserId) }) },
      makeDeps(true)
    );
    assert.equal(notFoundRes.status, 404);
  });

  it('excludes expired/revoked sessions directly in session helpers and keeps UI client-safe', () => {
    const mapped = mapActiveSessionsToSummary(fixtureSessions, fixedNow);
    // 1 (admin active) + 2 (meera active) + 1 (orphan matched only by filter, excluded at user query level) = 4
    assert.equal(mapped.length, 4);
    assert.equal(isActiveSessionRecord({ revokedAt: null, expiresAt: fixedNow }, fixedNow), false);
    assert.equal(
      isActiveSessionRecord(
        { revokedAt: fixedNow, expiresAt: new Date(fixedNow.getTime() + 60_000) },
        fixedNow
      ),
      false
    );

    const modalSource = fs.readFileSync(
      path.join(process.cwd(), 'app', 'admin', 'Users', 'UserDetailsModal.tsx'),
      'utf8'
    );
    assert.match(modalSource, /@\/lib\/admin-users-shared/);
    assert.doesNotMatch(modalSource, /@\/lib\/admin-users['"]/);
    assert.doesNotMatch(modalSource, /sessionId|refreshJtiHash|isAdminEmail/);
  });
});
