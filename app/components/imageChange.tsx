'use client'
import { useState, useEffect } from 'react';
import Image from 'next/image';
import WaveBackdrop from './WaveBackdrop';
import Reveal from './Reveal';

export default function WhyCelestialsSection() {
 const [activeIndex, setActiveIndex] = useState<number>(0);
const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);


  const features = [
    {
      title: 'We Understand',
      description: "At Celestial, we don't just track your stress — we understand it. Our approach blends ancient wisdom with empathy, helping you heal deeply and meaningfully.",
      image: '/about.jpeg'
    },
    {
      title: 'Expertise',
      description: 'Every session is led by trained Reiki masters, Yoga instructors, and Astrology professionals who truly know their craft — not influencers.',
      image: 'https://images.unsplash.com/photo-1506126613408-eca07ce68773?w=800&q=80'
    },
    {
      title: 'Science Meets Soul',
      description: 'We track your mood, sleep, and energy to guide you with personalized practices rooted in traditional healing — where modern science meets timeless wisdom.',
      image: '/image(1).jpg'
    },
    {
      title: 'Your Journey, Your Plan',
      description: 'No generic plans. Every step is personalized based on your emotions, energy, and stars — because your healing journey should be uniquely yours.',
      image: '/yoga.jpg'
    },
    {
      title: 'A Safe Space to Be You',
      description: 'No judgment. No pressure. Celestials is your space to pause, breathe, and start feeling like yourself again.',
      image: '/image.png'
    }
  ];

  useEffect(() => {
    if (hoveredIndex === null) {
      const interval = setInterval(() => {
        setActiveIndex((prev) => (prev + 1) % features.length);
      }, 4000);
      return () => clearInterval(interval);
    }
  }, [hoveredIndex, features.length]);

  const currentImage = hoveredIndex !== null ? hoveredIndex : activeIndex;

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#f6cf92] pt-16 md:pt-24 pb-28 sm:pb-32 overflow-hidden">
      <WaveBackdrop variant="flowA" bottomColor="#f6cf92" />

      <div className="container mx-auto px-4 sm:px-6 lg:px-12 relative z-10">
        <Reveal variant="fadeUp">
          {/* Centered Lotus Ornament */}
          <div className="flex items-center justify-center gap-4 w-full max-w-md mx-auto mb-3" aria-hidden="true">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
            <svg viewBox="0 0 64 36" className="h-7 w-12 shrink-0 text-[#cf985c]">
              <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
              <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
              <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
              <path d="M12 16 C15 24, 21 29, 29 32 C24 24, 19 19, 12 16 Z" fill="currentColor" fillOpacity="0.7" />
              <path d="M52 16 C45 19, 40 24, 35 32 C43 29, 49 24, 52 16 Z" fill="currentColor" fillOpacity="0.7" />
            </svg>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
          </div>

          {/* Header */}
          <div className="text-center mb-10 md:mb-16">
            <h2 
              className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[#4a1a11] mb-4 md:mb-5 px-4 tracking-tight"
              style={{ fontFamily: 'Playfair Display, serif' }}
            >
              Why <span className="italic text-[#541b0c]">Celestials?</span>
            </h2>
            <p className="text-base sm:text-lg lg:text-xl text-[#4a1a11]/90 max-w-3xl mx-auto leading-relaxed px-4">
              Our holistic programs and mindful practices drive transformation within your spiritual journey, 
              creating a meaningful impact for your life path.
            </p>
          </div>
        </Reveal>

        {/* Mobile Layout - Stacked Cards with Images */}
        <div className="lg:hidden space-y-6 max-w-lg mx-auto">
          {features.map((feature, index) => (
            <div
              key={index}
              onClick={() => setActiveIndex(index)}
              className={`relative rounded-2xl overflow-hidden cursor-pointer transition-all duration-500 transform ${
                activeIndex === index
                  ? 'shadow-2xl scale-105'
                  : 'shadow-lg'
              }`}
              style={{
                animation: `fadeInUp ${0.5 + index * 0.1}s ease-out both`
              }}
            >
              {/* Image Background */}
              <div className="relative h-48 sm:h-56 overflow-hidden">
                <Image
                  src={feature.image}
                  alt={feature.title}
                  fill
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  className="object-cover transition-transform duration-700"
                  style={{
                    transform: activeIndex === index ? 'scale(1.1)' : 'scale(1)'
                  }}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#32120b] via-[#32120b]/70 to-transparent" />
              </div>

              {/* Content Overlay */}
              <div className="absolute bottom-0 left-0 right-0 p-5 sm:p-6">
                <div className="flex items-start justify-between mb-2">
                  <h3 
                    className="text-xl sm:text-2xl font-bold text-[#f6cf92]"
                    style={{ fontFamily: 'Playfair Display, serif' }}
                  >
                    {feature.title}
                  </h3>
                  <div className={`w-2 h-2 rounded-full bg-[#f6cf92] transition-opacity duration-300 ${
                    activeIndex === index ? 'opacity-100' : 'opacity-0'
                  }`} />
                </div>
                <p className="text-sm sm:text-base text-white/90 leading-relaxed">
                  {feature.description}
                </p>
              </div>

              {/* Active Indicator Bar */}
              <div 
                className={`absolute top-0 left-0 right-0 h-1 bg-[#f6cf92] transition-all duration-500 ${
                  activeIndex === index ? 'opacity-100' : 'opacity-0'
                }`}
              />
            </div>
          ))}

          {/* Mobile Progress Dots */}
          <div className="flex justify-center gap-2 pt-4">
            {features.map((_, index) => (
              <button
                key={index}
                onClick={() => setActiveIndex(index)}
                className={`transition-all duration-500 rounded-full ${
                  activeIndex === index
                    ? 'w-8 h-2 bg-[#541b0c]'
                    : 'w-2 h-2 bg-[#4a1a11]/30'
                }`}
                aria-label={`Go to ${features[index].title}`}
              />
            ))}
          </div>
        </div>

        {/* Desktop Layout - Original Two Column */}
        <div className="hidden lg:grid lg:grid-cols-2 gap-12 items-center max-w-7xl mx-auto">
          {/* Left Side - Image Container */}
          <Reveal variant="fadeLeft" className="relative h-[620px] lg:h-[700px]">
            <div className="relative w-full h-full rounded-3xl overflow-hidden border-2 border-[#f6cf92]/75 shadow-[0_22px_48px_-12px_rgba(74,26,17,0.28)]">
              {features.map((feature, index) => (
                <div
                  key={index}
                  className={`absolute inset-0 transition-all duration-[1300ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    currentImage === index
                      ? 'opacity-100 scale-100'
                      : 'opacity-0 scale-105'
                  }`}
                >
                  <Image
                    src={feature.image}
                    alt={feature.title}
                    fill
                    sizes="50vw"
                    className="object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#4a1a11]/25 to-transparent" />
                </div>
              ))}
              
              <div 
                className="imagechange-glow-spin absolute -bottom-10 -right-10 w-32 h-32 opacity-20"
              >
                <div className="w-full h-full bg-[#f6cf92] rounded-full blur-xl" />
              </div>
            </div>
          </Reveal>

          {/* Right Side - Feature Cards */}
          <Reveal variant="fadeRight" delay={120} className="space-y-3.5 max-w-[650px]">
            {features.map((feature, index) => (
              <div
                key={index}
                onMouseEnter={() => setHoveredIndex(index)}
                onMouseLeave={() => setHoveredIndex(null)}
                className={`relative p-5 rounded-2xl cursor-pointer transition-all duration-500 transform ${
                  (hoveredIndex === index || (hoveredIndex === null && activeIndex === index))
                    ? 'bg-gradient-to-r from-[#541b0c] to-[#3d1308] shadow-[0_16px_34px_-10px_rgba(74,26,17,0.4)] -translate-x-2 border border-[#f6cf92]/40'
                    : 'bg-[#fdf5e9]/90 backdrop-blur-sm border border-[#4a1a11]/12 shadow-md hover:shadow-lg'
                }`}
                style={{
                  animation: `fadeInUp ${0.5 + index * 0.2}s ease-out both`
                }}
              >
                <h3 
                  className={`text-lg font-bold mb-2 transition-colors duration-500 ${
                    (hoveredIndex === index || (hoveredIndex === null && activeIndex === index))
                      ? 'text-[#f6cf92]'
                      : 'text-[#4a1a11]'
                  }`}
                  style={{ fontFamily: 'Playfair Display, serif' }}
                >
                  {feature.title}
                </h3>
                
                <p 
                  className={`text-sm leading-relaxed transition-colors duration-500 ${
                    (hoveredIndex === index || (hoveredIndex === null && activeIndex === index))
                      ? 'text-[#fdf5e9]/90'
                      : 'text-[#4a1a11]/85'
                  }`}
                >
                  {feature.description}
                </p>

                <div 
                  className={`absolute top-6 right-6 w-2.5 h-2.5 rounded-full transition-all duration-500 ${
                    (hoveredIndex === index || (hoveredIndex === null && activeIndex === index))
                      ? 'bg-[#f6cf92] scale-100'
                      : 'bg-[#4a1a11]/20 scale-0'
                  }`}
                />
              </div>
            ))}
          </Reveal>
        </div>
      </div>

      <style jsx>{`
        @keyframes fadeIn {
          from {
            opacity: 0;
            transform: translateY(-20px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes fadeInUp {
          from {
            opacity: 0;
            transform: translateY(30px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes rotateSlow {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        .animate-fadeIn {
          animation: fadeIn 1s ease-out both;
        }

        .imagechange-glow-spin {
          animation: rotateSlow 40s linear infinite;
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-fadeIn,
          .imagechange-glow-spin {
            animation: none !important;
            transform: none !important;
          }
        }
      `}</style>
    </div>
  );
}