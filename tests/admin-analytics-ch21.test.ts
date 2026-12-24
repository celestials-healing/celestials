import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest, NextResponse } from 'next/server';
import {
  buildAnalyticsSummaryFromBuckets,
  computePaymentAnalyticsFromRecords,
  handleGetAdminAnalytics,
  isValidAdminAnalytics,
  type AnalyticsPaymentRecord,
} from '../lib/admin-analytics';

describe('CH-21 Admin Dashboard Payment Analytics', () => {
  it('returns zeroed 12-month series when there are no successful payments', () => {
    const refDate = new Date('2026-06-15T10:00:00.000Z');
    const summary = computePaymentAnalyticsFromRecords([], refDate);

    assert.equal(summary.totalOrders, 0);
    assert.equal(summary.totalRevenue, 0);
    assert.equal(summary.currency, 'INR');
    assert.equal(summary.monthlyRevenue.length, 12);
    assert.deepEqual(
      summary.monthlyRevenue.map((m) => m.label),
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    );
    assert.equal(
      summary.monthlyRevenue.every((m) => m.revenue === 0 && m.orders === 0),
      true
    );
  });

  it('aggregates more than 50 successful payments without truncation and excludes failed/pending records', () => {
    const records: AnalyticsPaymentRecord[] = [];

    // 75 successful payments (> 50 default pagination limit) across multiple months in 2026
    for (let i = 0; i < 30; i++) {
      records.push({
        amount: 500,
        status: 'SUCCESS',
        createdAt: '2026-01-10T08:00:00.000Z',
      });
    }
    for (let i = 0; i < 25; i++) {
      records.push({
        amount: 1200,
        status: 'SUCCESS',
        createdAt: '2026-03-15T08:00:00.000Z',
      });
    }
    for (let i = 0; i < 20; i++) {
      records.push({
        amount: 19.99,
        status: 'SUCCESS',
        createdAt: '2026-11-20T08:00:00.000Z',
      });
    }

    // Non-successful or invalid payments that MUST be excluded
    records.push(
      { amount: 99999, status: 'FAILED', createdAt: '2026-01-11T08:00:00.000Z' },
      { amount: 50000, status: 'PENDING', createdAt: '2026-03-16T08:00:00.000Z' },
      { amount: 25000, status: 'CREATED', createdAt: '2026-05-01T08:00:00.000Z' },
      { amount: 15000, status: 'REFUNDED', createdAt: '2026-06-01T08:00:00.000Z' },
      { amount: 0, status: 'SUCCESS', createdAt: '2026-07-01T08:00:00.000Z' },
      { amount: -500, status: 'SUCCESS', createdAt: '2026-08-01T08:00:00.000Z' },
      { amount: NaN, status: 'SUCCESS', createdAt: '2026-09-01T08:00:00.000Z' }
    );

    const summary = computePaymentAnalyticsFromRecords(
      records,
      new Date('2026-12-23T06:00:00.000Z')
    );

    // 30*500 + 25*1200 + 20*19.99 = 15000 + 30000 + 399.8 = 45399.8
    assert.equal(summary.totalOrders, 75);
    assert.equal(summary.totalRevenue, 45399.8);
    assert.equal(summary.monthlyRevenue.length, 12);

    const jan = summary.monthlyRevenue.find((m) => m.label === 'Jan');
    const feb = summary.monthlyRevenue.find((m) => m.label === 'Feb');
    const mar = summary.monthlyRevenue.find((m) => m.label === 'Mar');
    const nov = summary.monthlyRevenue.find((m) => m.label === 'Nov');

    assert.equal(jan?.orders, 30);
    assert.equal(jan?.revenue, 15000);
    assert.equal(feb?.orders, 0);
    assert.equal(feb?.revenue, 0);
    assert.equal(mar?.orders, 25);
    assert.equal(mar?.revenue, 30000);
    assert.equal(nov?.orders, 20);
    assert.equal(nov?.revenue, 399.8);

    // Monthly totals MUST agree with overall totals
    const monthlyOrderSum = summary.monthlyRevenue.reduce((s, m) => s + m.orders, 0);
    const monthlyRevenueSum =
      Math.round(summary.monthlyRevenue.reduce((s, m) => s + m.revenue, 0) * 100) / 100;
    assert.equal(monthlyOrderSum, summary.totalOrders);
    assert.equal(monthlyRevenueSum, summary.totalRevenue);
  });

  it('keeps monthly and overall totals in agreement across multi-year spans and empty gap months', () => {
    const summary = buildAnalyticsSummaryFromBuckets([
      { year: 2025, month: 11, orders: 2, revenue: 10000 },
      { year: 2026, month: 2, orders: 3, revenue: 21000.5 },
    ]);

    assert.deepEqual(
      summary.monthlyRevenue.map((m) => m.label),
      ['Nov 2025', 'Dec 2025', 'Jan 2026', 'Feb 2026']
    );
    assert.equal(summary.totalOrders, 5);
    assert.equal(summary.totalRevenue, 31000.5);
    assert.equal(
      summary.monthlyRevenue.reduce((s, m) => s + m.revenue, 0),
      summary.totalRevenue
    );
    assert.equal(isValidAdminAnalytics(summary), true);
  });

  it('enforces admin authentication on GET /api/admin/analytics and exposes no customer/payment PII', async () => {
    let dbCalled = false;

    const unauthRes = await handleGetAdminAnalytics(
      new NextRequest('http://localhost:3000/api/admin/analytics'),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
        }),
        connectDb: async () => {
          dbCalled = true;
          return {};
        },
      }
    );
    assert.equal(unauthRes.status, 401);
    assert.equal(dbCalled, false);

    const forbiddenRes = await handleGetAdminAnalytics(
      new NextRequest('http://localhost:3000/api/admin/analytics'),
      {
        requireAdminAuth: async () => ({
          authorized: false,
          response: NextResponse.json({ error: 'Forbidden' }, { status: 403 }),
        }),
      }
    );
    assert.equal(forbiddenRes.status, 403);

    const okRes = await handleGetAdminAnalytics(
      new NextRequest('http://localhost:3000/api/admin/analytics'),
      {
        requireAdminAuth: async () => ({
          authorized: true,
          user: {
            id: '507f1f77bcf86cd799439011',
            email: 'admin@example.com',
            firstName: 'Admin',
            lastName: 'User',
            isVerified: true,
          },
        }),
        connectDb: async () => ({}),
        fetchMonthlyBuckets: async () => [
          { year: 2026, month: 4, orders: 60, revenue: 120000 },
          { year: 2026, month: 5, orders: 5, revenue: 15000 },
        ],
        now: () => new Date('2026-06-01T00:00:00.000Z'),
      }
    );

    assert.equal(okRes.status, 200);
    const body = await okRes.json();
    assert.equal(body.success, true);
    assert.equal(body.analytics.totalOrders, 65);
    assert.equal(body.analytics.totalRevenue, 135000);
    assert.equal(body.analytics.monthlyRevenue.length, 12);
    assert.equal(isValidAdminAnalytics(body.analytics), true);
    assert.equal('payments' in body, false);
    assert.equal('userEmail' in body.analytics, false);
  });
});
