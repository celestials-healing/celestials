import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import {
  buildAdminUsersBaseMongoFilter,
  handleGetAdminUsers,
  normalizeAdminUsersSummary,
  type AdminUsersBaseFilterMongoQuery,
  type AdminUsersQueryDependencies,
} from '../lib/admin-users';
import {
  AdminUsersRequestTracker,
  buildAdminUsersQueryString,
  DEFAULT_ADMIN_USERS_QUERY,
  escapeRegex,
} from '../lib/admin-users-shared';
import type { IUserLean } from '../models/User';

type MockUserRecord = IUserLean & {
  password?: string;
  verificationToken?: string;
  sessionId?: string;
  refreshJtiHash?: string;
};

function createFixtureUsers(count = 125): MockUserRecord[] {
  const users: MockUserRecord[] = [];
  const baseTime = new Date('2026-01-01T00:00:00.000Z').getTime();

  for (let i = 0; i < count; i++) {
    const num = String(i + 1).padStart(3, '0');
    users.push({
      _id: new mongoose.Types.ObjectId(),
      firstName: i === 5 ? 'Aarav' : i === 99 ? 'Priya+Test' : `First${num}`,
      lastName: i === 7 ? 'Sharma' : i === 99 ? 'Verma(v2)' : `Last${num}`,
      email:
        i === 5
          ? 'aarav.special@Celestials.test'
          : i === 99
            ? 'priya+v2.tag@example.com'
            : `user${num}@example.com`,
      password: '$2b$12$fakehashedpasswordvalue_never_expose',
      verificationToken: 'secret-verification-token-value',
      sessionId: 'secret-session-id-value',
      refreshJtiHash: 'secret-refresh-jti-hash',
      subscribeNewsletter: i % 3 === 0,
      isVerified: i % 2 === 0,
      lastLogin: i % 4 === 0 ? new Date(baseTime + i * 3_600_000) : undefined,
      createdAt: new Date(baseTime + i * 86_400_000),
      updatedAt: new Date(baseTime + i * 86_400_000),
      currentlyLoggedIn: i % 5 === 0,
      actionType: i % 2 === 0 ? 'login' : 'signup',
      actionTimestamp: new Date(baseTime + i * 86_400_000),
    });
  }

  // Add one record with literal regex characters in email/name beyond index 50
  users.push({
    _id: new mongoose.Types.ObjectId(),
    firstName: 'Maya.*',
    lastName: 'Rao[1]',
    email: 'maya+dev(test)?@example.org',
    password: '$2b$12$secret_should_be_stripped',
    verificationToken: 'tok-maya',
    subscribeNewsletter: true,
    isVerified: true,
    createdAt: new Date(baseTime - 10_000),
    updatedAt: new Date(baseTime - 10_000),
    currentlyLoggedIn: true,
    actionType: 'login',
    actionTimestamp: new Date(baseTime - 10_000),
  });

  // Sort newest-first like MongoDB User.find().sort({ createdAt: -1, _id: -1 })
  users.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return users;
}

function matchesMongoFilter(
  user: MockUserRecord,
  baseFilter: AdminUsersBaseFilterMongoQuery,
  loginStatus: 'all' | 'loggedIn' | 'loggedOut'
): boolean {
  if (loginStatus === 'loggedIn' && user.currentlyLoggedIn !== true) return false;
  if (loginStatus === 'loggedOut' && user.currentlyLoggedIn === true) return false;

  if (baseFilter.isVerified === true && user.isVerified !== true) return false;
  if (
    typeof baseFilter.isVerified === 'object' &&
    '$ne' in baseFilter.isVerified &&
    user.isVerified === true
  ) {
    return false;
  }

  if (baseFilter.subscribeNewsletter === true && user.subscribeNewsletter !== true) return false;
  if (
    typeof baseFilter.subscribeNewsletter === 'object' &&
    '$ne' in baseFilter.subscribeNewsletter &&
    user.subscribeNewsletter === true
  ) {
    return false;
  }

  if (Array.isArray(baseFilter.$or) && baseFilter.$or.length > 0) {
    const anyMatch = baseFilter.$or.some((clause) => {
      if (clause.firstName && clause.firstName.test(user.firstName)) return true;
      if (clause.lastName && clause.lastName.test(user.lastName)) return true;
      if (clause.email && clause.email.test(user.email)) return true;
      return false;
    });
    if (!anyMatch) return false;
  }

  return true;
}

