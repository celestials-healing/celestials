import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import {
  buildSmtpTransportOptions,
  createSmtpTransporter,
  EmailDeliveryError,
  EmailValidationError,
  resolveSmtpConfig,
  sendEmail,
  SmtpConfigurationError,
  verifySmtpConnection,
  type SmtpTransporterLike,
} from '../lib/email';

const ROOT = process.cwd();
const MOCK_USER = 'mock.sender@gmail.com';
const MOCK_PASS = 'mock_app_password_never_used_1234';
const MOCK_FROM = 'mock.sender@gmail.com';

function makeValidGmailEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: MOCK_USER,
    SMTP_PASS: MOCK_PASS,
    SMTP_FROM_EMAIL: MOCK_FROM,
    SMTP_FROM_NAME: 'Celestials Healing',
    ...overrides,
  } as unknown as NodeJS.ProcessEnv;
}

describe('Gmail SMTP Integration — Phase 1 Infrastructure (Zero Network / Zero DB)', () => {
  it('1. Validates Gmail port 587 STARTTLS configuration and supports generic SMTP providers', () => {
    const gmailConfig = resolveSmtpConfig(makeValidGmailEnv());
    assert.equal(gmailConfig.host, 'smtp.gmail.com');
    assert.equal(gmailConfig.port, 587);
    assert.equal(gmailConfig.secure, false);
    assert.equal(gmailConfig.requireTLS, true);
    assert.deepEqual(gmailConfig.from, {
      name: 'Celestials Healing',
      address: MOCK_FROM,
    });

    const gmailOpts = buildSmtpTransportOptions(gmailConfig);
    assert.equal(gmailOpts.secure, false);
    assert.equal(gmailOpts.requireTLS, true);
    assert.equal(gmailOpts.ignoreTLS, false);
    assert.equal(gmailOpts.tls?.rejectUnauthorized, true);
    assert.equal(gmailOpts.tls?.minVersion, 'TLSv1.2');

    // Also supports implicit TLS on port 465 and custom SMTP providers
    const customConfig = resolveSmtpConfig(
      makeValidGmailEnv({
        SMTP_HOST: 'mail.example.org',
        SMTP_PORT: '465',
        SMTP_SECURE: 'true',
        SMTP_FROM_EMAIL: 'Support@Example.org',
        SMTP_FROM_NAME: '',
      })
    );
    assert.equal(customConfig.host, 'mail.example.org');
    assert.equal(customConfig.port, 465);
    assert.equal(customConfig.secure, true);
    assert.equal(customConfig.requireTLS, false);
    assert.deepEqual(customConfig.from, {
      name: 'Celestials Healing',
      address: 'support@example.org',
    });
  });

  it('2. Rejects missing required SMTP variables without leaking configured secrets', () => {
    for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL']) {
      assert.throws(
        () => resolveSmtpConfig(makeValidGmailEnv({ [key]: undefined })),
        (err: unknown) => {
          assert.ok(err instanceof SmtpConfigurationError);
          assert.ok(err.message.includes(key));
          assert.equal(err.message.includes(MOCK_PASS), false);
          assert.equal(err.message.includes(MOCK_USER), false);
          return true;
        }
      );
    }
  });

  it('3. Rejects invalid SMTP ports and insecure TLS combinations', () => {
    const badConfigs: Array<Record<string, string>> = [
      { SMTP_PORT: 'abc' },
      { SMTP_PORT: '0' },
      { SMTP_PORT: '65536' },
      { SMTP_PORT: '-587' },
      { SMTP_PORT: '587', SMTP_SECURE: 'true' },
      { SMTP_PORT: '465', SMTP_SECURE: 'false' },
      { SMTP_PORT: '25', SMTP_SECURE: 'false' },
      { SMTP_SECURE: 'maybe' },
      { SMTP_HOST: 'smtp.gmail.com/bad' },
      { SMTP_FROM_EMAIL: 'not-an-email' },
      { SMTP_FROM_NAME: 'Bad\r\nHeader' },
    ];

    for (const override of badConfigs) {
      assert.throws(
        () => resolveSmtpConfig(makeValidGmailEnv(override)),
        SmtpConfigurationError
      );
    }
  });

  it('4. Enforces valid sender identity, payload validation, and header injection protection', async () => {
    const mockFactory = () => ({
      sendMail: async () => ({ messageId: '<unused>', accepted: [], rejected: [] }),
    });

    await assert.rejects(
      () =>
        sendEmail(
          { to: 'bad-email', subject: 'Hello', text: 'Body' },
          { env: makeValidGmailEnv(), createTransport: mockFactory }
        ),
      EmailValidationError
    );

    await assert.rejects(
      () =>
        sendEmail(
          { to: 'user@example.com', subject: 'Inject\r\nBcc: evil@example.com', text: 'Body' },
          { env: makeValidGmailEnv(), createTransport: mockFactory }
        ),
      EmailValidationError
    );

    await assert.rejects(
      () =>
        sendEmail(
          { to: 'user@example.com', subject: 'Empty', text: '   ' },
          { env: makeValidGmailEnv(), createTransport: mockFactory }
        ),
      EmailValidationError
    );
  });

  it('5. Sends and verifies through mocked Nodemailer transporter with zero real network traffic', async () => {
    let capturedTransportOptions: SMTPTransport.Options | null = null;
    let capturedMailOptions: Parameters<SmtpTransporterLike['sendMail']>[0] | null = null;
    let verifiedCalled = false;
    let closeCount = 0;

    const createMockTransport = (opts: SMTPTransport.Options): SmtpTransporterLike => {
      capturedTransportOptions = opts;
      return {
        verify: async () => {
          verifiedCalled = true;
          return true;
        },
        sendMail: async (mail) => {
          capturedMailOptions = mail;
          return {
            messageId: '<mock-msg-id-1@celestials.local>',
            accepted: ['recipient@example.com'],
            rejected: [],
          };
        },
        close: () => {
          closeCount += 1;
        },
      };
    };

    const verified = await verifySmtpConnection({
      env: makeValidGmailEnv(),
      createTransport: createMockTransport,
    });
    assert.equal(verified, true);
    assert.equal(verifiedCalled, true);

    const { transporter } = createSmtpTransporter({
      env: makeValidGmailEnv(),
      createTransport: createMockTransport,
    });
    assert.ok(transporter);

    const result = await sendEmail(
      {
        to: '  Recipient@Example.com ',
        subject: 'Phase 1 Smoke Test',
        text: 'Plain text content',
        html: '<p>Plain text content</p>',
        replyTo: 'support@example.org',
      },
      {
        env: makeValidGmailEnv(),
        createTransport: createMockTransport,
      }
    );

    assert.equal(result.success, true);
    assert.equal(result.messageId, '<mock-msg-id-1@celestials.local>');
    assert.deepEqual(result.accepted, ['recipient@example.com']);
    assert.deepEqual(result.rejected, []);
    assert.equal(result.fromAddress, MOCK_FROM);
    assert.equal(closeCount, 2);

    assert.equal(capturedTransportOptions!.host, 'smtp.gmail.com');
    assert.equal(capturedTransportOptions!.port, 587);
    assert.equal(capturedTransportOptions!.secure, false);
    assert.equal(capturedTransportOptions!.requireTLS, true);
    assert.equal(capturedTransportOptions!.tls?.rejectUnauthorized, true);

    assert.deepEqual(capturedMailOptions!.from, {
      name: 'Celestials Healing',
      address: MOCK_FROM,
    });
    assert.equal(capturedMailOptions!.to, 'recipient@example.com');
    assert.equal(capturedMailOptions!.replyTo, 'support@example.org');
  });

  it('6. Redacts SMTP credentials from error logs and thrown EmailDeliveryError on failed send', async () => {
    const logged: string[] = [];
    const origError = console.error;
    console.error = (...args: unknown[]) => {
      logged.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    };

    let closed = false;
    const failingFactory = (): SmtpTransporterLike => ({
      sendMail: async () => {
        throw Object.assign(
          new Error(
            `Invalid login for user=${MOCK_USER} pass=${MOCK_PASS} Authorization: Bearer secret_tok`
          ),
          {
            code: 'EAUTH',
            responseCode: 535,
            command: 'AUTH PLAIN',
            auth: { user: MOCK_USER, pass: MOCK_PASS },
          }
        );
      },
      close: () => {
        closed = true;
      },
    });

    try {
      await assert.rejects(
        () =>
          sendEmail(
            { to: 'user@example.com', subject: 'Test', text: 'Hello' },
            { env: makeValidGmailEnv(), createTransport: failingFactory }
          ),
        (err: unknown) => {
          assert.ok(err instanceof EmailDeliveryError);
          assert.equal(err.message, 'Failed to send email');
          const serializedErr = JSON.stringify(err);
          assert.equal(serializedErr.includes(MOCK_PASS), false);
          assert.equal(serializedErr.includes(MOCK_USER), false);
          assert.equal(serializedErr.includes('secret_tok'), false);
          return true;
        }
      );

      assert.equal(closed, true);
      const combinedLogs = logged.join('\n');
      assert.ok(combinedLogs.length > 0);
      assert.equal(combinedLogs.includes(MOCK_PASS), false);
      assert.equal(combinedLogs.includes(MOCK_USER), false);
      assert.equal(combinedLogs.includes('secret_tok'), false);
    } finally {
      console.error = origError;
    }
  });

  it('7. Confirms Contact route stays uncoupled and no generic email-sending API route exists', () => {
    const contactSrc = fs.readFileSync(
      path.join(ROOT, 'app', 'api', 'Contact', 'route.ts'),
      'utf8'
    );
    assert.doesNotMatch(contactSrc, /lib\/email|sendEmail/);
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'email', 'route.ts')), false);
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'mail', 'route.ts')), false);
  });
});
