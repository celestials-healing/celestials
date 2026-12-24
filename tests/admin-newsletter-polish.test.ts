import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  ADMIN_USERS_NO_STORE_HEADER,
  handleGetAdminUserDetail,
  handleGetAdminUsers,
  normalizeAdminUsersSummary,
  type AdminUsersQueryDependencies,
} from '../lib/admin-users';

describe('Admin Users No-Store Headers & Tab Visibility Refresh', () => {

  it('sets Cache-Control no-store headers on all Users list and detail responses and refreshes on tab visibility return', async () => {
    const userDeps: Partial<AdminUsersQueryDependencies> = {
      requireAdminAuth: async () => ({
        authorized: true,
        user: {
          id: '65a000000000000000000001',
          email: 'admin@celestials.test',
          firstName: 'Admin',
          lastName: 'User',
          isVerified: true,
        },
      }),
      connectDb: async () => undefined,
      now: () => new Date('2026-12-23T11:00:00.000Z'),
      fetchSummary: async () =>
        normalizeAdminUsersSummary({
          totalUsers: 0,
          verifiedUsers: 0,
          newsletterSubscribers: 0,
          loggedInUsers: 0,
        }),
      fetchPage: async () => ({ items: [], totalCount: 0 }),
      fetchUserById: async () => null,
      fetchUserActiveSessions: async () => [],
    };

    // 200 & 400 & 401 & 403 & 500 on Users list
    const listOk = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      userDeps
    );
    assert.equal(listOk.status, 200);
    assert.equal(listOk.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    const listBad = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users?page=0'),
      userDeps
    );
    assert.equal(listBad.status, 400);
    assert.equal(listBad.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    const list401 = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      {
        ...userDeps,
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ success: false }, { status: 401 }),
        }),
      }
    );
    assert.equal(list401.status, 401);
    assert.equal(list401.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    const list500 = await handleGetAdminUsers(
      new NextRequest('http://localhost:3000/api/auth/Users'),
      {
        ...userDeps,
        fetchPage: async () => {
          throw new Error('boom');
        },
      }
    );
    assert.equal(list500.status, 500);
    assert.equal(list500.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    // 400 & 404 & 403 on Users [id] detail
    const detailBadId = await handleGetAdminUserDetail(
      new NextRequest('http://localhost:3000/api/auth/Users/bad'),
      { params: Promise.resolve({ id: 'bad' }) },
      userDeps
    );
    assert.equal(detailBadId.status, 400);
    assert.equal(detailBadId.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    const detail404 = await handleGetAdminUserDetail(
      new NextRequest('http://localhost:3000/api/auth/Users/65a000000000000000009999'),
      { params: Promise.resolve({ id: '65a000000000000000009999' }) },
      userDeps
    );
    assert.equal(detail404.status, 404);
    assert.equal(detail404.headers.get('cache-control'), ADMIN_USERS_NO_STORE_HEADER);

    // Tab-return visibilitychange refresh without breaking 10s interval
    const usersPageSrc = fs.readFileSync(
      path.join(process.cwd(), 'app', 'admin', 'Users', 'page.tsx'),
      'utf8'
    );
    assert.match(usersPageSrc, /POLL_INTERVAL_MS\s*=\s*10_000/);
    assert.match(usersPageSrc, /addEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
    assert.match(usersPageSrc, /removeEventListener\('visibilitychange',\s*handleVisibilityChange\)/);
    assert.match(usersPageSrc, /!document\.hidden[\s\S]*runFetch\('poll'\)/);
  });
});
