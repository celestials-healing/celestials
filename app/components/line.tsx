'use client'

export default function ScrollingStrip() {
  const text = " Reconnect with your true self through Reiki, Astrology, and Yoga. Discover how the flow of energy, the wisdom of the stars, and the stillness of the body unite to bring peace, clarity, and transformation. This is more than a practice & it's a journey back to balance and inner radiance. ";
  
  return (
    <div className="relative w-full bg-[#fae3be] py-5 overflow-hidden border-y border-[#cf985c]/30">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(253,245,233,0.65)_0%,rgba(250,227,190,0)_74%)]"
        aria-hidden="true"
      />
      
      {/* Scrolling content */}
      <div className="relative z-10 flex whitespace-nowrap animate-scroll">
        {/* Repeat text multiple times for seamless loop */}
        <span className="text-[#4a1a11] text-base md:text-lg font-semibold italic px-8" style={{ fontFamily: 'Playfair Display' }}>
          ✦ {text}
        </span>
        <span className="text-[#4a1a11] text-base md:text-lg font-semibold italic px-8" style={{ fontFamily: 'Playfair Display' }}>
          ✦ {text}
        </span>
        <span className="text-[#4a1a11] text-base md:text-lg font-semibold italic px-8" style={{ fontFamily: 'Playfair Display' }}>
          ✦ {text}
        </span>
        <span className="text-[#4a1a11] text-base md:text-lg font-semibold italic px-8" style={{ fontFamily: 'Playfair Display' }}>
          ✦ {text}
        </span>
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[#cf985c]/60 to-transparent" />

      <style jsx>{`
        @keyframes scroll {
          0% {
            transform: translateX(0);
          }
          100% {
            transform: translateX(-50%);
          }
        }

        .animate-scroll {
          animation: scroll 40s linear infinite;
        }

        .animate-scroll:hover {
          animation-play-state: paused;
        }

        @keyframes pulse {
          0%, 100% {
            opacity: 0.2;
            transform: scale(1);
          }
          50% {
            opacity: 0.3;
            transform: scale(1.1);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-scroll {
            animation: none !important;
            transform: none !important;
          }
        }
      `}</style>
    </div>
  );
}