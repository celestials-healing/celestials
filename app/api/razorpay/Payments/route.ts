import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import Payment from "@/models/Payment";
import { requireAdmin } from "@/lib/auth";
import { parsePaginationParams } from "@/lib/pagination";
import { sanitizeErrorForLog } from "@/lib/validation";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAdmin(request);
    if (!auth.authorized) {
      return auth.response;
    }

    const { searchParams } = new URL(request.url);
    const paginationResult = parsePaginationParams(searchParams);
    if (!paginationResult.ok) {
      return paginationResult.response;
    }

    const { page, limit, skip } = paginationResult.value;

    await connectToDatabase();

    const [payments, totalCount] = await Promise.all([
      Payment.find({})
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .select("-__v")
        .lean(),
      Payment.countDocuments({}),
    ]);

    return NextResponse.json({
      success: true,
      payments,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
  } catch (error) {
    console.error("Fetch Payments Error:", sanitizeErrorForLog(error));
    return NextResponse.json(
      { success: false, message: "Server error" },
      { status: 500 }
    );
  }
}
