export interface CheckoutVerifyPayload {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
  amount: number;
  user: {
    name: string;
    email: string;
  };
}

export type CheckoutVerifyStatus =
  | 'verified'
  | 'pending_verification'
  | 'auth_failed'
  | 'failed';

export interface CheckoutVerifyResult {
  status: CheckoutVerifyStatus;
  message: string;
}

export interface CheckoutVerifyOptions {
  fetchFn?: typeof fetch;
  maxAttempts?: number;
  retryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAYS_MS = [500, 1500];

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function parseJsonSafe(
  res: Response
): Promise<{ success?: boolean; message?: string } | null> {
  try {
    const parsed = await res.json();
    if (parsed && typeof parsed === 'object') {
      return parsed as { success?: boolean; message?: string };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Submits payment verification for an already-created Razorpay order/payment.
 * Retries transient network/server errors up to maxAttempts, attempts a single
 * /api/auth/refresh on 401, and never creates a new Razorpay order.
 */
export async function verifyPaymentWithRecovery(
  payload: CheckoutVerifyPayload,
  options: CheckoutVerifyOptions = {}
): Promise<CheckoutVerifyResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxAttempts = options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const retryDelaysMs = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;

  let transientAttempts = 0;
  let refreshedOnce = false;
  const maxIterations = maxAttempts + 2;

  for (let iteration = 0; iteration < maxIterations; iteration += 1) {
    let verifyRes: Response;
    try {
      verifyRes = await fetchFn('/api/razorpay/verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      transientAttempts += 1;
      if (transientAttempts < maxAttempts) {
        const delay =
          retryDelaysMs[Math.min(transientAttempts - 1, retryDelaysMs.length - 1)] ?? 0;
        if (delay > 0) await sleep(delay);
        continue;
      }

      return {
        status: 'pending_verification',
        message:
          'Payment was submitted, but verification is pending due to a connection issue. Please do not pay again—your payment will be confirmed shortly.',
      };
    }

    if (verifyRes.status === 401) {
      if (!refreshedOnce) {
        refreshedOnce = true;
        try {
          const refreshRes = await fetchFn('/api/auth/refresh', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
          });
          const refreshData = await parseJsonSafe(refreshRes);
          if (refreshRes.ok && refreshData?.success !== false) {
            continue;
          }
        } catch {
          return {
            status: 'pending_verification',
            message:
              'Verification is pending because your session could not be refreshed over the network. Please log in again and do not pay twice.',
          };
        }
      }

      return {
        status: 'auth_failed',
        message:
          'Your session expired while verifying payment. Please log in again; if payment was debited, it will be reconciled automatically.',
      };
    }

    if (isTransientHttpStatus(verifyRes.status)) {
      transientAttempts += 1;
      if (transientAttempts < maxAttempts) {
        const delay =
          retryDelaysMs[Math.min(transientAttempts - 1, retryDelaysMs.length - 1)] ?? 0;
        if (delay > 0) await sleep(delay);
        continue;
      }

      return {
        status: 'pending_verification',
        message:
          'Payment was submitted, and verification is currently pending server confirmation. Please do not pay again; check back shortly.',
      };
    }

    const verifyData = await parseJsonSafe(verifyRes);
    if (verifyRes.ok && verifyData?.success === true) {
      return {
        status: 'verified',
        message: 'Payment verified & saved successfully!',
      };
    }

    return {
      status: 'failed',
      message: verifyData?.message || 'Payment verification failed!',
    };
  }

  return {
    status: 'pending_verification',
    message:
      'Payment verification is pending server confirmation. Please do not pay again.',
  };
}
