import type { Product as AdminCourseItem } from '@/app/types/product2';

export type CourseCategorySlug = 'reiki' | 'astrology' | 'yoga';
export type CourseCategoryLabel = 'Reiki' | 'Astrology' | 'Yoga';

export interface CourseSubcategoryDefinition {
  key: string;
  title: string;
  offeringCount: number;
}

export interface CourseCategoryDefinition {
  slug: CourseCategorySlug;
  label: CourseCategoryLabel;
  description: string;
  subcategories: readonly CourseSubcategoryDefinition[];
}

// Preserved legacy Courses-module category definitions (paused independently from Services catalogue updates)
const REIKI_SUBCATEGORIES: readonly CourseSubcategoryDefinition[] = [
  { key: 'training', title: 'Reiki Training & Certification', offeringCount: 7 },
  { key: 'healing', title: 'Reiki Healing Services', offeringCount: 10 },
  { key: 'holistic', title: 'Holistic & Integrative Services', offeringCount: 7 },
  { key: 'specialized', title: 'Specialized Reiki Programs', offeringCount: 7 },
  { key: 'digital', title: 'Digital & Global Services', offeringCount: 7 },
];

const ASTROLOGY_SUBCATEGORIES: readonly CourseSubcategoryDefinition[] = [
  { key: 'core', title: 'Core Astrology Services', offeringCount: 8 },
  { key: 'specialized', title: 'Specialized Astrology Services', offeringCount: 10 },
  { key: 'digital', title: 'Modern Digital Services', offeringCount: 6 },
  { key: 'spiritual', title: 'Spiritual & Related Services', offeringCount: 8 },
  { key: 'premium', title: 'Premium & Membership Services', offeringCount: 6 },
];

// Mirrors the 6 existing category sections defined in app/Yoga/courses.tsx
const YOGA_SUBCATEGORIES: readonly CourseSubcategoryDefinition[] = [
  { key: 'core', title: 'Core Yoga Teaching', offeringCount: 8 },
  { key: 'specialized', title: 'Specialized & Therapeutic', offeringCount: 8 },
  { key: 'holistic', title: 'Holistic & Mindfulness', offeringCount: 6 },
  { key: 'digital', title: 'Digital & Hybrid Services', offeringCount: 7 },
  { key: 'retreats', title: 'Retreats & Certifications', offeringCount: 7 },
  { key: 'lifestyle', title: 'Lifestyle & Merchandise', offeringCount: 7 },
];

export const COURSE_CATEGORIES: readonly CourseCategoryDefinition[] = [
  {
    slug: 'reiki',
    label: 'Reiki',
    description:
      'Reiki training & certification, healing services, holistic integration, specialized programs, and digital global courses.',
    subcategories: REIKI_SUBCATEGORIES,
  },
  {
    slug: 'astrology',
    label: 'Astrology',
    description:
      'Core astrology services, specialized consultations, modern digital sessions, spiritual guidance, and memberships.',
    subcategories: ASTROLOGY_SUBCATEGORIES,
  },
  {
    slug: 'yoga',
    label: 'Yoga',
    description:
      'Core yoga teaching, specialized & therapeutic classes, mindfulness, hybrid digital courses, retreats, and certifications.',
    subcategories: YOGA_SUBCATEGORIES,
  },
];

export function getCourseCategoryBySlugOrLabel(
  value: string | null | undefined
): CourseCategoryDefinition | null {
  if (!value || typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return (
    COURSE_CATEGORIES.find(
      (cat) => cat.slug === normalized || cat.label.toLowerCase() === normalized
    ) ?? null
  );
}

export function getCourseSubcategoryByKeyOrTitle(
  category: CourseCategoryDefinition,
  value: string | null | undefined
): CourseSubcategoryDefinition | null {
  if (!value || typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  return (
    category.subcategories.find(
      (sub) =>
        sub.key.toLowerCase() === normalized ||
        sub.title.toLowerCase() === normalized
    ) ?? null
  );
}

function normalizedCourseFields(course: AdminCourseItem): string[] {
  if (!Array.isArray(course.fields)) return [];
  return course.fields
    .filter((f): f is string => typeof f === 'string')
    .map((f) => f.trim().toLowerCase())
    .filter(Boolean);
}

export function courseMatchesCategory(
  course: AdminCourseItem,
  categoryLabel: CourseCategoryLabel
): boolean {
  const target = categoryLabel.toLowerCase();
  return normalizedCourseFields(course).includes(target);
}

export function courseMatchesSubcategory(
  course: AdminCourseItem,
  subcategory: CourseSubcategoryDefinition
): boolean {
  const fields = normalizedCourseFields(course);
  const titleMatch = subcategory.title.toLowerCase();
  const keyMatch = subcategory.key.toLowerCase();
  return fields.includes(titleMatch) || fields.includes(keyMatch);
}
