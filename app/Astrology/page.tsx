import type { Metadata } from 'next';
import { connection } from 'next/server';
import Header3 from './header3';
import Layout from '../components/layout';
import WellnessLandingPage from '../components/video';
import Courses from './Courses';
import { getPublicServicesByCategory } from '@/lib/public-services';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const fetchCache = 'force-no-store';

export const metadata: Metadata = {
  title: 'Astrology Consultations & Services',
  description:
    'Book personalized Vedic astrology consultations, birth chart readings, specialized astrological reports, and spiritual guidance.',
};

export default async function Home() {
  try {
    await connection();
  } catch {
    // Allow isolated non-Next server component tests without request async storage
  }
  const initialData = await getPublicServicesByCategory('Astrology');

  return (
    <div>
      <Header3 />
      <Layout />
      <Courses initialData={initialData} />
      <WellnessLandingPage />
    </div>
  );
}
