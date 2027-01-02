import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Course Details',
  description: 'Explore healing course details, curriculum highlights, and enrollment options at Celestials Healing.',
};

export default function CourseDetailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
