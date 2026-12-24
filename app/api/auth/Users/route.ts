import { NextRequest } from 'next/server';
import { handleGetAdminUsers } from '@/lib/admin-users';

export async function GET(request: NextRequest) {
  return handleGetAdminUsers(request);
}
