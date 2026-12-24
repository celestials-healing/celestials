import { NextRequest } from "next/server";
import { handleAddProduct } from "@/lib/catalogue-handlers";

export async function POST(req: NextRequest) {
  return handleAddProduct(req);
}
