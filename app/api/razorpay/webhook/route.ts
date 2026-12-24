import { NextRequest } from 'next/server';
import { handleRazorpayWebhook } from '@/lib/razorpay-webhook';

export async function POST(req: NextRequest) {
  return handleRazorpayWebhook(req);
}
