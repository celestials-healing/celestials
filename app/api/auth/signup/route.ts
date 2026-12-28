// app/api/auth/signup/route.ts
import { NextRequest } from 'next/server';
import { handleSignupPost } from '@/lib/auth-signup';

export async function POST(request: NextRequest) {
  return handleSignupPost(request);
}
