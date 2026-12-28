import { NextRequest } from "next/server";
import { handleGetAdminPayments } from "@/lib/admin-payments";

export async function GET(request: NextRequest) {
  return handleGetAdminPayments(request);
}
