import { NextRequest, NextResponse } from 'next/server';
import { connectToDatabase } from '@/lib/mongodb';
import Contact from '@/models/Contact';
import { validateContactData } from '@/lib/Contact';
import { requireAdmin, withAuthNoStoreHeaders } from '@/lib/auth';
import { enforceCsrfProtection } from '@/lib/csrf';
import { parseJsonObjectBody, sanitizeErrorForLog } from '@/lib/validation';
import {
  enforceRateLimits,
  getTrustedClientIp,
  RATE_LIMIT_POLICIES,
} from '@/lib/rate-limit';

const VALID_STATUSES = ['new', 'read', 'replied'] as const;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

interface ContactQuery {
  status?: (typeof VALID_STATUSES)[number];
  approved?: boolean;
}

function parsePositiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

export async function POST(request: NextRequest) {
  try {
    const csrfError = enforceCsrfProtection(request, {
      allowBearerWithoutCookies: false,
    });
    if (csrfError) {
      return csrfError;
    }

    const clientIp = getTrustedClientIp(request);
    const rateLimitResponse = await enforceRateLimits(
      [{ ...RATE_LIMIT_POLICIES.CONTACT_SUBMIT_IP, key: clientIp }],
      { exceededMessage: 'Too many contact submissions. Please try again later.' }
    );
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const parsedBody = await parseJsonObjectBody(request);
    if (!parsedBody.ok) {
      return parsedBody.response;
    }

    const body = parsedBody.data;

    const validationErrors = validateContactData(body);
    if (validationErrors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'Validation failed',
          errors: validationErrors,
        },
        { status: 400 }
      );
    }

    const { name, email, message } = body as {
      name: string;
      email: string;
      message: string;
    };

    await connectToDatabase();

    await Contact.create({
      name: name.trim(),
      email: email.toLowerCase().trim(),
      message: message.trim(),
      status: 'new',
      approved: false,
    });

    return NextResponse.json(
      {
        success: true,
        message: 'Message sent successfully! We will get back to you soon.',
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    console.error('Contact form submission error:', sanitizeErrorForLog(error, { omitMessage: true }));

    return NextResponse.json(
      {
        success: false,
        message: 'Failed to send message. Please try again later.',
        errors: [{ field: 'general', message: 'Internal server error' }],
      },
      { status: 500 }
    );
  }
}

// GET endpoint for admin to retrieve messages
export async function GET(request: NextRequest) {
  return withAuthNoStoreHeaders(await handleContactGet(request));
}

async function handleContactGet(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    await connectToDatabase();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const approved = searchParams.get('approved');
    const limitParam = searchParams.get('limit');
    const pageParam = searchParams.get('page');

    const query: ContactQuery = {};

    if (status !== null) {
      if (!VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number])) {
        return NextResponse.json(
          { success: false, message: 'Invalid status filter' },
          { status: 400 }
        );
      }
      query.status = status as (typeof VALID_STATUSES)[number];
    }

    if (approved !== null) {
      if (approved !== 'true' && approved !== 'false') {
        return NextResponse.json(
          { success: false, message: 'Invalid approved filter' },
          { status: 400 }
        );
      }
      query.approved = approved === 'true';
    }

    let page = 1;
    if (pageParam !== null) {
      const parsedPage = parsePositiveInt(pageParam);
      if (parsedPage === null) {
        return NextResponse.json(
          { success: false, message: 'Invalid page parameter' },
          { status: 400 }
        );
      }
      page = parsedPage;
    }

    let limit = DEFAULT_LIMIT;
    if (limitParam !== null) {
      const parsedLimit = parsePositiveInt(limitParam);
      if (parsedLimit === null) {
        return NextResponse.json(
          { success: false, message: 'Invalid limit parameter' },
          { status: 400 }
        );
      }
      limit = Math.min(parsedLimit, MAX_LIMIT);
    }

    const skip = (page - 1) * limit;
    const messages = await Contact.find(query)
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip(skip)
      .select('-__v')
      .lean();

    const totalCount = await Contact.countDocuments(query);

    return NextResponse.json(
      {
        success: true,
        data: messages,
        pagination: {
          page,
          limit,
          totalCount,
          totalPages: Math.ceil(totalCount / limit),
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error('Fetch contacts error:', sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: 'Failed to fetch messages' },
      { status: 500 }
    );
  }
}
