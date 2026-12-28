import { NextRequest, NextResponse } from "next/server";
import Product from "@/models/Product";
import { connectToDatabase } from "@/lib/mongodb";
import { parsePaginationParams } from "@/lib/pagination";
import { requireAdmin, withAuthNoStoreHeaders } from "@/lib/auth";
import { sanitizeErrorForLog } from "@/lib/validation";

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

    const [products, totalCount] = await Promise.all([
      Product.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .select("-__v")
        .lean(),
      Product.countDocuments(filter),
    ]);

    const response = NextResponse.json({
      success: true,
      products,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit),
      },
    });
    return includeArchived ? withAuthNoStoreHeaders(response) : response;
  } catch (error) {
    console.error("Error fetching products:", sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: "Failed to fetch products" },
      { status: 500 }
    );
  }
}
