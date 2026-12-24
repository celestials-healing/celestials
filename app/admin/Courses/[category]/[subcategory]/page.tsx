import Link from 'next/link';
import { requireAdminFromCookies } from '@/lib/auth';
import CourseSection from '../../CourseSection';
import { getAdminCourses } from '../../data';
import {
  getCourseCategoryBySlugOrLabel,
  getCourseSubcategoryByKeyOrTitle,
} from '../../categories';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ category: string; subcategory: string }>;
};

export default async function AdminCourseSubcategoryPage({
  params,
}: RouteContext) {
  const auth = await requireAdminFromCookies();
  if (!auth.authorized) {
    return null;
  }

  const { category: rawCategory, subcategory: rawSubcategory } = await params;
  const category = getCourseCategoryBySlugOrLabel(rawCategory);
  const subcategory = category
    ? getCourseSubcategoryByKeyOrTitle(category, decodeURIComponent(rawSubcategory))
    : null;

  if (!category || !subcategory) {
    const backHref = category ? `/admin/Courses/${category.slug}` : '/admin/Courses';
    const backLabel = category
      ? `← Back to ${category.label} Subcategories`
      : '← Back to Course Categories';

    return (
      <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] to-white px-4 py-12 text-[#4A1A11]">
        <div className="mx-auto max-w-3xl rounded-2xl border border-[#4A1A11]/15 bg-white p-8 text-center shadow-sm">
          <h1 className="mb-3 text-3xl font-bold text-[#4D5557]">
            Subcategory Not Found
          </h1>
          <p className="mb-6 text-sm text-[#4D5557]">
            The requested course subcategory does not exist.
          </p>
          <Link
            href={backHref}
            className="inline-block rounded-lg bg-[#4A1A11] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#32120b]"
          >
            {backLabel}
          </Link>
        </div>
      </div>
    );
  }

  const courses = await getAdminCourses();
  return (
    <CourseSection
      courses={courses}
      selectedCategorySlug={category.slug}
      selectedSubcategoryKey={subcategory.key}
    />
  );
}
