import { NextRequest, NextResponse } from 'next/server';
import {
  handleDeleteAdminService,
  handleGetAdminServiceById,
  handleUpdateAdminService,
} from '@/lib/services';

type RouteContext = {
  params: Promise<{ id: string }>;
};

async function resolveId(
  request: NextRequest,
  context?: RouteContext
): Promise<string | undefined> {
  const paramId = context?.params ? (await context.params)?.id : undefined;
  return paramId ?? request.nextUrl.pathname.split('/').pop();
}

export async function GET(request: NextRequest): Promise<NextResponse>;
export async function GET(request: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function GET(request: NextRequest, context?: RouteContext): Promise<NextResponse> {
  return handleGetAdminServiceById(request, await resolveId(request, context));
}

export async function PATCH(request: NextRequest): Promise<NextResponse>;
export async function PATCH(request: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function PATCH(request: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveId(request, context);
  return handleUpdateAdminService(request, id);
}

export async function DELETE(request: NextRequest): Promise<NextResponse>;
export async function DELETE(request: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function DELETE(request: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveId(request, context);
  return handleDeleteAdminService(request, id);
}
