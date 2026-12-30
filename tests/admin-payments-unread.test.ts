import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import {
  handleGetAdminPayments,
  handleGetAdminPaymentUnreadCount,
  handleMarkAdminPaymentsSeen,
  MAX_MARK_SEEN_IDS,
  type AdminPaymentRecord,
} from '../lib/admin-payments';

const ADMIN_USER = {
  id: '507f1f77bcf86cd799439011',
  email: 'admin@celestials.test',
  firstName: 'Admin',
  lastName: 'User',
  isVerified: true,
};

function makeAdminReq(url: string, method = 'GET', body?: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: {
      origin: 'http://localhost:3000',
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe('Admin Payments New/Unseen Notification & Seen Tracking', () => {
  it('1. handleGetAdminPaymentUnreadCount enforces admin auth and returns no-store unseenCount', async () => {
    const unauthRes = await handleGetAdminPaymentUnreadCount(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread'),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ message: 'Forbidden' }, { status: 403 }),
        }),
      }
    );
    assert.equal(unauthRes.status, 403);

    const okRes = await handleGetAdminPaymentUnreadCount(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread'),
      {
        requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
        connectDb: async () => undefined,
        countUnseenPayments: async () => 4,
      }
    );
    assert.equal(okRes.status, 200);
    assert.match(okRes.headers.get('cache-control') ?? '', /no-store/);
    const json = await okRes.json();
    assert.equal(json.success, true);
    assert.equal(json.unseenCount, 4);
  });

  it('2. handleMarkAdminPaymentsSeen enforces CSRF, auth, rate limits, validates ObjectIds, and updates seen state', async () => {
    const csrfBlocked = await handleMarkAdminPaymentsSeen(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread', 'POST', {
        seenIds: ['507f1f77bcf86cd799439021'],
      }),
      {
        checkCsrf: () => NextResponse.json({ message: 'CSRF invalid' }, { status: 403 }),
      }
    );
    assert.equal(csrfBlocked.status, 403);

    const rateLimited = await handleMarkAdminPaymentsSeen(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread', 'POST', {
        seenIds: ['507f1f77bcf86cd799439021'],
      }),
      {
        checkCsrf: () => null,
        requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
        enforceRateLimit: async () =>
          NextResponse.json({ message: 'Too many requests' }, { status: 429 }),
      }
    );
    assert.equal(rateLimited.status, 429);

    const invalidCases = [
      { seenIds: [] },
      { seenIds: ['not-an-object-id'] },
      { seenIds: Array.from({ length: MAX_MARK_SEEN_IDS + 1 }, () => '507f1f77bcf86cd799439021') },
      { markAllBefore: '2026-12-30T00:00:00.000Z'.padEnd(80, ' ') },
    ];
    for (const payload of invalidCases) {
      const badRes = await handleMarkAdminPaymentsSeen(
        makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread', 'POST', payload),
        {
          checkCsrf: () => null,
          requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
          enforceRateLimit: async () => null,
        }
      );
      assert.equal(badRes.status, 400);
    }

    const stored = new Map<string, Date | null>([
      ['507f1f77bcf86cd799439021', null],
      ['507f1f77bcf86cd799439022', null],
      ['507f1f77bcf86cd799439023', null],
    ]);

    const seenRes = await handleMarkAdminPaymentsSeen(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread', 'POST', {
        seenIds: ['507f1f77bcf86cd799439021', '507f1f77bcf86cd799439022'],
      }),
      {
        checkCsrf: () => null,
        requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
        enforceRateLimit: async () => null,
        connectDb: async () => undefined,
        now: () => new Date('2026-12-30T10:00:00.000Z'),
        markPaymentsSeen: async (ids, seenAt) => {
          let modified = 0;
          for (const id of ids) {
            if (stored.has(id) && stored.get(id) === null) {
              stored.set(id, seenAt);
              modified += 1;
            }
          }
          return modified;
        },
        countUnseenPayments: async () =>
          Array.from(stored.values()).filter((v) => v === null).length,
      }
    );
    assert.equal(seenRes.status, 200);
    const seenJson = await seenRes.json();
    assert.equal(seenJson.success, true);
    assert.equal(seenJson.markedCount, 2);
    assert.equal(seenJson.unseenCount, 1);

    // Unfiltered markAllBefore clears all unseen orders up to snapshot time (clamped to now)
    let capturedCutoff: Date | null | undefined;
    const markAllRes = await handleMarkAdminPaymentsSeen(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments/unread', 'POST', {
        markAllBefore: '2099-01-01T00:00:00.000Z',
      }),
      {
        checkCsrf: () => null,
        requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
        enforceRateLimit: async () => null,
        connectDb: async () => undefined,
        now: () => new Date('2026-12-30T10:00:00.000Z'),
        markPaymentsSeen: async (_ids, _seenAt, cutoff) => {
          capturedCutoff = cutoff;
          return 1;
        },
        countUnseenPayments: async () => 0,
      }
    );
    assert.equal(markAllRes.status, 200);
    assert.equal(capturedCutoff?.toISOString(), '2026-12-30T10:00:00.000Z');
    assert.equal((await markAllRes.json()).unseenCount, 0);
  });

  it('3. handleGetAdminPayments flags unseen rows with isNew=true and clears isNew once seen', async () => {
    const mockRows = [
      {
        _id: '507f1f77bcf86cd799439021',
        orderId: 'order_new_1',
        paymentId: 'pay_new_1',
        amount: 10000,
        userId: '507f1f77bcf86cd799439099',
        userEmail: 'seeker@example.com',
        userName: 'Seeker',
        itemType: 'yoga-service',
        itemId: 'yoga-retreats-wellness-festivals-and-collaborations',
        status: 'SUCCESS',
        confirmationEmailSentAt: new Date('2026-12-30T09:50:05.000Z'),
        adminSeenAt: null,
        createdAt: new Date('2026-12-30T09:50:00.000Z'),
      },
      {
        _id: '507f1f77bcf86cd799439020',
        orderId: 'order_old_1',
        paymentId: 'pay_old_1',
        amount: 4000,
        userEmail: 'seeker@example.com',
        userName: 'Seeker',
        itemType: 'reiki-service',
        itemId: 'reiki-healing-distance-reiki-healing',
        status: 'SUCCESS',
        adminSeenAt: new Date('2026-12-29T12:00:00.000Z'),
        createdAt: new Date('2026-12-29T11:00:00.000Z'),
      },
    ] as AdminPaymentRecord[];

    const res = await handleGetAdminPayments(
      makeAdminReq('http://localhost:3000/api/razorpay/Payments'),
      {
        requireAdminAuth: async () => ({ authorized: true, user: ADMIN_USER }),
        connectDb: async () => undefined,
        fetchPage: async () => ({ payments: mockRows, totalCount: mockRows.length }),
        countUnseenPayments: async () => 1,
      }
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.unseenCount, 1);
    assert.equal(json.payments[0].isNew, true);
    assert.equal(json.payments[1].isNew, false);
    assert.equal('adminSeenAt' in json.payments[0], false);
    assert.equal('userId' in json.payments[0], false);
    assert.equal('confirmationEmailSentAt' in json.payments[0], false);
  });

  it('4. Admin Sidebar and Payment page include count badge and one-time New order tag', () => {
    const root = process.cwd();
    const sidebarSrc = fs.readFileSync(path.join(root, 'app/admin/sidebar.tsx'), 'utf8');
    const paymentPageSrc = fs.readFileSync(path.join(root, 'app/admin/Payment/page.tsx'), 'utf8');

    assert.match(sidebarSrc, /\/api\/razorpay\/Payments\/unread/);
    assert.match(sidebarSrc, /celestials:payments-unseen-updated/);
    assert.match(sidebarSrc, /badgeCount:\s*isPaymentsRoute\s*\?\s*0\s*:\s*unseenPaymentsCount/);
    assert.match(paymentPageSrc, /p\.isNew/);
    assert.match(paymentPageSrc, />\s*New\s*</);
    assert.match(paymentPageSrc, /\/api\/razorpay\/Payments\/unread/);
  });
});
