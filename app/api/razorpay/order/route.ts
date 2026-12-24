import { NextRequest } from 'next/server';
import { handleCreateRazorpayOrder } from '@/lib/razorpay-order';

export async function POST(req: NextRequest) {
  return handleCreateRazorpayOrder(req);
}
