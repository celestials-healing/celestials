import { NextRequest } from 'next/server';
import { handleGetAdminUserDetail } from '@/lib/admin-users';

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(request: NextRequest, context: RouteContext) {
  return handleGetAdminUserDetail(request, context);
}
