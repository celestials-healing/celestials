import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import {
  isValidEmailAddress,
  MAX_SIGNUP_PASSWORD_BYTES,
  PASSWORD_REQUIREMENTS_HINT,
  sanitizeRedirectPath,
  validateEmailAddress,
  validatePasswordComplexity,
} from '../lib/password-policy';
import { validateSignupData } from '../lib/validation';

describe('Batch 6B — Pure unit reliability, validation, and redirect checks (zero DB)', () => {
  it('sanitizeRedirectPath allows safe relative internal paths and rejects unsafe targets', () => {
    assert.equal(sanitizeRedirectPath('/admin'), '/admin');
    assert.equal(sanitizeRedirectPath('/courses?page=2#top'), '/courses?page=2#top');
    assert.equal(sanitizeRedirectPath('   /products/123  '), '/products/123');

    const unsafeTargets: Array<string | null | undefined> = [
      null,
      undefined,
      '',
      '   ',
      'https://evil.com',
      'http://evil.com/admin',
      '//evil.com',
      '///evil.com',
      '/\\evil.com',
      '/%2fevil.com',
      '/%5cevil.com',
      'javascript:alert(1)',
      '/admin:8080',
      '/@evil.com',
      '/admin\r\nSet-Cookie: a=b',
      'admin',
    ];

    for (const target of unsafeTargets) {
      assert.equal(sanitizeRedirectPath(target, '/'), '/', `Expected fallback for: ${String(target)}`);
    }
  });

  it('validatePasswordComplexity aligns client guidance with server signup validation', () => {
    assert.ok(PASSWORD_REQUIREMENTS_HINT.includes('8'));
    assert.ok(PASSWORD_REQUIREMENTS_HINT.includes('72'));

    assert.equal(validatePasswordComplexity('ValidPass1').valid, true);
    assert.equal(validatePasswordComplexity('short1A').valid, false);
    assert.equal(validatePasswordComplexity('lowercase1').valid, false);
    assert.equal(validatePasswordComplexity('UPPERCASE1').valid, false);
    assert.equal(validatePasswordComplexity('NoNumbersHere').valid, false);

    // 19 4-byte emoji (76 UTF-8 bytes) > 72 bytes even though .length is smaller
    const overByteLimit = `${'🔒'.repeat(19)}Ab1`;
    assert.equal(validatePasswordComplexity(overByteLimit).valid, false);

    const serverErrors = validateSignupData({
      firstName: 'Asha',
      lastName: 'Devi',
      email: 'asha@example.com',
      password: 'ValidPass1',
      confirmPassword: 'ValidPass1',
      subscribeNewsletter: false,
    });
    assert.equal(serverErrors.length, 0);

    const serverByteErrors = validateSignupData({
      firstName: 'Asha',
      lastName: 'Devi',
      email: 'asha@example.com',
      password: overByteLimit,
      confirmPassword: overByteLimit,
      subscribeNewsletter: false,
    });
    assert.ok(
      serverByteErrors.some((e) => e.message.includes(String(MAX_SIGNUP_PASSWORD_BYTES)))
    );
  });

  it('connectToDatabase resets cached promise on connection failure and recovers on retry', async () => {
    process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/never_connects_mock';
    const { connectToDatabase } = await import('../lib/mongodb');

    const globalState = globalThis as unknown as {
      mongoose?: { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
    };
    const originalConnect = mongoose.connect;
    let calls = 0;

    try {
      (mongoose as unknown as { connect: () => Promise<typeof mongoose> }).connect = async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('Transient connection failure');
        }
        return { connection: { readyState: 1 } } as unknown as typeof mongoose;
      };

      await assert.rejects(() => connectToDatabase(), /Transient connection failure/);
      assert.equal(globalState.mongoose?.promise, null);
      assert.equal(globalState.mongoose?.conn, null);

      const recovered = await connectToDatabase();
      assert.equal(calls, 2);
      assert.ok(recovered);
    } finally {
      (mongoose as unknown as { connect: typeof mongoose.connect }).connect = originalConnect;
      if (globalState.mongoose) {
        globalState.mongoose.conn = null;
        globalState.mongoose.promise = null;
      }
    }
  });

  it('validateEmailAddress strictly enforces valid signup emails across client and server', () => {
    const validEmails = [
      'asha@example.com',
      '  First.Last+tag@sub.domain.co.uk  ',
      'user_name-1@celestials.in',
      'admin@celestials.test',
      'user@xn--bcher-kva.de',
    ];
    for (const email of validEmails) {
      const check = validateEmailAddress(email);
      assert.equal(check.valid, true, `Expected valid email: ${email}`);
      assert.equal(isValidEmailAddress(email), true);
      assert.equal(
        validateSignupData({
          firstName: 'Asha',
          lastName: 'Devi',
          email,
          password: 'ValidPass1',
          confirmPassword: 'ValidPass1',
        }).filter((e) => e.field === 'email').length,
        0
      );
    }

    const invalidEmails = [
      '',
      '   ',
      'plainaddress',
      'user@gmail',
      'user@localhost',
      'user@gmail.c',
      'user@domain.123',
      'user..name@gmail.com',
      '.user@gmail.com',
      'user.@gmail.com',
      'user@.gmail.com',
      'user@gmail..com',
      'user@gmail.com.',
      'user@-gmail.com',
      'user@gmail-.com',
      'user@@gmail.com',
      'user name@gmail.com',
      'user@sub_domain.com',
      `${'a'.repeat(65)}@gmail.com`,
      `${'a'.repeat(246)}@gmail.com`,
    ];
    for (const email of invalidEmails) {
      const check = validateEmailAddress(email);
      assert.equal(check.valid, false, `Expected invalid email: ${email}`);
      assert.equal(isValidEmailAddress(email), false);
      const signupErrors = validateSignupData({
        firstName: 'Asha',
        lastName: 'Devi',
        email,
        password: 'ValidPass1',
        confirmPassword: 'ValidPass1',
      });
      assert.ok(
        signupErrors.some((e) => e.field === 'email'),
        `Expected signup email error for: ${email}`
      );
    }

    const registerSrc = fs.readFileSync(
      path.join(process.cwd(), 'app', 'Register', 'page.tsx'),
      'utf8'
    );
    assert.ok(registerSrc.includes('validateEmailAddress'));
    assert.ok(registerSrc.includes('handleEmailBlur'));
    assert.ok(registerSrc.includes('noValidate'));
  });
});
