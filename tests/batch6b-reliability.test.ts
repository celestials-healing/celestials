import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {
  MAX_SIGNUP_PASSWORD_BYTES,
  PASSWORD_REQUIREMENTS_HINT,
  sanitizeRedirectPath,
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
});
