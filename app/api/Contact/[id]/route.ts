import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import Contact from '@/models/Contact';
import mongoose from 'mongoose';
import { requireAdmin, withAuthNoStoreHeaders } from '@/lib/auth';
import { enforceCsrfProtection } from '@/lib/csrf';
import { parseJsonObjectBody, sanitizeErrorForLog } from '@/lib/validation';

const VALID_STATUSES = ['new', 'read', 'replied'] as const;

interface UpdateData {
  approved?: boolean;
  status?: (typeof VALID_STATUSES)[number];
}

// PATCH - Update contact message (approve/unapprove or status)
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withAuthNoStoreHeaders(await handleContactPatch(request, context));
}

async function handleContactPatch(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const csrfError = enforceCsrfProtection(request);
    if (csrfError) {
      return csrfError;
    }

    const auth = await requireAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;

    // Validate MongoDB ObjectId before DB operations
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid message ID' },
        { status: 400 }
      );
    }

    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const body = parsedBody.data;
    const updateData: UpdateData = {};

    if ('approved' in body) {
      if (typeof body.approved !== 'boolean') {
        return NextResponse.json(
          { success: false, message: 'Invalid approved value' },
          { status: 400 }
        );
      }
      updateData.approved = body.approved;
    }

    if ('status' in body) {
      if (
        typeof body.status !== 'string' ||
        !VALID_STATUSES.includes(body.status as (typeof VALID_STATUSES)[number])
      ) {
        return NextResponse.json(
          { success: false, message: 'Invalid status value' },
          { status: 400 }
        );
      }
      updateData.status = body.status as (typeof VALID_STATUSES)[number];
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json(
        { success: false, message: 'No valid update fields provided' },
        { status: 400 }
      );
    }

    await connectToDatabase();

    const updatedMessage = await Contact.findByIdAndUpdate(
      id,
      { $set: updateData },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    )
      .select('-__v')
      .lean();

    if (!updatedMessage) {
      return NextResponse.json(
        { success: false, message: 'Message not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: 'Message updated successfully',
        data: updatedMessage,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error('Update contact error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: 'Failed to update message' },
      { status: 500 }
    );
  }
}

// DELETE - Delete contact message
export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return withAuthNoStoreHeaders(await handleContactDelete(request, context));
}

async function handleContactDelete(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const csrfError = enforceCsrfProtection(request);
    if (csrfError) {
      return csrfError;
    }

    const auth = await requireAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid message ID' },
        { status: 400 }
      );
    }

    await connectToDatabase();

    const deletedMessage = await Contact.findByIdAndDelete(id).select('_id').lean();

    if (!deletedMessage) {
      return NextResponse.json(
        { success: false, message: 'Message not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, message: 'Message deleted successfully' },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error('Delete contact error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: 'Failed to delete message' },
      { status: 500 }
    );
  }
}

// GET - Get single contact message
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { id } = await context.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: 'Invalid message ID' },
        { status: 400 }
      );
    }

    await connectToDatabase();

    const message = await Contact.findById(id).select('-__v').lean();

    if (!message) {
      return NextResponse.json(
        { success: false, message: 'Message not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { success: true, data: message },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error('Fetch contact error:', sanitizeErrorForLog(error));
    return NextResponse.json(
      { success: false, message: 'Failed to fetch message' },
      { status: 500 }
    );
  }
}
