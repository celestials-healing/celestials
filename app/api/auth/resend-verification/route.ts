import { NextRequest } from 'next/server';
import { handleResendVerificationPost } from '@/lib/email-verification-service';

export async function POST(request: NextRequest) {
  return handleResendVerificationPost(request);
}
