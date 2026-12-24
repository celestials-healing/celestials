import { NextRequest } from 'next/server';
import { handleGetAdminAnalytics } from '@/lib/admin-analytics';

export async function GET(request: NextRequest) {
  return handleGetAdminAnalytics(request);
}
