'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import Image from 'next/image';
import CheckoutButton from '@/app/components/CheckoutButton';
import WaveBackdrop from '@/app/components/WaveBackdrop';

type Course = {
  _id: string;
  title: string;
  description: string;
  imageUrls: string[];
  bulletPoints: string[];
  originalPrice: number;
  discountedPrice: number;
};

type LoadStatus = 'loading' | 'loaded' | 'not_found' | 'error';

const CourseDetailPage = () => {
  const { id } = useParams();
  const courseId = Array.isArray(id) ? id[0] : id;
  const [course, setCourse] = useState<Course | null>(null);
  const [status, setStatus] = useState<LoadStatus>(courseId ? 'loading' : 'not_found');
  const [errorMessage, setErrorMessage] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!courseId) {
      return;
    }

    let active = true;

    const fetchCourse = async () => {
      try {
        const res = await fetch(`/api/courses/${encodeURIComponent(courseId)}`);
        let data: { course?: Course; error?: string; message?: string } | null = null;
        try {
          data = await res.json();
        } catch {
          data = null;
        }

        if (!active) return;

        if (res.status === 400 || res.status === 404) {
          setCourse(null);
          setStatus('not_found');
          return;
        }

        if (!res.ok) {
          setCourse(null);
          setErrorMessage(
            data?.error || data?.message || 'Unable to load course details. Please try again.'
          );
          setStatus('error');
          return;
        }

        if (!data?.course) {
          setCourse(null);
          setStatus('not_found');
          return;
        }

        setCourse(data.course);
        setStatus('loaded');
      } catch {
        if (!active) return;
        setCourse(null);
        setErrorMessage('Network error while loading course. Please try again.');
        setStatus('error');
      }
    };

    fetchCourse();
    return () => {
      active = false;
    };
  }, [courseId, retryToken]);

  if (status === 'loading') {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center p-10 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <p className="relative z-10 text-center text-lg font-medium text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>Loading...</p>
      </div>
    );
  }

  if (status === 'not_found') {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4 py-12 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <div className="relative z-10 max-w-md w-full bg-[#fdf5e9]/95 border border-[#4a1a11]/15 rounded-3xl shadow-xl p-8 text-center">
          <h1 className="text-2xl font-bold text-[#4a1a11] mb-2" style={{ fontFamily: 'Playfair Display' }}>Course Not Found</h1>
          <p className="text-[#4a1a11]/85 mb-6">
            The course you are looking for does not exist or may no longer be available.
          </p>
          <Link
            href="/courses"
            className="inline-block px-7 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white font-semibold rounded-full shadow-md hover:shadow-lg transition"
          >
            Back to Courses
          </Link>
        </div>
      </div>
    );
  }

  if (status === 'error' || !course) {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center px-4 py-12 overflow-hidden">
        <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
        <div className="relative z-10 max-w-md w-full bg-[#fdf5e9]/95 border border-[#4a1a11]/15 rounded-3xl shadow-xl p-8 text-center">
          <h1 className="text-2xl font-bold text-[#4a1a11] mb-2" style={{ fontFamily: 'Playfair Display' }}>Unable to Load Course</h1>
          <p className="text-[#4a1a11]/85 mb-6">{errorMessage || 'Something went wrong.'}</p>
          <div className="flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => {
                setStatus('loading');
                setErrorMessage('');
                setRetryToken((prev) => prev + 1);
              }}
              className="px-6 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white font-semibold rounded-full shadow-md hover:shadow-lg transition cursor-pointer"
            >
              Try Again
            </button>
            <Link
              href="/courses"
              className="px-6 py-3 border border-[#4a1a11]/30 bg-white/80 text-[#4a1a11] font-semibold rounded-full hover:bg-white transition"
            >
              Back to Courses
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pt-12 pb-28 sm:pb-32 px-5 sm:px-6 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
      <div className="relative z-10 max-w-6xl mx-auto rounded-3xl border border-[#4a1a11]/15 bg-[#fdf5e9]/90 backdrop-blur-sm p-6 sm:p-10 shadow-[0_20px_48px_-12px_rgba(74,26,17,0.2)] grid grid-cols-1 md:grid-cols-2 gap-8 lg:gap-12 items-center">
        {/* Image */}
        <div className="flex justify-center items-center animate-celestial-fade-left">
          {course.imageUrls?.[0]?.trim() ? (
            <Image
              src={course.imageUrls[0].trim()}
              alt={`Main image for ${course.title}`}
              width={440}
              height={440}
              className="rounded-2xl border-2 border-[#f6cf92]/75 shadow-lg object-cover max-w-full"
            />
          ) : (
            <div className="w-full max-w-[400px] h-[360px] bg-[#f6cf92]/30 border border-[#4a1a11]/15 rounded-2xl flex items-center justify-center text-[#4a1a11]/60">
              No image available
            </div>
          )}
        </div>

        {/* Info */}
        <div className="animate-celestial-fade-right">
          <h1 className="text-3xl sm:text-4xl font-bold italic text-[#4a1a11] mb-3" style={{ fontFamily: 'Playfair Display' }}>
            {course.title}
          </h1>
          <div className="h-[3px] w-14 rounded-full bg-[#cf985c] mb-5" aria-hidden="true" />
          <p className="text-[#4a1a11]/90 leading-relaxed mb-6">{course.description}</p>

          {Array.isArray(course.bulletPoints) &&
            course.bulletPoints.some(
              (point) => typeof point === 'string' && point.trim().length > 0
            ) && (
              <>
                <h2 className="text-xl font-semibold text-[#4a1a11] mb-3" style={{ fontFamily: 'Playfair Display' }}>
                  Key Learnings
                </h2>
                <ul className="list-disc list-inside mb-6 text-[#4a1a11]/85 space-y-1.5">
                  {course.bulletPoints
                    .filter((point) => typeof point === 'string' && point.trim().length > 0)
                    .map((point, idx) => (
                      <li key={idx}>{point}</li>
                    ))}
                </ul>
              </>
            )}

          <div className="flex items-center space-x-4 mb-7">
            <span className="text-xl font-medium line-through text-[#4a1a11]/50">
              ₹{course.originalPrice}
            </span>
            <span className="text-3xl font-bold text-[#541b0c]" style={{ fontFamily: 'Playfair Display' }}>
              ₹{course.discountedPrice}
            </span>
          </div>

          <div className="w-40 px-6 py-3 bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.4),0_3px_0_0_rgba(235,193,138,0.8)] hover:-translate-y-0.5 transition-all text-center">
            <CheckoutButton itemType="course" itemId={course._id} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CourseDetailPage;
