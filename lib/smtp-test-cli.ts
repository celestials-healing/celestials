import {
  EmailDeliveryError,
  EmailValidationError,
  SmtpConfigurationError,
  sendEmail,
  type EmailSendResult,
  type EmailServiceDependencies,
} from './email';

export const SMTP_TEST_SUBJECT = 'Celestials Healing — SMTP Test';

const SINGLE_EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export interface ManualSmtpTestOutcome {
  ok: boolean;
  message: string;
  result?: EmailSendResult;
}

/**
 * Validates CLI arguments to guarantee an explicit, single valid email
 * recipient per manual test execution without hardcoding any address.
 */
export function parseSingleTestRecipient(args: readonly string[]): string {
  if (!Array.isArray(args) || args.length !== 1) {
    throw new EmailValidationError(
      'Exactly one recipient email address argument is required.'
    );
  }

  const raw = typeof args[0] === 'string' ? args[0].trim() : '';
  if (
    !raw ||
    raw.length > 254 ||
    /[\x00-\x1f\x7f,;<>()\s]/.test(raw) ||
    !SINGLE_EMAIL_REGEX.test(raw)
  ) {
    throw new EmailValidationError('Invalid single recipient email address.');
  }

  return raw.toLowerCase();
}

/**
 * Parses KEY=VALUE pairs from dotenv content into an isolated dictionary
 * without mutating external files or printing secret values.
 */
export function parseEnvContent(
  content: string,
  baseEnv: Partial<NodeJS.ProcessEnv> = {}
): NodeJS.ProcessEnv {
  const merged: Record<string, string | undefined> = { ...baseEnv };
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice(7).trim()
      : trimmed;

    const eqIndex = withoutExport.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = withoutExport.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      continue;
    }

    let value = withoutExport.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }

    // Only fill keys not already explicitly overridden cleanly
    if (merged[key] === undefined || merged[key] === '') {
      merged[key] = value;
    }
  }

  return merged as NodeJS.ProcessEnv;
}

/**
 * Executes a single controlled plain-text SMTP test send through lib/email.ts.
 * Never logs or returns credentials, raw provider errors, or SMTP auth details.
 */
export async function runManualSmtpTest(
  args: readonly string[],
  deps: EmailServiceDependencies = {}
): Promise<ManualSmtpTestOutcome> {
  let recipient: string;
  try {
    recipient = parseSingleTestRecipient(args);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof EmailValidationError
          ? `${error.message} Usage: node scripts/send-smtp-test.mjs <recipient-email>`
          : 'Invalid recipient argument.',
    };
  }

  const timestampIso = new Date().toISOString();
  const textBody = [
    'This is a controlled manual SMTP configuration test from Celestials Healing.',
    '',
    `Sent at (UTC): ${timestampIso}`,
    'Transport: Gmail / configured SMTP with TLS verification enabled.',
  ].join('\n');

  try {
    const result = await sendEmail(
      {
        to: recipient,
        subject: SMTP_TEST_SUBJECT,
        text: textBody,
      },
      deps
    );

    return {
      ok: true,
      result,
      message: `SMTP test email sent successfully (messageId: ${result.messageId || 'unavailable'}, from: ${result.fromAddress}).`,
    };
  } catch (error) {
    if (error instanceof SmtpConfigurationError || error instanceof EmailValidationError) {
      return {
        ok: false,
        message: `SMTP test aborted: ${error.message}`,
      };
    }

    if (error instanceof EmailDeliveryError) {
      const codeSuffix = error.safeDetails.code
        ? ` [code: ${error.safeDetails.code}]`
        : '';
      return {
        ok: false,
        message: `SMTP delivery failed${codeSuffix}. Check SMTP credentials, App Password, and network access.`,
      };
    }

    return {
      ok: false,
      message: 'SMTP test failed due to an unexpected error.',
    };
  }
}
