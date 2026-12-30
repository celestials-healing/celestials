import { NextRequest } from 'next/server';
import {
  handleGetAdminPaymentUnreadCount,
  handleMarkAdminPaymentsSeen,
} from '@/lib/admin-payments';

export async function GET(request: NextRequest) {
  return handleGetAdminPaymentUnreadCount(request);
}

export async function POST(request: NextRequest) {
  return handleMarkAdminPaymentsSeen(request);
}
