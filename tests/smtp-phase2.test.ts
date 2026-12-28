import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';
import type { SmtpTransporterLike } from '../lib/email';
import {
  parseEnvContent,
  parseSingleTestRecipient,
  runManualSmtpTest,
  SMTP_TEST_SUBJECT,
} from '../lib/smtp-test-cli';

const ROOT = process.cwd();
const MOCK_USER = 'mock.gmail.user@gmail.com';
const MOCK_PASS = 'mock_google_app_password_16ch';
const MOCK_RECIPIENT = 'Mock.Recipient@Gmail.com';

function makeValidGmailEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'test',
    SMTP_HOST: 'smtp.gmail.com',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
    SMTP_USER: MOCK_USER,
    SMTP_PASS: MOCK_PASS,
    SMTP_FROM_EMAIL: MOCK_USER,
    SMTP_FROM_NAME: 'Celestials Healing',
    ...overrides,
  } as unknown as NodeJS.ProcessEnv;
}

describe('Gmail SMTP Integration — Phase 2 Manual CLI & Config (Zero Network / Zero DB)', () => {
  it('1. parseSingleTestRecipient enforces exactly one clean recipient email', () => {
    assert.throws(() => parseSingleTestRecipient([]), /Exactly one recipient/);
    assert.throws(
      () => parseSingleTestRecipient(['one@example.com', 'two@example.com']),
      /Exactly one recipient/
    );

    const invalidInputs = [
      '',
      '   ',
      'not-an-email',
      'bad\r\n@example.com',
      'a@example.com,b@example.com',
      'a@example.com;b@example.com',
      'user@example.com (Name)',
      '<user@example.com>',
      'user name@example.com',
    ];
    for (const candidate of invalidInputs) {
      assert.throws(() => parseSingleTestRecipient([candidate]), /Invalid single recipient/);
    }

    assert.equal(parseSingleTestRecipient([`  ${MOCK_RECIPIENT}  `]), 'mock.recipient@gmail.com');
  });

  it('2. parseEnvContent parses dotenv entries safely without overriding caller env', () => {
    const sampleEnv = [
      '# Comment line',
      '',
      'SMTP_HOST=smtp.gmail.com',
      'SMTP_PORT="587"',
      "SMTP_SECURE='false'",
      'export SMTP_FROM_NAME="Celestials Healing"',
      'INVALID-KEY=ignored',
      '=no_key',
    ].join('\n');

    const parsed = parseEnvContent(sampleEnv, {
      SMTP_PORT: '465',
      EXISTING_VAR: 'keep-me',
    } as unknown as NodeJS.ProcessEnv);

    assert.equal(parsed.SMTP_HOST, 'smtp.gmail.com');
    assert.equal(parsed.SMTP_PORT, '465');
    assert.equal(parsed.SMTP_SECURE, 'false');
    assert.equal(parsed.SMTP_FROM_NAME, 'Celestials Healing');
    assert.equal(parsed.EXISTING_VAR, 'keep-me');
    assert.equal(parsed['INVALID-KEY'], undefined);
  });

  it('3. runManualSmtpTest sends one plain-text email via Gmail 587 STARTTLS and closes transporter', async () => {
    const capture: { options: SMTPTransport.Options | null } = { options: null };
    const sentMessages: Array<Record<string, unknown>> = [];
    let closeCalls = 0;

    const fakeTransporter: SmtpTransporterLike = {
      verify: async () => true,
      sendMail: async (mailOptions) => {
        sentMessages.push(mailOptions as unknown as Record<string, unknown>);
        return {
          messageId: '<mock-phase2-msg@gmail.com>',
          accepted: [mailOptions.to],
          rejected: [],
          response: '250 2.0.0 OK',
        };
      },
      close: () => {
        closeCalls += 1;
      },
    };

    const outcome = await runManualSmtpTest([` ${MOCK_RECIPIENT} `], {
      env: makeValidGmailEnv(),
      createTransport: (options) => {
        capture.options = options;
        return fakeTransporter;
      },
    });

    assert.equal(outcome.ok, true);
    assert.equal(
      outcome.message,
      `SMTP test email sent successfully (messageId: <mock-phase2-msg@gmail.com>, from: ${MOCK_USER}).`
    );

    // Gmail port 587 mandatory STARTTLS + certificate verification assertions
    const capturedOptions = capture.options;
    assert.ok(capturedOptions !== null);
    assert.equal(capturedOptions.host, 'smtp.gmail.com');
    assert.equal(capturedOptions.port, 587);
    assert.equal(capturedOptions.secure, false);
    assert.equal(capturedOptions.requireTLS, true);
    assert.equal(capturedOptions.ignoreTLS, false);
    assert.equal(capturedOptions.tls?.rejectUnauthorized, true);
    assert.equal(capturedOptions.tls?.minVersion, 'TLSv1.2');

    // Exactly one plain-text message sent and transporter closed once
    assert.equal(sentMessages.length, 1);
    assert.equal(closeCalls, 1);
    assert.equal(sentMessages[0].to, 'mock.recipient@gmail.com');
    assert.equal(sentMessages[0].subject, SMTP_TEST_SUBJECT);
    assert.equal(SMTP_TEST_SUBJECT, 'Celestials Healing — SMTP Test');
    assert.equal(typeof sentMessages[0].text, 'string');
    assert.equal(sentMessages[0].html, undefined);
    assert.deepEqual(sentMessages[0].from, {
      name: 'Celestials Healing',
      address: MOCK_USER,
    });
  });

  it('4. runManualSmtpTest aborts cleanly on missing SMTP config without creating transporter', async () => {
    let createTransportCalls = 0;

    const outcome = await runManualSmtpTest([MOCK_RECIPIENT], {
      env: makeValidGmailEnv({ SMTP_PASS: undefined }),
      createTransport: () => {
        createTransportCalls += 1;
        throw new Error('Should not create transporter');
      },
    });

    assert.equal(outcome.ok, false);
    assert.equal(createTransportCalls, 0);
    assert.ok(outcome.message.startsWith('SMTP test aborted:'));
    assert.ok(outcome.message.includes('SMTP_PASS'));
    assert.equal(outcome.message.includes(MOCK_USER), false);
    assert.equal(outcome.message.includes(MOCK_PASS), false);
  });

  it('5. runManualSmtpTest redacts SMTP credentials from error logs and returned outcome', async () => {
    const loggedErrors: string[] = [];
    const originalConsoleError = console.error;
    let closeCalls = 0;

    console.error = (...args: unknown[]) => {
      loggedErrors.push(args.map((arg) => String(arg)).join(' '));
    };

    try {
      const outcome = await runManualSmtpTest([MOCK_RECIPIENT], {
        env: makeValidGmailEnv(),
        createTransport: () => ({
          verify: async () => true,
          sendMail: async () => {
            const err = new Error(
              `AUTH failed for ${MOCK_USER} using password ${MOCK_PASS}`
            ) as Error & { code?: string; responseCode?: number };
            err.code = 'EAUTH';
            err.responseCode = 535;
            throw err;
          },
          close: () => {
            closeCalls += 1;
          },
        }),
      });

      assert.equal(outcome.ok, false);
      assert.equal(closeCalls, 1);
      assert.equal(
        outcome.message,
        'SMTP delivery failed [code: EAUTH]. Check SMTP credentials, App Password, and network access.'
      );
      assert.equal(outcome.message.includes(MOCK_PASS), false);
      assert.equal(outcome.message.includes(MOCK_USER), false);

      const combinedLogs = loggedErrors.join('\n');
      assert.equal(combinedLogs.includes(MOCK_PASS), false);
      assert.equal(combinedLogs.includes(MOCK_USER), false);
    } finally {
      console.error = originalConsoleError;
    }
  });

  it('6. Static safety checks: no hardcoded emails, no public SMTP API route, and safe CLI argument guard', () => {
    const scriptSource = fs.readFileSync(path.join(ROOT, 'scripts', 'send-smtp-test.mjs'), 'utf8');
    const cliSource = fs.readFileSync(path.join(ROOT, 'lib', 'smtp-test-cli.ts'), 'utf8');

    assert.equal(/@gmail\.com/i.test(scriptSource), false);
    assert.equal(/@gmail\.com/i.test(cliSource), false);
    assert.ok(
      scriptSource.indexOf('smtpCli.parseSingleTestRecipient(cliArgs)') <
        scriptSource.indexOf("path.join(projectRoot, '.env.local')")
    );

    // Ensure no public email/smtp API endpoint exists
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'email', 'route.ts')), false);
    assert.equal(fs.existsSync(path.join(ROOT, 'app', 'api', 'smtp', 'route.ts')), false);

    // If .env.example exists, ensure it never defines NEXT_PUBLIC_SMTP_ variables
    const envExamplePath = path.join(ROOT, '.env.example');
    if (fs.existsSync(envExamplePath)) {
      const envExample = fs.readFileSync(envExamplePath, 'utf8');
      assert.equal(/NEXT_PUBLIC_SMTP_/i.test(envExample), false);
    }

    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_OPTIONS;

    // Safe zero-network CLI invocation tests (no valid recipient passed -> exits before reading .env.local or SMTP)
    const noArgRun = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'send-smtp-test.mjs')], {
      encoding: 'utf8',
      env: cleanEnv,
    });
    assert.equal(noArgRun.status, 1);
    assert.ok(noArgRun.stderr.includes('Exactly one recipient email address argument is required.'));

    const multiArgRun = spawnSync(
      process.execPath,
      [path.join(ROOT, 'scripts', 'send-smtp-test.mjs'), 'a@example.com', 'b@example.com'],
      { encoding: 'utf8', env: cleanEnv }
    );
    assert.equal(multiArgRun.status, 1);
    assert.ok(multiArgRun.stderr.includes('Exactly one recipient email address argument is required.'));
  });
});
