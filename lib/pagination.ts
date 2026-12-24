import { NextResponse } from 'next/server';

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 100;

export interface PaginationParams {
  page: number;
  limit: number;
  skip: number;
}

export type ParsePaginationResult =
  | { ok: true; value: PaginationParams }
  | { ok: false; response: NextResponse };

export function parsePositiveInt(value: string): number | null {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

/**
 * Parses and bounds `page` and `limit` query parameters consistently across list APIs.
 */
export function parsePaginationParams(
  searchParams: URLSearchParams,
  options?: { defaultLimit?: number; maxLimit?: number }
): ParsePaginationResult {
  const defaultLimit = options?.defaultLimit ?? DEFAULT_PAGE_LIMIT;
  const maxLimit = options?.maxLimit ?? MAX_PAGE_LIMIT;

  const pageParam = searchParams.get('page');
  const limitParam = searchParams.get('limit');

  let page = 1;
  if (pageParam !== null) {
    const parsedPage = parsePositiveInt(pageParam);
    if (parsedPage === null) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, message: 'Invalid page parameter' },
          { status: 400 }
        ),
      };
    }
    page = parsedPage;
  }

  let limit = defaultLimit;
  if (limitParam !== null) {
    const parsedLimit = parsePositiveInt(limitParam);
    if (parsedLimit === null) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, message: 'Invalid limit parameter' },
          { status: 400 }
        ),
      };
    }
    limit = Math.min(parsedLimit, maxLimit);
  }

  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip) || skip < 0) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: 'Invalid pagination range' },
        { status: 400 }
      ),
    };
  }

  return {
    ok: true,
    value: { page, limit, skip },
  };
}
