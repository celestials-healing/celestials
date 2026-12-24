import { connectToDatabase } from "@/lib/mongodb";
import { parsePaginationParams } from "@/lib/pagination";
import { requireAdmin } from "@/lib/auth";
import Course from "@/models/Course";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const includeArchived = searchParams.get("includeArchived") === "true";

    if (includeArchived) {
      const auth = await requireAdmin(request);
      if (!auth.authorized) {
        return auth.response;
      }
    }

    const paginationResult = parsePaginationParams(searchParams);
    if (!paginationResult.ok) {
      return paginationResult.response;
    }

    const { page, limit, skip } = paginationResult.value;
    const filter = includeArchived ? {} : { isArchived: { $ne: true } };

    await connectToDatabase();

    const [courses, totalCount] = await Promise.all([
      Course.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .select("-__v")
        .lean(),
      Course.countDocuments(filter),
    ]);

    return NextResponse.json({
      courses,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error) {
    console.error("Error fetching courses:", error);
    return NextResponse.json({ error: "Failed to load courses" }, { status: 500 });
  }
}
