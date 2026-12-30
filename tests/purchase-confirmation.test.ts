import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  buildPurchaseConfirmationEmail,
  CELESTIALS_SUPPORT_EMAIL,
  CELESTIALS_SUPPORT_PHONE,
  dispatchPurchaseConfirmationEmail,
  PURCHASE_CONFIRMATION_SUBJECT,
} from '../lib/purchase-confirmation';
import { EmailDeliveryError, type EmailSendPayload } from '../lib/email';
import {
  handleVerifyRazorpayPayment,
  settleVerifiedRazorpayPayment,
  type PaymentOrderRecordData,
  type PaymentRecordData,
  type RazorpayVerifyDependencies,
} from '../lib/razorpay-verify';

const ROOT = process.cwd();
const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439022';
const COURSE_ID = '507f1f77bcf86cd799439033';
const KEY_SECRET = 'purchase_email_test_secret_12345';

function sign(orderId: string, paymentId: string): string {
  return crypto
    .createHmac('sha256', KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex');
}

function makeVerifyReq(orderId: string, paymentId: string, bodyExtra: Record<string, unknown> = {}): NextRequest {
  return new NextRequest('http://localhost:3000/api/razorpay/verify', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify({
      razorpay_order_id: orderId,
      razorpay_payment_id: paymentId,
      razorpay_signature: sign(orderId, paymentId),
      ...bodyExtra,
    }),
  });
}

