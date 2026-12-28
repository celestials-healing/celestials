import { NextRequest } from 'next/server';
import { handleForgotPasswordPost } from '@/lib/password-reset-service';

export async function POST(request: NextRequest) {
  return handleForgotPasswordPost(request);
}
