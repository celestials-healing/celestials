import Link from 'next/link';
import { requireAdminFromCookies } from '@/lib/auth';
import CourseSubcategoriesView from '../CourseSubcategoriesView';
import { getAdminCourses } from '../data';
import { getCourseCategoryBySlugOrLabel } from '../categories';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ category: string }>;
};

export default async function AdminCourseCategoryPage({ params }: RouteContext) {
  const auth = await requireAdminFromCookies();
  if (!auth.authorized) {
    return null;
  }

  const { category: rawCategory } = await params;
  const category = getCourseCategoryBySlugOrLabel(rawCategory);

  if (!category) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] to-white px-4 py-12 text-[#4A1A11]">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#4A1A11]/15 bg-white p-8 text-center shadow-sm">
          <h1 className="mb-3 text-3xl font-bold text-[#4D5557]">
            Course Category Not Found
          </h1>
          <p className="mb-6 text-sm text-[#4D5557]">
            Please select one of the available course categories (Reiki, Astrology, or Yoga).
          </p>
          <Link
            href="/admin/Courses"
            className="inline-block rounded-lg bg-[#4A1A11] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#32120b]"
          >
            ← Back to Course Categories
          </Link>
        </div>
      </div>
    );
  }

  const courses = await getAdminCourses();
  return <CourseSubcategoriesView category={category} courses={courses} />;
}
