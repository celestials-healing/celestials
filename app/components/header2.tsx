'use client'
import { useRouter } from 'next/navigation';
import { useState, useEffect } from 'react';
import NextImage from 'next/image';
import { ArrowRight } from 'lucide-react';

export default function ModernHero() {
  const router = useRouter();
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const [loadedCount, setLoadedCount] = useState(0);

  // Preload images
  useEffect(() => {
    const imageUrls = ['/mandala.png', '/women3.png'];
    let loaded = 0;
    const imageElements: HTMLImageElement[] = [];

    imageUrls.forEach((src) => {
      const img = new Image();
      img.src = src;
      img.onload = () => {
        loaded++;
        setLoadedCount(loaded);
        if (loaded === imageUrls.length) {
          setImagesLoaded(true);
        }
      };
      img.onerror = () => {
        loaded++;
        setLoadedCount(loaded);
        if (loaded === imageUrls.length) {
          setImagesLoaded(true);
        }
      };
      imageElements.push(img);
    });

    return () => {
      imageElements.forEach(img => {
        img.onload = null;
        img.onerror = null;
      });
    };
  }, []);

  const handleStartJourney = () => {
    router.push('/about');
  };

  // Loading screen
  if (!imagesLoaded) {
    return (
      <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe7c7] to-[#fdf5e9] flex items-center justify-center overflow-hidden">
        <div className="text-center z-10">
          <div className="w-16 h-16 border-4 border-[#4a1a11] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-[#4a1a11] text-lg font-semibold" style={{ fontFamily: 'Playfair Display' }}>
            Loading your journey... {Math.round((loadedCount / 2) * 100)}%
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-gradient-to-br from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] overflow-x-clip">
      {/* Soft Layered Wave Patterns & Ambient Glows (matching reference without dark brown bottom band) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Warm radial spotlight behind right illustration */}
        <div className="absolute -top-12 right-[6%] h-[34rem] w-[34rem] rounded-full bg-[#fffaf0]/65 blur-3xl" />
        <div className="absolute bottom-8 left-[-6%] h-[28rem] w-[28rem] rounded-full bg-[#f6cf92]/45 blur-3xl" />

        {/* Flowing translucent cream & golden wave ribbons */}
        <svg
          viewBox="0 0 1440 760"
          className="absolute inset-0 h-full w-full"
          preserveAspectRatio="none"
        >
          <path
            d="M 0 120 C 320 40, 560 220, 960 110 C 1180 48, 1340 80, 1440 130 L 1440 760 L 0 760 Z"
            fill="#fff8ec"
            fillOpacity="0.34"
          />
          <path
            d="M 0 360 C 290 250, 620 430, 1020 270 C 1220 190, 1350 230, 1440 275 L 1440 760 L 0 760 Z"
            fill="#fdf5e9"
            fillOpacity="0.45"
          />
          <path
            d="M 0 650 C 340 580, 740 730, 1140 620 C 1280 582, 1380 595, 1440 625 L 1440 760 L 0 760 Z"
            fill="#fff8ec"
            fillOpacity="0.45"
          />
          <path
            d="M 0 682 C 350 618, 750 748, 1150 654 C 1290 622, 1385 636, 1440 662 L 1440 760 L 0 760 Z"
            fill="#fdf5e9"
          />
        </svg>

        {/* Subtle bottom-left-center lotus watermark */}
        <div className="absolute bottom-12 left-[26%] hidden md:block opacity-40">
          <svg viewBox="0 0 180 96" className="h-28 w-52">
            <path
              d="M90 8 C79 30, 76 54, 90 78 C104 54, 101 30, 90 8 Z"
              fill="#f3c582"
            />
            <path
              d="M62 20 C59 42, 66 63, 85 80 C82 56, 75 36, 62 20 Z"
              fill="#f3c582"
              fillOpacity="0.88"
            />
            <path
              d="M118 20 C105 36, 98 56, 95 80 C114 63, 121 42, 118 20 Z"
              fill="#f3c582"
              fillOpacity="0.88"
            />
            <path
              d="M36 38 C42 58, 57 73, 81 82 C69 61, 55 46, 36 38 Z"
              fill="#f3c582"
              fillOpacity="0.72"
            />
            <path
              d="M144 38 C125 46, 111 61, 99 82 C123 73, 138 58, 144 38 Z"
              fill="#f3c582"
              fillOpacity="0.72"
            />
          </svg>
        </div>

        {/* Gentle floating leaf accents around the right figure */}
        <svg viewBox="0 0 60 32" className="hidden lg:block absolute top-[54%] right-[44%] w-7 h-4 text-[#c98b49]/55 hero-leaf-1" fill="currentColor">
          <path d="M4 16 C18 2, 42 2, 56 16 C42 30, 18 30, 4 16 Z" />
        </svg>
        <svg viewBox="0 0 60 32" className="hidden lg:block absolute top-[44%] right-[40%] w-5 h-3 text-[#c98b49]/45 hero-leaf-2" fill="currentColor">
          <path d="M4 16 C18 2, 42 2, 56 16 C42 30, 18 30, 4 16 Z" />
        </svg>
        <svg viewBox="0 0 60 32" className="hidden lg:block absolute top-[32%] right-[6%] w-7 h-4 text-[#c98b49]/50 hero-leaf-3" fill="currentColor">
          <path d="M4 16 C18 2, 42 2, 56 16 C42 30, 18 30, 4 16 Z" />
        </svg>
        <svg viewBox="0 0 60 32" className="hidden lg:block absolute top-[62%] right-[8%] w-6 h-3.5 text-[#c98b49]/45 hero-leaf-4" fill="currentColor">
          <path d="M4 16 C18 2, 42 2, 56 16 C42 30, 18 30, 4 16 Z" />
        </svg>
      </div>

      <div className="container mx-auto px-5 sm:px-6 lg:px-12 min-h-[calc(100vh-90px)] flex items-center relative z-10">
        <div className="grid lg:grid-cols-2 gap-8 lg:gap-12 items-center w-full pt-4 pb-12 lg:py-20">
          {/* Left Side - Text Content */}
          <div className="space-y-5 lg:space-y-6 text-center lg:text-left">
            <h1
              className="text-4xl sm:text-5xl lg:text-6xl xl:text-7xl font-semibold text-[#4a1a11] leading-tight tracking-tight"
              style={{
                fontFamily: 'Playfair Display',
                animation: 'heroRiseIn 1.35s cubic-bezier(0.22, 1, 0.36, 1) both',
              }}
            >
              Begin Your Healing Journey with{' '}
              <span
                className="block italic font-bold text-[#4a1708] mt-1 text-5xl sm:text-6xl lg:text-7xl xl:text-8xl"
                style={{
                  animation: 'heroRiseIn 1.4s cubic-bezier(0.22, 1, 0.36, 1) 220ms both',
                }}
              >
                Celestials
              </span>
            </h1>

            {/* Centered Lotus Divider */}
            <div
              className="flex items-center gap-4 max-w-xs sm:max-w-md mx-auto lg:mx-0 pt-1"
              aria-hidden="true"
              style={{
                animation: 'heroRiseIn 1.3s cubic-bezier(0.22, 1, 0.36, 1) 380ms both',
              }}
            >
              <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/30" />
              <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0 text-[#cf985c]">
                <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
                <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
                <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
                <path d="M12 16 C15 24, 21 29, 29 32 C24 24, 19 19, 12 16 Z" fill="currentColor" fillOpacity="0.7" />
                <path d="M52 16 C45 19, 40 24, 35 32 C43 29, 49 24, 52 16 Z" fill="currentColor" fillOpacity="0.7" />
              </svg>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/30" />
            </div>

            <p
              className="text-base lg:text-lg text-[#4a1a11]/90 leading-relaxed max-w-xl mx-auto lg:mx-0"
              style={{
                animation: 'heroRiseIn 1.35s cubic-bezier(0.22, 1, 0.36, 1) 520ms both',
              }}
            >
              Reconnect with your true self through Reiki, Astrology, and Yoga.
              Experience the harmony of energy, stars, and body to find peace and balance
              in your life&apos;s journey.
            </p>

            <div
              className="pt-2 flex justify-center lg:justify-start"
              style={{
                animation: 'heroRiseIn 1.35s cubic-bezier(0.22, 1, 0.36, 1) 660ms both',
              }}
            >
              <button
                onClick={handleStartJourney}
                className="group relative overflow-hidden inline-flex items-center gap-3 px-8 py-3.5 lg:px-9 text-base lg:text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-[0_16px_32px_-6px_rgba(74,26,17,0.52),0_5px_0_0_rgba(235,193,138,0.92)] cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                <span>Start Your Journey</span>
                <ArrowRight className="h-4 w-4 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-x-1.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Right Side - Images with rotating mandala behind */}
          <div
            className="relative flex items-center justify-center"
            style={{ animation: 'heroFigureIn 1.55s cubic-bezier(0.22, 1, 0.36, 1) 260ms both' }}
          >
            <div className="relative w-full flex items-center justify-center">
              {/* Rotating Mandala Background - stays centered behind the girl and rotates in place */}
              <div className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center">
                <NextImage
                  src="/mandala.png"
                  alt="Mandala"
                  width={640}
                  height={640}
                  priority
                  className="hero-mandala-spin h-[320px] w-[320px] max-w-[88vw] max-h-[88vw] sm:h-[460px] sm:w-[460px] lg:h-[640px] lg:w-[640px] opacity-65 select-none"
                />
              </div>

              {/* Main Woman Image with subtle warm ambient shadow */}
              <div
                className="pointer-events-none absolute bottom-4 z-0 h-8 w-52 sm:h-10 sm:w-64 rounded-full bg-[#4a1a11]/20 blur-xl lg:w-80"
                aria-hidden="true"
              />
              <NextImage
                src="/women3.png"
                alt="Spiritual Healing"
                width={1024}
                height={1536}
                priority
                className="hero-figure-float relative z-10 w-auto h-[300px] sm:h-[410px] lg:h-[600px] max-w-full drop-shadow-[0_18px_28px_rgba(74,26,17,0.18)]"
              />
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        @keyframes heroRiseIn {
          from {
            opacity: 0;
            transform: translateY(24px);
            filter: blur(4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
            filter: blur(0);
          }
        }

        @keyframes heroFigureIn {
          from {
            opacity: 0;
            transform: translateY(18px) scale(0.96);
            filter: blur(4px);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
            filter: blur(0);
          }
        }

        @keyframes leafDriftA {
          0%, 100% {
            transform: rotate(-24deg) translateY(0px) translateX(0px);
          }
          50% {
            transform: rotate(-18deg) translateY(-10px) translateX(4px);
          }
        }

        @keyframes leafDriftB {
          0%, 100% {
            transform: rotate(18deg) translateY(0px) translateX(0px);
          }
          50% {
            transform: rotate(24deg) translateY(8px) translateX(-4px);
          }
        }

        @keyframes leafDriftC {
          0%, 100% {
            transform: rotate(32deg) translateY(0px) translateX(0px);
          }
          50% {
            transform: rotate(25deg) translateY(-12px) translateX(-4px);
          }
        }

        @keyframes leafDriftD {
          0%, 100% {
            transform: rotate(-15deg) translateY(0px) translateX(0px);
          }
          50% {
            transform: rotate(-9deg) translateY(9px) translateX(5px);
          }
        }

        .hero-leaf-1 {
          animation: leafDriftA 9.5s ease-in-out infinite;
        }
        .hero-leaf-2 {
          animation: leafDriftB 8.5s ease-in-out 0.8s infinite;
        }
        .hero-leaf-3 {
          animation: leafDriftC 11s ease-in-out 0.4s infinite;
        }
        .hero-leaf-4 {
          animation: leafDriftD 10s ease-in-out 1.2s infinite;
        }

        .hero-mandala-spin {
          animation: rotateSlow 60s linear infinite;
          will-change: transform;
        }

        .hero-figure-float {
          animation: gentleFloat 6.5s ease-in-out infinite;
          will-change: transform;
        }

        @keyframes rotateSlow {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        @keyframes gentleFloat {
          0%, 100% {
            transform: translateY(0px);
          }
          50% {
            transform: translateY(-14px);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .hero-leaf-1,
          .hero-leaf-2,
          .hero-leaf-3,
          .hero-leaf-4,
          .hero-mandala-spin,
          .hero-figure-float {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}