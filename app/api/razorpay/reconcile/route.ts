import { NextRequest } from 'next/server';
import { handleAdminReconcilePayments } from '@/lib/razorpay-reconcile';

export async function POST(req: NextRequest) {
  return handleAdminReconcilePayments(req);
}
