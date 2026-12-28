import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import { connectToDatabase } from '@/lib/mongodb';
import Course from '@/models/Course';
import { requireAdmin, withAuthNoStoreHeaders } from '@/lib/auth';
import { sanitizeErrorForLog } from '@/lib/validation';
import {
  handleDeleteCourse,
  handleUpdateCourse,
} from '@/lib/catalogue-handlers';
import type { NextRequest } from 'next/server';

type RouteContext = { params: Promise<{ id: string }> };

async function resolveItemId(req: NextRequest, context?: RouteContext): Promise<string | undefined> {
  const paramId = context ? (await context.params)?.id : undefined;
  return paramId ?? req.nextUrl.pathname.split('/').pop();
}

export async function GET(req: NextRequest): Promise<NextResponse>;
export async function GET(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function GET(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  try {
    const includeArchived =
      req.nextUrl.searchParams.get('includeArchived') === 'true';

    if (includeArchived) {
      const auth = await requireAdmin(req);
      if (!auth.authorized) {
        return auth.response;
      }
    }

    const id = await resolveItemId(req, context);

    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: 'Invalid course ID' }, { status: 400 });
    }

    await connectToDatabase();

    const course = await Course.findById(id)
      .select('-__v')
      .lean<{ isArchived?: boolean } | null>();

    if (!course || (!includeArchived && course.isArchived === true)) {
      return NextResponse.json({ error: 'Course not found' }, { status: 404 });
    }

    const response = NextResponse.json({ course });
    return includeArchived ? withAuthNoStoreHeaders(response) : response;
  } catch (error) {
    console.error('Error fetching course:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest): Promise<NextResponse>;
export async function PATCH(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function PATCH(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveItemId(req, context);
  return handleUpdateCourse(req, id);
}

export async function DELETE(req: NextRequest): Promise<NextResponse>;
export async function DELETE(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function DELETE(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveItemId(req, context);
  return handleDeleteCourse(req, id);
}
