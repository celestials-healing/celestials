import Link from 'next/link';
import type { Product as AdminCourseItem } from '@/app/types/product2';
import { COURSE_CATEGORIES, courseMatchesCategory } from './categories';
import AdminPageHeader from '../_components/AdminPageHeader';
import AdminShell from '../_components/AdminShell';

interface CourseCategoriesViewProps {
  courses: AdminCourseItem[];
}

export default function CourseCategoriesView({
  courses,
}: CourseCategoriesViewProps) {
  return (
    <AdminShell pageTitle="Courses">
      <div className="relative min-h-full overflow-hidden bg-[#fdf5e9] text-[#2c2c2c]">
      <AdminPageHeader
        title="Course Categories"
        subtitle="Select a category to view its subcategories and manage courses."
        topSlot={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/admin"
              className="inline-block text-xs font-medium text-[#541b0c] hover:underline"
            >
              ← Back to Admin Dashboard
            </Link>
            <span className="text-[#4a1a11]/30">|</span>
            <nav aria-label="Breadcrumb" className="text-xs font-medium text-[#494949]">
              <span className="font-semibold text-[#541b0c]">Courses</span>
            </nav>
          </div>
        }
      />

      <section className="mx-auto max-w-7xl px-5 py-6 md:px-8">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {COURSE_CATEGORIES.map((category) => {
            const categoryCourses = courses.filter((course) =>
              courseMatchesCategory(course, category.label)
            );
            const publishedCount = categoryCourses.filter(
              (course) => course.isArchived !== true
            ).length;
            const archivedCount = categoryCourses.length - publishedCount;

            return (
              <Link
                key={category.slug}
                href={`/admin/Courses/${category.slug}`}
                className="group flex flex-col justify-between rounded-xl border border-[#4a1a11]/15 bg-white p-6 shadow-[0_2px_8px_rgba(74,26,17,0.06)] transition hover:-translate-y-0.5 hover:border-[#541b0c] hover:shadow-[0_4px_14px_rgba(74,26,17,0.1)]"
              >
                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-[#f6cf92] bg-[#f6cf92]/45 px-3 py-1 text-xs font-semibold text-[#541b0c]">
                      {category.subcategories.length} Subcategories
                    </span>
                    <span className="text-xs font-medium text-[#494949]">
                      {publishedCount} Published
                      {archivedCount > 0 ? ` · ${archivedCount} Archived` : ''}
                    </span>
                  </div>
                  <h2 className="mb-2 text-xl font-bold text-[#2c2c2c]">
                    {category.label}
                  </h2>
                  <p className="text-sm leading-relaxed text-[#494949]">
                    {category.description}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-[#4a1a11]/10 pt-3 text-sm font-semibold text-[#541b0c] group-hover:underline">
                  <span>View Subcategories</span>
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