function makeDeps(fixtureUsers: MockUserRecord[], authorized: true | 401 | 403 = true): Partial<AdminUsersQueryDependencies> {
  return {
    requireAdminAuth: async () => {
      if (authorized === true) {
        return {
          authorized: true,
          user: {
            id: 'admin-id',
            email: 'admin@celestials.test',
            firstName: 'Admin',
            lastName: 'User',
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
    fetchSummary: async () => {
      const totalUsers = fixtureUsers.length;
      const verifiedUsers = fixtureUsers.filter((u) => u.isVerified === true).length;
      const loggedInUsers = fixtureUsers.filter((u) => u.currentlyLoggedIn === true).length;
      const newsletterSubscribers = fixtureUsers.filter(
        (u) => u.subscribeNewsletter === true
      ).length;
      return normalizeAdminUsersSummary({
        totalUsers,
        verifiedUsers,
        loggedInUsers,
        newsletterSubscribers,
      });
    },
    fetchPage: async (baseFilter, loginStatus, pagination) => {
      const matching = fixtureUsers.filter((u) =>
        matchesMongoFilter(u, baseFilter, loginStatus)
      );
      return {
        items: matching
          .slice(pagination.skip, pagination.skip + pagination.limit)
          .map((user) => ({
            user,
            activeSessionCount: user.currentlyLoggedIn ? 1 : 0,
          })),
        totalCount: matching.length,
      };
    },
  };
}

describe('CH-25 Admin User Listing, Search & Pagination', () => {
  const fixtureUsers = createFixtureUsers(125); // 126 total with regex edge-case user

  it('uses default limit of 50, paginates across >50 users, and returns global summary counts', async () => {
    const res1 = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      makeDeps(fixtureUsers)
    );
    assert.equal(res1.status, 200);
    const body1 = await res1.json();

    assert.equal(body1.success, true);
    assert.equal(body1.users.length, 50);
    assert.deepEqual(body1.pagination, {
      page: 1,
      limit: 50,
      totalCount: 126,
      totalPages: 3,
    });
    assert.equal(body1.summary.totalUsers, 126);
    assert.equal(
      body1.summary.verifiedUsers + body1.summary.unverifiedUsers,
      body1.summary.totalUsers
    );
    assert.equal(
      body1.summary.loggedInUsers + body1.summary.loggedOutUsers,
      body1.summary.totalUsers
    );

    const res3 = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?page=3'),
      makeDeps(fixtureUsers)
    );
    assert.equal(res3.status, 200);
    const body3 = await res3.json();
    assert.equal(body3.users.length, 26);
    assert.equal(body3.pagination.page, 3);
    assert.equal(body3.summary.totalUsers, 126);
  });

  it('caps limit at maximum 100 and rejects invalid pagination, filter, and search params', async () => {
    const capped = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?page=1&limit=500'),
      makeDeps(fixtureUsers)
    );
    assert.equal(capped.status, 200);
    const cappedJson = await capped.json();
    assert.equal(cappedJson.pagination.limit, 100);
    assert.equal(cappedJson.users.length, 100);
    assert.equal(cappedJson.pagination.totalPages, 2);

    const badUrls = [
      'http://localhost:3000/api/auth/Users?page=0',
      'http://localhost:3000/api/auth/Users?page=-1',
      'http://localhost:3000/api/auth/Users?limit=0',
      'http://localhost:3000/api/auth/Users?limit=abc',
      'http://localhost:3000/api/auth/Users?loginStatus=admin',
      'http://localhost:3000/api/auth/Users?verified=yes',
      'http://localhost:3000/api/auth/Users?newsletter=true',
      `http://localhost:3000/api/auth/Users?search=${'a'.repeat(101)}`,
      'http://localhost:3000/api/auth/Users?search=foo%00bar',
    ];

    for (const url of badUrls) {
      const res = await handleGetAdminUsers(new NextRequest(url), makeDeps(fixtureUsers));
      assert.equal(res.status, 400, `Expected 400 for ${url}`);
    }
  });

  it('supports case-insensitive partial search by first name, last name, and email beyond page 1', async () => {
    const byFirstName = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?search=aArA'),
      makeDeps(fixtureUsers)
    );
    const firstJson = await byFirstName.json();
    assert.equal(firstJson.pagination.totalCount, 1);
    assert.equal(firstJson.users[0].firstName, 'Aarav');
    assert.equal(firstJson.summary.totalUsers, 126);

    const byLastName = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?search=shArM'),
      makeDeps(fixtureUsers)
    );
    const lastJson = await byLastName.json();
    assert.equal(lastJson.pagination.totalCount, 1);
    assert.equal(lastJson.users[0].lastName, 'Sharma');

    const byEmail = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?search=CELESTIALS.TEST'),
      makeDeps(fixtureUsers)
    );
    const emailJson = await byEmail.json();
    assert.equal(emailJson.pagination.totalCount, 1);
    assert.equal(emailJson.users[0].email, 'aarav.special@Celestials.test');
  });

  it('escapes regex metacharacters in search safely instead of matching wildcards', async () => {
    assert.equal(escapeRegex('a+b.c(test)?[1]'), 'a\\+b\\.c\\(test\\)\\?\\[1\\]');

    // `.*` would match all 126 users if unescaped; escaped it matches only Maya.*
    const wildcardAttempt = await handleGetAdminUsers(
      new NextRequest(`http://localhost:3000/api/auth/Users?search=${encodeURIComponent('.*')}`),
      makeDeps(fixtureUsers)
    );
    const wildcardJson = await wildcardAttempt.json();
    assert.equal(wildcardAttempt.status, 200);
    assert.equal(wildcardJson.pagination.totalCount, 1);
    assert.equal(wildcardJson.users[0].firstName, 'Maya.*');

    const parensAttempt = await handleGetAdminUsers(
      new NextRequest(
        `http://localhost:3000/api/auth/Users?search=${encodeURIComponent('priya+v2.tag@')}`
      ),
      makeDeps(fixtureUsers)
    );
    const parensJson = await parensAttempt.json();
    assert.equal(parensAttempt.status, 200);
    assert.equal(parensJson.pagination.totalCount, 1);
    assert.equal(parensJson.users[0].email, 'priya+v2.tag@example.com');
  });

  it('applies every filter independently and combined with search across the full collection', async () => {
    const cases = [
      { qs: 'loginStatus=loggedIn', check: (u: MockUserRecord) => u.currentlyLoggedIn },
      { qs: 'loginStatus=loggedOut', check: (u: MockUserRecord) => !u.currentlyLoggedIn },
      { qs: 'verified=verified', check: (u: MockUserRecord) => u.isVerified },
      { qs: 'verified=unverified', check: (u: MockUserRecord) => !u.isVerified },
      { qs: 'newsletter=subscribed', check: (u: MockUserRecord) => u.subscribeNewsletter },
      { qs: 'newsletter=unsubscribed', check: (u: MockUserRecord) => !u.subscribeNewsletter },
    ];

    for (const tc of cases) {
      const res = await handleGetAdminUsers(
        new NextRequest(`http://localhost:3000/api/auth/Users?${tc.qs}&limit=100`),
        makeDeps(fixtureUsers)
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      const expectedTotal = fixtureUsers.filter(tc.check).length;
      assert.equal(data.pagination.totalCount, expectedTotal, `Filter mismatch for ${tc.qs}`);
      assert.equal(data.summary.totalUsers, 126);
    }

    // Combined search + all 3 filters + page 2 pagination
    const combinedRes = await handleGetAdminUsers(
      new NextRequest(
        'http://localhost:3000/api/auth/Users?search=example.com&loginStatus=loggedOut&verified=unverified&newsletter=unsubscribed&limit=10&page=2'
      ),
      makeDeps(fixtureUsers)
    );
    assert.equal(combinedRes.status, 200);
    const combinedJson = await combinedRes.json();
    const expectedCombined = fixtureUsers.filter(
      (u) =>
        /example\.com/i.test(u.email) &&
        !u.currentlyLoggedIn &&
        !u.isVerified &&
        !u.subscribeNewsletter
    );
    assert.equal(combinedJson.pagination.totalCount, expectedCombined.length);
    assert.equal(combinedJson.pagination.page, 2);
    assert.equal(combinedJson.users.length, Math.min(10, Math.max(0, expectedCombined.length - 10)));
    assert.equal(combinedJson.summary.totalUsers, 126);
  });

  it('rejects unauthenticated (401) and non-admin (403) requests and strips sensitive fields', async () => {
    let queriedDb = false;
    const unauth = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      {
        ...makeDeps(fixtureUsers, 401),
        fetchPage: async () => {
          queriedDb = true;
          return { items: [], totalCount: 0 };
        },
      }
    );
    assert.equal(unauth.status, 401);
    assert.equal(queriedDb, false);

    const nonAdmin = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      {
        ...makeDeps(fixtureUsers, 403),
        fetchPage: async () => {
          queriedDb = true;
          return { items: [], totalCount: 0 };
        },
      }
    );
    assert.equal(nonAdmin.status, 403);
    assert.equal(queriedDb, false);

    const ok = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?limit=10'),
      makeDeps(fixtureUsers, true)
    );
    const okJson = await ok.json();
    for (const user of okJson.users) {
      assert.equal('password' in user, false);
      assert.equal('verificationToken' in user, false);
      assert.equal('sessionId' in user, false);
      assert.equal('refreshJtiHash' in user, false);
    }
    assert.deepEqual(Object.keys(okJson.summary).sort(), [
      'loggedInUsers',
      'loggedOutUsers',
      'newsletterSubscribers',
      'totalUsers',
      'unverifiedUsers',
      'verifiedUsers',
    ]);
  });

  it('builds safe Mongo filters without arbitrary operator objects and keeps client boundary clean', () => {
    const filter = buildAdminUsersBaseMongoFilter({
      search: 'test',
      verified: 'verified',
      newsletter: 'subscribed',
    });
    assert.equal(filter.isVerified, true);
    assert.equal(filter.subscribeNewsletter, true);
    assert.equal(filter.$or?.length, 3);

    const qs = buildAdminUsersQueryString({
      ...DEFAULT_ADMIN_USERS_QUERY,
      page: 2,
      limit: 25,
      search: '  priya ',
      verified: 'verified',
    });
    assert.equal(qs, 'page=2&limit=25&search=priya&verified=verified');

    const uiSource = fs.readFileSync(
      path.join(process.cwd(), 'app', 'admin', 'Users', 'page.tsx'),
      'utf8'
    );
    assert.match(uiSource, /@\/lib\/admin-users-shared/);
    assert.doesNotMatch(uiSource, /from\s+['"]@\/lib\/admin-users['"]/);
    assert.match(uiSource, /document\.hidden/);
  });

  it('prevents stale or overlapping frontend requests from overwriting newer query results', () => {
    const tracker = new AdminUsersRequestTracker();

    const first = tracker.begin({ abortPrevious: true });
    assert.ok(first);
    assert.equal(tracker.isCurrent(first.seq, first.controller), true);

    // Non-aborting poll is skipped while an active query is in flight
    const overlappingPoll = tracker.begin({ abortPrevious: false });
    assert.equal(overlappingPoll, null);

    // A newer search query aborts the older request and invalidates its sequence token
    const second = tracker.begin({ abortPrevious: true });
    assert.ok(second);
    assert.equal(first.controller.signal.aborted, true);
    assert.equal(tracker.isCurrent(first.seq, first.controller), false);
    assert.equal(tracker.isCurrent(second.seq, second.controller), true);

    tracker.finish(first.controller);
    assert.equal(tracker.isCurrent(second.seq, second.controller), true);

    tracker.abortAll();
    assert.equal(tracker.isCurrent(second.seq, second.controller), false);
  });
});