describe('Purchase Confirmation Email & Verified Settlement Integration', () => {
  it('1. Builds branded thank-you email with order no, item, contact details, Purchase More button, and HTML escaping', () => {
    const built = buildPurchaseConfirmationEmail({
      recipientEmail: 'Verified.Customer@Example.com',
      recipientName: '<script>alert(1)</script> Priya',
      orderId: 'order_ABC123456',
      paymentId: 'pay_XYZ987654',
      itemName: 'Vedic Birth Chart & Consultation',
      itemType: 'astrology-service',
      amountRupees: 2100,
      baseUrl: 'https://celestialshealing.example.com',
    });

    assert.equal(built.to, 'verified.customer@example.com');
    assert.equal(built.subject, PURCHASE_CONFIRMATION_SUBJECT);
    assert.equal(built.websiteUrl, 'https://celestialshealing.example.com/');
    assert.equal(built.contactUrl, 'https://celestialshealing.example.com/ContactUs');

    // Text version
    assert.match(built.text, /Thank you for your purchase with Celestials Healing/i);
    assert.match(built.text, /Order No:\s*order_ABC123456/);
    assert.match(built.text, /Payment ID:\s*pay_XYZ987654/);
    assert.match(built.text, /Vedic Birth Chart & Consultation/);
    assert.match(built.text, /₹2,100/);
    assert.match(built.text, new RegExp(CELESTIALS_SUPPORT_EMAIL.replace('.', '\\.')));
    assert.ok(built.text.includes(CELESTIALS_SUPPORT_PHONE));
    assert.ok(built.text.includes('https://celestialshealing.example.com/'));

    // HTML version escapes user-controlled text and embeds Purchase More CTA button
    assert.ok(!built.html.includes('<script>alert(1)</script>'));
    assert.ok(built.html.includes('&lt;script&gt;alert(1)&lt;/script&gt; Priya'));
    assert.ok(built.html.includes('order_ABC123456'));
    assert.ok(built.html.includes('Purchase More'));
    assert.ok(built.html.includes('href="https://celestialshealing.example.com/"'));
    assert.ok(built.html.includes(`mailto:${CELESTIALS_SUPPORT_EMAIL}`));
    assert.ok(built.html.includes(CELESTIALS_SUPPORT_PHONE));
  });

  it('2. dispatchPurchaseConfirmationEmail sends via sendEmailFn and never throws on SMTP failure', async () => {
    const sent: EmailSendPayload[] = [];
    const ok = await dispatchPurchaseConfirmationEmail(
      {
        recipientEmail: 'seeker@example.com',
        recipientName: 'Seeker',
        orderId: 'order_TEST_001',
        paymentId: 'pay_TEST_001',
        itemName: 'Reiki Level 1',
        itemType: 'reiki-service',
        amountRupees: 1500,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' } as unknown as NodeJS.ProcessEnv,
      },
      {
        sendEmailFn: async (payload) => {
          sent.push(payload);
          return {
            success: true,
            messageId: '<msg-purchase-1@example.com>',
            accepted: ['seeker@example.com'],
            rejected: [],
            fromAddress: 'noreply@example.com',
          };
        },
      }
    );
    assert.equal(ok, true);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'seeker@example.com');

    const failed = await dispatchPurchaseConfirmationEmail(
      {
        recipientEmail: 'seeker@example.com',
        orderId: 'order_TEST_002',
        amountRupees: 1500,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' } as unknown as NodeJS.ProcessEnv,
      },
      {
        sendEmailFn: async () => {
          throw new EmailDeliveryError('Failed to send email', { name: 'Error', code: 'ECONNRESET' });
        },
      }
    );
    assert.equal(failed, false);
  });

  it('3. Sends purchase confirmation strictly to verified logged-in email once per payment (ignores tampered payload email, skips unverified, skips duplicates)', async () => {
    const sentEmails: Array<{
      recipientEmail: string;
      orderId: string;
      paymentId?: string;
      itemName?: string | null;
      amountRupees: number;
    }> = [];
    const markedSent: string[] = [];

    const savedByPaymentId = new Map<string, PaymentRecordData>();
    const savedByOrderId = new Map<string, PaymentRecordData>();
    const orders = new Map<string, PaymentOrderRecordData>([
      [
        'order_reiki_verified',
        {
          orderId: 'order_reiki_verified',
          userId: USER_ID,
          userEmail: 'verified.buyer@example.com',
          itemType: 'reiki-service',
          itemId: 'reiki-level-1',
          amountPaise: 300000,
          amountRupees: 3000,
          currency: 'INR',
          status: 'CREATED',
        },
      ],
      [
        'order_product_unverified',
        {
          orderId: 'order_product_unverified',
          userId: USER_ID,
          userEmail: 'unverified.buyer@example.com',
          itemType: 'product',
          itemId: PRODUCT_ID,
          amountPaise: 150000,
          amountRupees: 1500,
          currency: 'INR',
          status: 'CREATED',
        },
      ],
      [
        'order_course_webhook',
        {
          orderId: 'order_course_webhook',
          userId: USER_ID,
          userEmail: 'verified.buyer@example.com',
          itemType: 'course',
          itemId: COURSE_ID,
          amountPaise: 450000,
          amountRupees: 4500,
          currency: 'INR',
          status: 'CREATED',
        },
      ],
    ]);

    const makeBaseDeps = (opts: {
      email: string;
      isVerified: boolean;
      sendResult?: boolean;
    }): Partial<RazorpayVerifyDependencies> => ({
      enforceVerifyRateLimit: async () => null,
      getUserFromRequest: async () => ({
        userId: USER_ID,
        email: opts.email,
        firstName: 'Moksha',
        lastName: 'Buyer',
        isVerified: opts.isVerified,
        sessionId: 'f'.repeat(64),
        tokenType: 'access',
      }),
      connectDb: async () => undefined,
      findUserById: async () => ({
        _id: USER_ID,
        email: opts.email,
        firstName: 'Moksha',
        lastName: 'Buyer',
        isVerified: opts.isVerified,
        requiresEmailVerification: true,
      }),
      findProductById: async () => ({
        _id: PRODUCT_ID,
        name: 'Rose Quartz Crystal',
        onSale: 'No',
        price: 1500,
        priceDrop: 0,
      }),
      findCourseById: async () => ({
        _id: COURSE_ID,
        title: 'Master Reiki Certification',
        originalPrice: 5000,
        discountedPrice: 4500,
      }),
      getRazorpayCredentials: () => ({ keyId: 'rzp_test_key', keySecret: KEY_SECRET }),
      fetchRazorpayOrder: async (oid) => {
        const stored = orders.get(oid)!;
        return {
          id: oid,
          amount: stored.amountPaise,
          currency: 'INR',
          status: 'paid',
          notes: {
            itemType: stored.itemType,
            itemId: stored.itemId,
            userId: USER_ID,
            userEmail: opts.email,
          },
        };
      },
      fetchRazorpayPayment: async (pid) => {
        const oid =
          pid === 'pay_reiki_verified'
            ? 'order_reiki_verified'
            : pid === 'pay_product_unverified'
              ? 'order_product_unverified'
              : 'order_course_webhook';
        const stored = orders.get(oid)!;
        return {
          id: pid,
          order_id: oid,
          amount: stored.amountPaise,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        };
      },
      findPaymentByPaymentId: async (pid) => savedByPaymentId.get(pid) ?? null,
      findPaymentByOrderId: async (oid) => savedByOrderId.get(oid) ?? null,
      saveVerifiedPayment: async (input) => {
        const rec: PaymentRecordData = { _id: input.paymentId, ...input };
        savedByPaymentId.set(input.paymentId, rec);
        savedByOrderId.set(input.orderId, rec);
        return rec;
      },
      findPaymentOrderByOrderId: async (oid) => orders.get(oid) ?? null,
      markPaymentOrderPaid: async ({ orderId, paymentId }) => {
        const existing = orders.get(orderId)!;
        const next: PaymentOrderRecordData = { ...existing, status: 'PAID', paymentId };
        orders.set(orderId, next);
        return next;
      },
      sendPurchaseConfirmationEmail: async (input) => {
        sentEmails.push(input);
        return opts.sendResult ?? true;
      },
      markConfirmationEmailSent: async (pid) => {
        markedSent.push(pid);
      },
    });

    // Case A: Verified logged-in user purchases Reiki service (client payload attempts tampered email -> ignored)
    const verifyRes = await handleVerifyRazorpayPayment(
      makeVerifyReq('order_reiki_verified', 'pay_reiki_verified', {
        user: { name: 'Attacker', email: 'attacker@evil.example' },
      }),
      makeBaseDeps({ email: 'verified.buyer@example.com', isVerified: true })
    );
    assert.equal(verifyRes.status, 200);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].recipientEmail, 'verified.buyer@example.com');
    assert.equal(sentEmails[0].orderId, 'order_reiki_verified');
    assert.equal(sentEmails[0].paymentId, 'pay_reiki_verified');
    assert.equal(sentEmails[0].amountRupees, 3000);
    assert.ok(sentEmails[0].itemName && sentEmails[0].itemName.toLowerCase().includes('reiki'));
    assert.deepEqual(markedSent, ['pay_reiki_verified']);

    // Case B: Idempotent retry / webhook duplicate does NOT send a duplicate email
    const retryRes = await handleVerifyRazorpayPayment(
      makeVerifyReq('order_reiki_verified', 'pay_reiki_verified'),
      makeBaseDeps({ email: 'verified.buyer@example.com', isVerified: true })
    );
    assert.equal(retryRes.status, 200);
    assert.equal(sentEmails.length, 1);

    // Case C: Unverified user pending mandatory email verification does NOT receive email
    const unverifiedRes = await handleVerifyRazorpayPayment(
      makeVerifyReq('order_product_unverified', 'pay_product_unverified'),
      makeBaseDeps({ email: 'unverified.buyer@example.com', isVerified: false })
    );
    assert.equal(unverifiedRes.status, 200);
    assert.equal(sentEmails.length, 1);

    // Case C2: Legacy/Admin account allowed to log in (requiresEmailVerification undefined) DOES receive email
    const legacyAdminDeps = makeBaseDeps({
      email: 'verified.buyer@example.com',
      isVerified: false,
    });
    const baseFindUser = legacyAdminDeps.findUserById!;
    legacyAdminDeps.findUserById = async (id) => {
      const u = await baseFindUser(id);
      return u ? { ...u, requiresEmailVerification: undefined } : null;
    };
    orders.set('order_legacy_admin', {
      orderId: 'order_legacy_admin',
      userId: USER_ID,
      userEmail: 'verified.buyer@example.com',
      itemType: 'product',
      itemId: PRODUCT_ID,
      amountPaise: 150000,
      amountRupees: 1500,
      currency: 'INR',
      status: 'CREATED',
    });
    const origFetchPay = legacyAdminDeps.fetchRazorpayPayment!;
    legacyAdminDeps.fetchRazorpayPayment = async (pid, creds) => {
      if (pid === 'pay_legacy_admin') {
        return {
          id: pid,
          order_id: 'order_legacy_admin',
          amount: 150000,
          currency: 'INR',
          status: 'captured',
          amount_refunded: 0,
        };
      }
      return origFetchPay(pid, creds);
    };
    const legacyRes = await handleVerifyRazorpayPayment(
      makeVerifyReq('order_legacy_admin', 'pay_legacy_admin'),
      legacyAdminDeps
    );
    assert.equal(legacyRes.status, 200);
    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[1].recipientEmail, 'verified.buyer@example.com');
    assert.equal(sentEmails[1].itemName, 'Rose Quartz Crystal');

    // Case D: Cookie-free webhook/reconcile settlement for verified user resolves course title & handles SMTP failure gracefully
    const webhookRes = await settleVerifiedRazorpayPayment(
      { orderId: 'order_course_webhook', paymentId: 'pay_course_webhook' },
      makeBaseDeps({
        email: 'verified.buyer@example.com',
        isVerified: true,
        sendResult: false, // Simulate non-fatal SMTP failure
      })
    );
    assert.equal(webhookRes.ok, true);
    assert.equal(sentEmails.length, 3);
    assert.equal(sentEmails[2].recipientEmail, 'verified.buyer@example.com');
    assert.equal(sentEmails[2].itemName, 'Master Reiki Certification');
    assert.equal(sentEmails[2].amountRupees, 4500);
    // Email failure does not mark sent or break payment settlement
    assert.deepEqual(markedSent, ['pay_reiki_verified', 'pay_legacy_admin']);
  });

  it('4. Ensures purchase-confirmation module is never imported by client components', () => {
    const clientFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (/^['"]use client['"]/m.test(content)) {
            clientFiles.push(full);
          }
        }
      }
    };
    walk(path.join(ROOT, 'app'));
    walk(path.join(ROOT, 'lib'));

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, 'utf8');
      assert.equal(
        content.includes('purchase-confirmation'),
        false,
        `Client component ${file} must not import server-only purchase-confirmation`
      );
    }
  });
});
