import { NextRequest } from "next/server";
import { handleAddCourse } from "@/lib/catalogue-handlers";

export async function POST(req: NextRequest) {
  return handleAddCourse(req);
}
