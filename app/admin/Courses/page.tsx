import CourseCategoriesView from "./CourseCategoriesView";
import { requireAdminFromCookies } from "@/lib/auth";
import { getAdminCourses } from "./data";

export const dynamic = "force-dynamic";

export default async function AdminCoursesPage() {
  const auth = await requireAdminFromCookies();
  if (!auth.authorized) {
    return null;
  }

  const courses = await getAdminCourses();
  return <CourseCategoriesView courses={courses} />;
}
