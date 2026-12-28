import { NextRequest } from 'next/server';
import { handleResetPasswordPost } from '@/lib/password-reset-service';

export async function POST(request: NextRequest) {
  return handleResetPasswordPost(request);
}
