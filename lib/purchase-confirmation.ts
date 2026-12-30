import {
  EmailValidationError,
  sendEmail,
  type EmailSendPayload,
  type EmailSendResult,
  type EmailServiceDependencies,
} from './email';
import {
  escapeHtml,
  resolveVerificationBaseUrl,
  VerificationConfigError,
} from './email-verification';
import { SERVICE_CATALOG_BY_ID } from './service-catalog';
import { sanitizeErrorForLog } from './validation';
import type { PaymentItemType } from '@/models/Payment';

export const PURCHASE_CONFIRMATION_SUBJECT =
  'Thank You for Your Purchase – Celestials Healing';

export const CELESTIALS_SUPPORT_EMAIL = 'hello@celestialshealing.com';
export const CELESTIALS_SUPPORT_PHONE = '+91 7303089983';

const SIMPLE_EMAIL_RE =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export interface PurchaseConfirmationEmailInput {
  recipientEmail: string;
  recipientName?: string | null;
  orderId: string;
  paymentId?: string;
  itemName?: string | null;
  itemType?: PaymentItemType;
  amountRupees: number;
  purchasedAt?: Date;
  baseUrl?: string;
  env?: NodeJS.ProcessEnv;
}

export interface BuiltPurchaseConfirmationEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  websiteUrl: string;
  contactUrl: string;
}

export interface PurchaseConfirmationDependencies extends EmailServiceDependencies {
  sendEmailFn?: (
    payload: EmailSendPayload,
    deps?: EmailServiceDependencies
  ) => Promise<EmailSendResult>;
}

function assertServerRuntime(): void {
  if (typeof window !== 'undefined') {
    throw new VerificationConfigError(
      'Purchase confirmation email utilities are strictly server-only'
    );
  }
}

function normalizeRecipientEmail(rawEmail: string): string {
  if (typeof rawEmail !== 'string') {
    throw new EmailValidationError('Recipient email must be a string');
  }
  const trimmed = rawEmail.trim().toLowerCase();
  if (
    trimmed.length < 3 ||
    trimmed.length > 254 ||
    /[\x00-\x1f\x7f]/.test(trimmed) ||
    !SIMPLE_EMAIL_RE.test(trimmed)
  ) {
    throw new EmailValidationError('Invalid recipient email address');
  }
  return trimmed;
}

function normalizeSingleLineText(
  raw: string | null | undefined,
  fallback: string,
  maxLen = 120
): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, ' ').trim();
  return cleaned ? cleaned.slice(0, maxLen) : fallback;
}

export function getDefaultItemLabel(itemType?: PaymentItemType): string {
  switch (itemType) {
    case 'product':
      return 'Celestials Product';
    case 'course':
      return 'Celestials Course';
    case 'reiki-service':
      return 'Reiki Healing Service';
    case 'astrology-service':
      return 'Astrology Service';
    case 'yoga-service':
      return 'Yoga & Meditation Service';
    default:
      return 'Celestials Offering';
  }
}

export function resolveStaticPurchaseItemName(
  itemType: PaymentItemType | undefined,
  itemId: string | undefined
): string | undefined {
  if (!itemId || !itemId.trim()) return undefined;
  const trimmedId = itemId.trim();
  if (
    itemType === 'reiki-service' ||
    itemType === 'astrology-service' ||
    itemType === 'yoga-service' ||
    !itemType
  ) {
    return SERVICE_CATALOG_BY_ID.get(trimmedId)?.name;
  }
  return undefined;
}

