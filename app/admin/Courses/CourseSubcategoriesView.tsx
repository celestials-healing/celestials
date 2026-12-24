import Link from 'next/link';
import type { Product as AdminCourseItem } from '@/app/types/product2';
import AdminPageHeader from '../_components/AdminPageHeader';
import AdminShell from '../_components/AdminShell';
import {
  courseMatchesCategory,
  courseMatchesSubcategory,
  type CourseCategoryDefinition,
} from './categories';

interface CourseSubcategoriesViewProps {
  category: CourseCategoryDefinition;
  courses: AdminCourseItem[];
}

export default function CourseSubcategoriesView({
  category,
  courses,
}: CourseSubcategoriesViewProps) {
  const categoryCourses = courses.filter((course) =>
    courseMatchesCategory(course, category.label)
  );

  return (
    <AdminShell pageTitle={`${category.label} Courses`}>
      <div className="relative min-h-full overflow-hidden bg-[#fdf5e9] text-[#2c2c2c]">
      <AdminPageHeader
        title={`${category.label} Subcategories`}
        subtitle="Select a subcategory to view, add, edit, or delete its courses."
        topSlot={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin/Courses"
              className="inline-block text-xs font-medium text-[#541b0c] hover:underline"
            >
              ← Back to Course Categories
            </Link>
            <span className="text-[#4a1a11]/30">|</span>
            <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#494949]">
              <Link href="/admin/Courses" className="hover:text-[#541b0c] hover:underline">
                Courses
              </Link>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#541b0c]">{category.label}</span>
            </nav>
          </div>
        }
      />

      <section className="mx-auto max-w-7xl px-5 py-6 md:px-8">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {category.subcategories.map((subcategory) => {
            const matchingCourses = categoryCourses.filter((course) =>
              courseMatchesSubcategory(course, subcategory)
            );
            const publishedCount = matchingCourses.filter(
              (course) => course.isArchived !== true
            ).length;
            const archivedCount = matchingCourses.length - publishedCount;

            return (
              <Link
                key={subcategory.key}
                href={`/admin/Courses/${category.slug}/${subcategory.key}`}
                className="group flex flex-col justify-between rounded-xl border border-[#4a1a11]/15 bg-white p-6 shadow-[0_2px_8px_rgba(74,26,17,0.06)] transition hover:-translate-y-0.5 hover:border-[#541b0c] hover:shadow-[0_4px_14px_rgba(74,26,17,0.1)]"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 px-3 py-1 text-xs font-semibold text-[#541b0c]">
                      {subcategory.offeringCount}{' '}
                      {subcategory.offeringCount === 1 ? 'Programme' : 'Programmes'}
                    </span>
                    <span className="text-xs font-medium text-[#494949]">
                      {publishedCount} Published
                      {archivedCount > 0 ? ` · ${archivedCount} Archived` : ''}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold text-[#2c2c2c]">
                    {subcategory.title}
                  </h2>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-[#4a1a11]/10 pt-3 text-sm font-semibold text-[#541b0c] group-hover:underline">
                  <span>Manage Courses</span>
                  <span aria-hidden="true">→</span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
      </div>
    </AdminShell>
  );
}
