import { NextRequest } from 'next/server';
import { handleVerifyRazorpayPayment } from '@/lib/razorpay-verify';

export async function POST(req: NextRequest) {
  return handleVerifyRazorpayPayment(req);
}
