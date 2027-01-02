import { NextRequest } from 'next/server';
import { handleCronReconcilePayments } from '@/lib/cron-reconcile';

export async function GET(req: NextRequest) {
  return handleCronReconcilePayments(req);
}

export async function POST(req: NextRequest) {
  return handleCronReconcilePayments(req);
}
