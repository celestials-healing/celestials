import { NextRequest } from 'next/server';
import { handleVerifyEmailPost } from '@/lib/email-verification-service';

export async function POST(request: NextRequest) {
  return handleVerifyEmailPost(request);
}
