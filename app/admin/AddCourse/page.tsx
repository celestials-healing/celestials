'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import CourseForm from '../_components/CourseForm';
import AdminShell from '../_components/AdminShell';
import AdminPageHeader from '../_components/AdminPageHeader';
import { fetchAdminCourseById } from '@/lib/admin-catalogue-client';
import type { Product as AdminCourseItem } from '@/app/types/product2';
import {
  getCourseCategoryBySlugOrLabel,
  getCourseSubcategoryByKeyOrTitle,
} from '../Courses/categories';

function EditCourseLoader({
  editId,
  backHref,
}: {
  editId: string;
  backHref: string;
}) {
  const router = useRouter();
  const [initialCourse, setInitialCourse] = useState<AdminCourseItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetchAdminCourseById(editId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setLoadError(res.error);
        setInitialCourse(null);
      } else {
        setInitialCourse(res.data);
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [editId]);

  if (loading) {
    return (
      <p className="py-8 text-center text-sm font-medium text-[#4D5557]">
        Loading course details...
      </p>
    );
  }

  if (loadError) {
    return (
      <div
        role="alert"
        className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800"
      >
        {loadError}
      </div>
    );
  }

  return (
    <CourseForm
      key={initialCourse?._id ?? editId}
      mode="edit"
      initialCourse={initialCourse}
      onSuccess={() => router.push(backHref)}
      onCancel={() => router.push(backHref)}
    />
  );
}

function AddOrEditCourseContent() {
  const searchParams = useSearchParams();
  const editId = searchParams.get('editId')?.trim() || '';
  const isEditMode = Boolean(editId);

  const rawCategory = searchParams.get('category');
  const rawSubcategory = searchParams.get('subcategory');
  const matchedCategory = getCourseCategoryBySlugOrLabel(rawCategory);
  const matchedSubcategory = matchedCategory
    ? getCourseSubcategoryByKeyOrTitle(matchedCategory, rawSubcategory)
    : null;

  const preselectedFields: string[] = [];
  if (matchedCategory) {
    preselectedFields.push(matchedCategory.label);
    if (matchedSubcategory) {
      preselectedFields.push(matchedSubcategory.title);
    }
  }

  const backHref =
    matchedCategory && matchedSubcategory
      ? `/admin/Courses/${matchedCategory.slug}/${matchedSubcategory.key}`
      : matchedCategory
        ? `/admin/Courses/${matchedCategory.slug}`
        : '/admin/Courses';
  const backLabel =
    matchedCategory && matchedSubcategory
      ? `← Back to ${matchedSubcategory.title}`
      : matchedCategory
        ? `← Back to ${matchedCategory.label} Subcategories`
        : '← Back to Courses';

  return (
    <AdminShell pageTitle={isEditMode ? 'Edit Course' : 'Add Course'}>
      <div className="min-h-full bg-[#fdf5e9] text-[#2c2c2c]">
        <AdminPageHeader
          title={isEditMode ? 'Edit Course' : 'Add Course'}
          subtitle={
            !isEditMode && matchedCategory
              ? `Category: ${matchedCategory.label}${
                  matchedSubcategory ? ` · Subcategory: ${matchedSubcategory.title}` : ''
                }`
              : undefined
          }
          actions={
            <Link
              href={backHref}
              className="rounded-lg border border-[#4a1a11]/25 bg-white px-4 py-2 text-xs font-semibold text-[#541b0c] hover:bg-[#fdf3e3]"
            >
              {backLabel}
            </Link>
          }
        />

        <div className="mx-auto max-w-4xl px-5 py-6 md:px-8">
          <div className="rounded-xl border border-[#4a1a11]/15 bg-white p-6 shadow-[0_2px_8px_rgba(74,26,17,0.06)]">
            {isEditMode ? (
              <EditCourseLoader key={editId} editId={editId} backHref={backHref} />
            ) : (
              <CourseForm
                key={preselectedFields.join('|') || 'default-create'}
                mode="create"
                initialFields={preselectedFields}
              />
            )}
          </div>
        </div>
      </div>
    </AdminShell>
  );
}

export default function AddCoursePage() {
  return (
    <Suspense
      fallback={
        <AdminShell pageTitle="Courses">
          <div className="min-h-full bg-[#fdf5e9] px-4 py-10 text-center text-sm text-[#494949]">
            Loading form...
          </div>
        </AdminShell>
      }
    >
      <AddOrEditCourseContent />
    </Suspense>
  );
}
