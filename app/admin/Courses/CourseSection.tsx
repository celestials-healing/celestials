"use client";

import { useState } from "react";
import Link from "next/link";
import CourseCard from "./CourseCard";
import { Product } from "../../types/product2";
import ConfirmDialog from "../_components/ConfirmDialog";
import FormModal from "../_components/FormModal";
import CourseForm from "../_components/CourseForm";
import AdminPageHeader from "../_components/AdminPageHeader";
import AdminShell from "../_components/AdminShell";
import {
  courseMatchesCategory,
  courseMatchesSubcategory,
  getCourseCategoryBySlugOrLabel,
  getCourseSubcategoryByKeyOrTitle,
  type CourseCategorySlug,
} from "./categories";
import {
  deleteAdminCourse,
  fetchAllAdminCourses,
  setAdminCourseArchiveState,
} from "@/lib/admin-catalogue-client";

type Props = {
  courses: Product[];
  selectedCategorySlug: CourseCategorySlug;
  selectedSubcategoryKey: string;
};

type ViewTab = "active" | "archived";

type PendingConfirm =
  | { kind: "archive"; course: Product }
  | { kind: "delete"; course: Product }
  | null;

const CourseSection = ({
  courses,
  selectedCategorySlug,
  selectedSubcategoryKey,
}: Props) => {
  const [courseList, setCourseList] = useState<Product[]>(courses);
  const [activeTab, setActiveTab] = useState<ViewTab>("active");
  const [busyCourseId, setBusyCourseId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const [editingCourse, setEditingCourse] = useState<Product | null>(null);
  const [editSubmitting, setEditSubmitting] = useState(false);

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirmConflict409, setConfirmConflict409] = useState(false);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const selectedCategory = getCourseCategoryBySlugOrLabel(selectedCategorySlug);
  const selectedSubcategory = selectedCategory
    ? getCourseSubcategoryByKeyOrTitle(selectedCategory, selectedSubcategoryKey)
    : null;

  const scopedCourses =
    selectedCategory && selectedSubcategory
      ? courseList.filter(
          (course) =>
            courseMatchesCategory(course, selectedCategory.label) &&
            courseMatchesSubcategory(course, selectedSubcategory)
        )
      : [];

  const activeCourses = scopedCourses.filter((course) => course.isArchived !== true);
  const archivedCourses = scopedCourses.filter((course) => course.isArchived === true);
  const displayedCourses = activeTab === "active" ? activeCourses : archivedCourses;

  const addCourseHref =
    selectedCategory && selectedSubcategory
      ? `/admin/AddCourse?category=${encodeURIComponent(selectedCategory.slug)}&subcategory=${encodeURIComponent(selectedSubcategory.key)}`
      : "/admin/AddCourse";
  const backHref = selectedCategory
    ? `/admin/Courses/${selectedCategory.slug}`
    : "/admin/Courses";

  const refreshList = async (): Promise<boolean> => {
    setRefreshing(true);
    try {
      const result = await fetchAllAdminCourses();
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return false;
      }
      setCourseList(result.data);
      return true;
    } finally {
      setRefreshing(false);
    }
  };

  const handleEditSuccess = async (updated: Product) => {
    setEditingCourse(null);
    const refreshed = await refreshList();
    if (!refreshed) {
      setCourseList((prev) =>
        prev.map((item) => (item._id === updated._id ? updated : item))
      );
    }
    setFeedback({
      type: "success",
      message: `Updated course "${updated.title}".`,
    });
  };

  const handleConfirmAction = async () => {
    if (!pendingConfirm || confirmBusy) return;

    setConfirmBusy(true);
    setConfirmError(null);
    const { kind, course } = pendingConfirm;

    try {
      if (kind === "archive") {
        const result = await setAdminCourseArchiveState(course._id, "archive");
        if (!result.ok) {
          setConfirmError(result.error);
          return;
        }
        setPendingConfirm(null);
        const refreshed = await refreshList();
        if (!refreshed) {
          setCourseList((prev) =>
            prev.map((item) => (item._id === course._id ? result.data : item))
          );
        }
        setFeedback({
          type: "success",
          message: `Archived "${course.title}". It is now hidden from public listings and new purchases.`,
        });
      } else {
        const result = await deleteAdminCourse(course._id);
        if (!result.ok) {
          const isPaymentConflict =
            result.status === 409 || result.code === "ITEM_REFERENCED_BY_PAYMENTS";
          const message = isPaymentConflict
            ? "Cannot permanently delete this course because it is linked to existing payment or order records. Use Archive instead to hide it from customers safely."
            : result.error;
          setConfirmConflict409(isPaymentConflict);
          setConfirmError(message);
          setFeedback({ type: "error", message });
          return;
        }
        setConfirmConflict409(false);
        setPendingConfirm(null);
        const refreshed = await refreshList();
        if (!refreshed) {
          setCourseList((prev) => prev.filter((item) => item._id !== course._id));
        }
        setFeedback({
          type: "success",
          message: `Permanently deleted "${course.title}".`,
        });
      }
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleRestore = async (course: Product) => {
    if (busyCourseId) return;
    setBusyCourseId(course._id);
    setFeedback(null);

    try {
      const result = await setAdminCourseArchiveState(course._id, "restore");
      if (!result.ok) {
        setFeedback({ type: "error", message: result.error });
        return;
      }
      const refreshed = await refreshList();
      if (!refreshed) {
        setCourseList((prev) =>
          prev.map((item) => (item._id === course._id ? result.data : item))
        );
      }
      setFeedback({
        type: "success",
        message: `Restored "${course.title}" to Published courses.`,
      });
    } finally {
      setBusyCourseId(null);
    }
  };

  return (
    <AdminShell pageTitle={selectedSubcategory?.title ?? "Courses"}>
      <div className="relative min-h-full bg-[#fdf5e9] text-[#2c2c2c] overflow-hidden">
      <AdminPageHeader
        title={selectedSubcategory?.title ?? "Courses"}
        subtitle={selectedCategory ? `Category: ${selectedCategory.label}` : undefined}
        topSlot={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={backHref}
              className="inline-block text-xs font-medium text-[#541b0c] hover:underline"
            >
              {selectedCategory
                ? `← Back to ${selectedCategory.label} Subcategories`
                : "← Back to Course Categories"}
            </Link>
            {selectedCategory && selectedSubcategory && (
              <>
                <span className="text-[#4a1a11]/30">|</span>
                <nav
                  aria-label="Breadcrumb"
                  className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-[#494949]"
                >
                  <Link href="/admin/Courses" className="hover:text-[#541b0c] hover:underline">
                    Courses
                  </Link>
                  <span aria-hidden="true">/</span>
                  <Link
                    href={`/admin/Courses/${selectedCategory.slug}`}
                    className="hover:text-[#541b0c] hover:underline"
                  >
                    {selectedCategory.label}
                  </Link>
                  <span aria-hidden="true">/</span>
                  <span className="font-semibold text-[#541b0c]">
                    {selectedSubcategory.title}
                  </span>
                </nav>
              </>
            )}
          </div>
        }
        actions={
          <>
            <button
              type="button"
              onClick={refreshList}
              disabled={refreshing}
              className="rounded-lg border border-[#4a1a11]/25 bg-white px-3.5 py-2 text-xs font-semibold text-[#2c2c2c] hover:bg-[#fdf3e3] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
            <Link
              href={addCourseHref}
              className="inline-flex items-center gap-2 rounded-lg bg-[#541b0c] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#38150e]"
            >
              + Add Course
            </Link>
          </>
        }
      />

      <section className="mx-auto max-w-7xl px-5 py-6 md:px-8">
        {/* Active vs Archived Tabs */}
        <div
          role="tablist"
          aria-label="Course status filter"
          className="mb-6 flex flex-wrap gap-2 border-b border-[#4a1a11]/15 pb-3"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "active"}
            onClick={() => setActiveTab("active")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "active"
                ? "bg-[#541b0c] text-white shadow-xs"
                : "bg-white border border-[#4a1a11]/15 text-[#494949] hover:bg-[#fdf3e3]"
            }`}
          >
            Published ({activeCourses.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "archived"}
            onClick={() => setActiveTab("archived")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "archived"
                ? "bg-[#541b0c] text-white shadow-xs"
                : "bg-white border border-[#4a1a11]/15 text-[#494949] hover:bg-[#fdf3e3]"
            }`}
          >
            Archived ({archivedCourses.length})
          </button>
        </div>

        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className={`mb-6 flex items-center justify-between gap-4 rounded-lg border px-4 py-3 text-sm font-medium ${
              feedback.type === "error"
                ? "border-red-300 bg-red-50 text-red-800"
                : "border-emerald-300 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {displayedCourses.length === 0 ? (
          <div className="rounded-2xl border border-[#4A1A11]/15 bg-white p-10 text-center shadow-sm">
            <p className="text-lg font-medium text-[#4D5557]">
              {activeTab === "active"
                ? selectedSubcategory
                  ? `No published courses found in "${selectedSubcategory.title}".`
                  : "No published courses found in this subcategory."
                : "No archived courses in this subcategory."}
            </p>
            {activeTab === "active" && (
              <Link
                href={addCourseHref}
                className="mt-4 inline-block rounded-lg bg-[#4A1A11] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#32120b]"
              >
                + Add Course
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {displayedCourses.map((course) => (
              <CourseCard
                key={course._id}
                course={course}
                busy={busyCourseId === course._id || refreshing}
                onEdit={(item) => {
                  setFeedback(null);
                  setEditingCourse(item);
                }}
                onArchive={
                  activeTab === "active"
                    ? (item) => {
                        setConfirmError(null);
                        setConfirmConflict409(false);
                        setPendingConfirm({ kind: "archive", course: item });
                      }
                    : undefined
                }
                onRestore={activeTab === "archived" ? handleRestore : undefined}
                onDelete={(item) => {
                  setFeedback(null);
                  setConfirmError(null);
                  setConfirmConflict409(false);
                  setPendingConfirm({ kind: "delete", course: item });
                }}
              />
            ))}
          </div>
        )}
      </section>

      <FormModal
        open={editingCourse !== null}
        title={editingCourse ? `Edit Course: ${editingCourse.title}` : "Edit Course"}
        disableClose={editSubmitting}
        onClose={() => setEditingCourse(null)}
      >
        {editingCourse && (
          <CourseForm
            key={editingCourse._id}
            mode="edit"
            initialCourse={editingCourse}
            onSubmittingChange={setEditSubmitting}
            onCancel={() => setEditingCourse(null)}
            onSuccess={handleEditSuccess}
          />
        )}
      </FormModal>

      <ConfirmDialog
        open={pendingConfirm !== null}
        title={
          pendingConfirm?.kind === "archive"
            ? `Archive "${pendingConfirm.course.title}"?`
            : `Permanently delete "${pendingConfirm?.course.title ?? ""}"?`
        }
        description={
          pendingConfirm?.kind === "archive"
            ? "Archiving removes this course from public listings and blocks new purchases, while preserving payment and order history. You can restore it anytime."
            : "This action permanently deletes the course and its Cloudinary images. Items referenced by existing payment or order records cannot be deleted and must remain archived."
        }
        confirmLabel={
          pendingConfirm?.kind === "archive" ? "Archive Course" : "Delete Permanently"
        }
        confirmTone={pendingConfirm?.kind === "archive" ? "warning" : "danger"}
        busy={confirmBusy}
        errorMessage={confirmError}
        alternativeAction={
          confirmConflict409 &&
          pendingConfirm?.kind === "delete" &&
          pendingConfirm.course.isArchived !== true
            ? {
                label: "Archive Instead",
                onClick: () => {
                  setConfirmError(null);
                  setConfirmConflict409(false);
                  setPendingConfirm({
                    kind: "archive",
                    course: pendingConfirm.course,
                  });
                },
              }
            : null
        }
        onConfirm={handleConfirmAction}
        onCancel={() => {
          setConfirmError(null);
          setConfirmConflict409(false);
          setPendingConfirm(null);
        }}
      />
      </div>
    </AdminShell>
  );
};

export default CourseSection;
