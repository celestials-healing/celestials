import CourseSection from "./CourseSection";
import { getPublicCourses } from "@/lib/public-catalogue";

export default async function Home() {
  const courses = await getPublicCourses();
  return <CourseSection products={courses} />;
}
