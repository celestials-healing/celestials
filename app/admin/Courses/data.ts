import { connectToDatabase } from '@/lib/mongodb';
import Course from '@/models/Course';
import type { Product as AdminCourseItem } from '@/app/types/product2';

interface CourseLeanDoc {
  _id: unknown;
  title: string;
  description: string;
  imageUrls?: string[];
  bulletPoints?: string[];
  fields?: string[];
  originalPrice?: number;
  discountedPrice?: number;
  isArchived?: boolean;
  archivedAt?: Date | string | null;
}

export async function getAdminCourses(): Promise<AdminCourseItem[]> {
  await connectToDatabase();
  const courses = await Course.find({})
    .sort({ createdAt: -1 })
    .lean<CourseLeanDoc[]>();

  return courses.map((course) => ({
    _id: String(course._id),
    title: course.title,
    description: course.description,
    imageUrls: Array.isArray(course.imageUrls) ? course.imageUrls : [],
    bulletPoints: Array.isArray(course.bulletPoints) ? course.bulletPoints : [],
    fields: Array.isArray(course.fields) ? course.fields : [],
    originalPrice: course.originalPrice,
    discountedPrice: course.discountedPrice,
    isArchived: Boolean(course.isArchived),
    archivedAt: course.archivedAt ? new Date(course.archivedAt).toISOString() : null,
  }));
}
