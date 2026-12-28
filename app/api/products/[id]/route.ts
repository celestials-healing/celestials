import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/mongodb";
import Product from "@/models/Product";
import { requireAdmin, withAuthNoStoreHeaders } from "@/lib/auth";
import { sanitizeErrorForLog } from "@/lib/validation";
import {
  handleDeleteProduct,
  handleUpdateProduct,
} from "@/lib/catalogue-handlers";

type RouteContext = { params: Promise<{ id: string }> };

async function resolveItemId(req: NextRequest, context?: RouteContext): Promise<string | undefined> {
  const paramId = context ? (await context.params)?.id : undefined;
  return paramId ?? req.nextUrl.pathname.split("/").pop();
}

// GET: Get a product by ID (hides archived items unless admin passes ?includeArchived=true)
export async function GET(req: NextRequest): Promise<NextResponse>;
export async function GET(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function GET(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  try {
    const includeArchived =
      req.nextUrl.searchParams.get("includeArchived") === "true";

    if (includeArchived) {
      const auth = await requireAdmin(req);
      if (!auth.authorized) {
        return auth.response;
      }
    }

    const id = await resolveItemId(req, context);
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json(
        { success: false, message: "Invalid product ID" },
        { status: 400 }
      );
    }

    await connectToDatabase();

    const product = await Product.findById(id)
      .select("-__v")
      .lean<{ isArchived?: boolean } | null>();

    if (!product || (!includeArchived && product.isArchived === true)) {
      return NextResponse.json(
        { success: false, message: "Product not found" },
        { status: 404 }
      );
    }

    const response = NextResponse.json({ success: true, product });
    return includeArchived ? withAuthNoStoreHeaders(response) : response;
  } catch (error) {
    console.error("Error fetching product:", sanitizeErrorForLog(error, { omitMessage: true }));
    return NextResponse.json(
      { success: false, message: "Server error" },
      { status: 500 }
    );
  }
}

// PATCH: Update, archive, or restore a product by ID
export async function PATCH(req: NextRequest): Promise<NextResponse>;
export async function PATCH(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function PATCH(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveItemId(req, context);
  return handleUpdateProduct(req, id);
}

// DELETE: Guarded permanent deletion of an unreferenced product by ID
export async function DELETE(req: NextRequest): Promise<NextResponse>;
export async function DELETE(req: NextRequest, context: RouteContext): Promise<NextResponse>;
export async function DELETE(req: NextRequest, context?: RouteContext): Promise<NextResponse> {
  const id = await resolveItemId(req, context);
  return handleDeleteProduct(req, id);
}