function formatInrAmount(amountRupees: number): string {
  if (!Number.isFinite(amountRupees) || amountRupees < 0) {
    throw new EmailValidationError('Invalid purchase amount for confirmation email');
  }
  const hasDecimals = Math.abs(amountRupees % 1) > 0.001;
  return `₹${amountRupees.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Builds branded plain-text and HTML purchase thank-you emails containing:
 * - Thank-you message
 * - Order No (and Payment ID, Item Name, Amount Paid)
 * - Celestials Healing contact details
 * - "Purchase More" CTA button linking back to the website
 */
export function buildPurchaseConfirmationEmail(
  input: PurchaseConfirmationEmailInput
): BuiltPurchaseConfirmationEmail {
  assertServerRuntime();

  const to = normalizeRecipientEmail(input.recipientEmail);
  const orderId = normalizeSingleLineText(input.orderId, '', 128);
  if (!orderId) {
    throw new EmailValidationError('Order ID is required for purchase confirmation email');
  }

  const paymentId = normalizeSingleLineText(input.paymentId, '', 128);
  const displayName = normalizeSingleLineText(input.recipientName, '', 80);
  const itemName = normalizeSingleLineText(
    input.itemName,
    getDefaultItemLabel(input.itemType),
    140
  );
  const formattedAmount = formatInrAmount(input.amountRupees);

  const origin = resolveVerificationBaseUrl({
    baseUrl: input.baseUrl,
    env: input.env,
  });
  const websiteUrl = new URL('/', origin).toString();
  const contactUrl = new URL('/ContactUs', origin).toString();

  const greetingText = displayName ? `Namaste ${displayName},` : 'Namaste,';
  const safeHtmlGreeting = displayName
    ? `Namaste ${escapeHtml(displayName)},`
    : 'Namaste,';
  const safeHtmlOrderId = escapeHtml(orderId);
  const safeHtmlPaymentId = paymentId ? escapeHtml(paymentId) : '';
  const safeHtmlItemName = escapeHtml(itemName);
  const safeHtmlAmount = escapeHtml(formattedAmount);
  const safeHtmlWebsiteUrl = escapeHtml(websiteUrl);
  const safeHtmlContactUrl = escapeHtml(contactUrl);
  const safeHtmlSupportEmail = escapeHtml(CELESTIALS_SUPPORT_EMAIL);
  const safeHtmlSupportPhone = escapeHtml(CELESTIALS_SUPPORT_PHONE);

  const text = [
    greetingText,
    '',
    'Thank you for your purchase with Celestials Healing! Your payment has been verified and confirmed.',
    '',
    'Order Summary',
    `Order No: ${orderId}`,
    ...(paymentId ? [`Payment ID: ${paymentId}`] : []),
    `Item: ${itemName}`,
    `Amount Paid: ${formattedAmount}`,
    '',
    'Would you like to explore more offerings?',
    `Purchase More on our website: ${websiteUrl}`,
    '',
    'Need assistance or have questions about your order? Contact us:',
    `Email: ${CELESTIALS_SUPPORT_EMAIL}`,
    `Phone: ${CELESTIALS_SUPPORT_PHONE}`,
    `Contact Page: ${contactUrl}`,
    '',
    'Warm regards,',
    'Celestials Healing',
  ].join('\n');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">',
    `  <title>${escapeHtml(PURCHASE_CONFIRMATION_SUBJECT)}</title>`,
    '</head>',
    '<body style="margin:0;padding:0;background-color:#fdf5e9;font-family:Georgia, \'Times New Roman\', serif;color:#2c2c2c;">',
    '  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fdf5e9;padding:32px 16px;">',
    '    <tr>',
    '      <td align="center">',
    '        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e6d5b8;border-radius:16px;overflow:hidden;">',
    '          <tr>',
    '            <td style="background-color:#4a1708;padding:24px 28px;text-align:center;">',
    '              <h1 style="margin:0;font-size:24px;font-weight:bold;font-style:italic;color:#f6cf92;letter-spacing:0.4px;">Celestials Healing</h1>',
    '              <p style="margin:6px 0 0;font-size:13px;color:#fdf5e9;">Order Confirmation &amp; Thank You</p>',
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="padding:28px;font-family:Arial, Helvetica, sans-serif;font-size:15px;line-height:1.6;color:#2c2c2c;">',
    `              <p style="margin:0 0 14px;font-size:16px;color:#4a1a11;"><strong>${safeHtmlGreeting}</strong></p>`,
    '              <p style="margin:0 0 20px;">Thank you for your purchase with Celestials Healing! Your payment has been successfully verified and your order is confirmed.</p>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#fdf5e9;border:1px solid #e6d5b8;border-radius:12px;margin:0 0 22px;">',
    '                <tr>',
    '                  <td style="padding:16px 20px;">',
    '                    <p style="margin:0 0 10px;font-size:13px;font-weight:bold;text-transform:uppercase;letter-spacing:0.5px;color:#541b0c;">Order Details</p>',
    '                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="font-size:14px;color:#2c2c2c;">',
    '                      <tr>',
    '                        <td style="padding:4px 0;color:#494949;">Order No:</td>',
    `                        <td style="padding:4px 0;text-align:right;font-weight:bold;color:#4a1a11;">${safeHtmlOrderId}</td>`,
    '                      </tr>',
    ...(safeHtmlPaymentId
      ? [
          '                      <tr>',
          '                        <td style="padding:4px 0;color:#494949;">Payment ID:</td>',
          `                        <td style="padding:4px 0;text-align:right;color:#2c2c2c;">${safeHtmlPaymentId}</td>`,
          '                      </tr>',
        ]
      : []),
    '                      <tr>',
    '                        <td style="padding:4px 0;color:#494949;">Item:</td>',
    `                        <td style="padding:4px 0;text-align:right;font-weight:600;color:#2c2c2c;">${safeHtmlItemName}</td>`,
    '                      </tr>',
    '                      <tr>',
    '                        <td style="padding:4px 0;color:#494949;">Amount Paid:</td>',
    `                        <td style="padding:4px 0;text-align:right;font-weight:bold;color:#541b0c;">${safeHtmlAmount}</td>`,
    '                      </tr>',
    '                    </table>',
    '                  </td>',
    '                </tr>',
    '              </table>',
    '              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:22px 0;">',
    '                <tr>',
    '                  <td align="center">',
    `                    <a href="${safeHtmlWebsiteUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 30px;font-size:15px;font-weight:bold;color:#ffffff;background-color:#4a1a11;text-decoration:none;border-radius:9999px;">Purchase More</a>`,
    '                  </td>',
    '                </tr>',
    '              </table>',
    '              <p style="margin:0 0 18px;font-size:13px;text-align:center;color:#494949;">Explore more Reiki healing, Astrology consultations, and Yoga offerings on <a href="' +
      safeHtmlWebsiteUrl +
      '" target="_blank" rel="noopener noreferrer" style="color:#541b0c;font-weight:bold;text-decoration:underline;">Celestials Healing</a>.</p>',
    '              <hr style="border:none;border-top:1px solid #efe4d2;margin:20px 0;">',
    '              <p style="margin:0 0 8px;font-size:13px;font-weight:bold;color:#4a1a11;">Need Help? Contact Us</p>',
    `              <p style="margin:0 0 4px;font-size:13px;color:#494949;">Email: <a href="mailto:${safeHtmlSupportEmail}" style="color:#541b0c;text-decoration:underline;">${safeHtmlSupportEmail}</a></p>`,
    `              <p style="margin:0 0 4px;font-size:13px;color:#494949;">Phone: <a href="tel:+917303089983" style="color:#541b0c;text-decoration:underline;">${safeHtmlSupportPhone}</a></p>`,
    `              <p style="margin:0;font-size:13px;color:#494949;">Website: <a href="${safeHtmlContactUrl}" target="_blank" rel="noopener noreferrer" style="color:#541b0c;text-decoration:underline;">Contact Us</a></p>`,
    '            </td>',
    '          </tr>',
    '          <tr>',
    '            <td style="background-color:#fdf5e9;padding:16px 28px;text-align:center;font-family:Arial, Helvetica, sans-serif;font-size:12px;color:#494949;">',
    '              Celestials Healing &middot; Holistic Wellness &amp; Spiritual Guidance',
    '            </td>',
    '          </tr>',
    '        </table>',
    '      </td>',
    '    </tr>',
    '  </table>',
    '</body>',
    '</html>',
  ].join('\n');

  return {
    to,
    subject: PURCHASE_CONFIRMATION_SUBJECT,
    text,
    html,
    websiteUrl,
    contactUrl,
  };
}

export async function sendPurchaseConfirmationEmail(
  input: PurchaseConfirmationEmailInput,
  deps: PurchaseConfirmationDependencies = {}
): Promise<EmailSendResult> {
  const built = buildPurchaseConfirmationEmail({
    ...input,
    env: input.env ?? deps.env,
  });

  const payload: EmailSendPayload = {
    to: built.to,
    subject: built.subject,
    text: built.text,
    html: built.html,
  };

  const sender = deps.sendEmailFn ?? sendEmail;
  return sender(payload, deps);
}

/**
 * Best-effort purchase confirmation dispatcher used after verified settlement.
 * Never throws so temporary SMTP or config errors cannot roll back or fail
 * an already-settled payment.
 */
export async function dispatchPurchaseConfirmationEmail(
  input: PurchaseConfirmationEmailInput,
  deps: PurchaseConfirmationDependencies = {}
): Promise<boolean> {
  try {
    await sendPurchaseConfirmationEmail(input, deps);
    return true;
  } catch (error) {
    console.error(
      'Purchase confirmation email delivery failed:',
      sanitizeErrorForLog(error, { omitMessage: true })
    );
    return false;
  }
}
