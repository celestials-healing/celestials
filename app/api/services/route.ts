import { NextRequest } from 'next/server';
import {
  handleCreateAdminService,
  handleGetAdminServices,
} from '@/lib/services';

export async function GET(request: NextRequest) {
  return handleGetAdminServices(request);
}

export async function POST(request: NextRequest) {
  return handleCreateAdminService(request);
}
