import { connection } from 'next/server';
import Header3 from '../components/header3';
import Courses from './Courses';
import Video4 from '../components/video4';
import Faq from '../components/faq';
import Testimonial2 from '../components/testimonial2';
import { getPublicServicesByCategory } from '@/lib/public-services';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export default async function Home() {
  try {
    await connection();
  } catch {
    // Allow isolated non-Next server component tests without request async storage
  }
  const initialData = await getPublicServicesByCategory('Reiki');

  return (
    <div>
      <Header3 />
      <Video4 />
      <Courses initialData={initialData} />
      <Testimonial2 />
      <Faq />
    </div>
  );
}
