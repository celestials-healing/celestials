// app/page.tsx
import Image from 'next/image';
import Link from 'next/link';
import { Inter } from 'next/font/google';
import WaveBackdrop from './WaveBackdrop';

// Initialize the font
const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'Transform Your Life: Discover the Healing Power of Reiki Certification',
  description: 'Reiki certification empowers you to harness healing energy for personal and professional growth.',
};

export default function Header3() {
  return (
    <div className="relative min-h-screen bg-gradient-to-br from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-20 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#fdf5e9" />
      <div className={`relative z-10 w-full min-h-screen ${inter.className}`}>
        <main className="flex flex-col lg:flex-row items-center justify-between text-[#4a1a11] max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-12 lg:py-16 gap-10">

          {/* Left Content */}
          <div className="w-full lg:w-1/2 text-center lg:text-left animate-celestial-fade-left">
            <h1
              className="text-4xl sm:text-5xl lg:text-6xl font-bold text-[#4a1a11] leading-tight tracking-tight"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Reiki – The Gift of{' '}
              <span className="italic text-[#541b0c]">
                Presence
              </span>
            </h1>

            {/* Lotus Ornament Divider */}
            <div className="flex items-center gap-4 max-w-xs sm:max-w-md mx-auto lg:mx-0 my-5" aria-hidden="true">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
              <svg viewBox="0 0 64 36" className="h-6 w-11 shrink-0 text-[#cf985c]">
                <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
                <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
                <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
                <path d="M12 16 C15 24, 21 29, 29 32 C24 24, 19 19, 12 16 Z" fill="currentColor" fillOpacity="0.7" />
                <path d="M52 16 C45 19, 40 24, 35 32 C43 29, 49 24, 52 16 Z" fill="currentColor" fillOpacity="0.7" />
              </svg>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
            </div>

            <p className="text-base sm:text-lg lg:text-xl text-[#4a1a11]/90 leading-relaxed max-w-2xl mx-auto lg:mx-0">
              Wherever you are, soft light surrounds you. Offering space to breathe, to heal &amp; to simply be held gently in caring hands.
            </p>
             <div className="flex flex-col sm:flex-row justify-center lg:justify-start gap-4 pt-7">
              <Link
                href="#reiki-services"
                className="inline-flex items-center justify-center px-8 py-3.5 text-base sm:text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.42),0_3px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 hover:-translate-y-0.5 cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                Feel it Today
              </Link>
              
              <Link
                href="/ContactUs"
                className="inline-flex items-center justify-center px-8 py-3.5 text-base sm:text-lg font-semibold text-[#4a1a11] bg-[#fdf5e9]/90 hover:bg-[#fdf5e9] border border-[#4a1a11]/30 rounded-full shadow-md transition-all duration-300 hover:-translate-y-0.5 cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                Get Yourself Healed Today
              </Link>
            </div>
          </div>

          {/* Right Image */}
          <div className="w-full lg:w-1/2 flex justify-center animate-celestial-fade-right">
            <div className="w-full max-w-[340px] sm:max-w-[380px] lg:max-w-[420px] rounded-3xl overflow-hidden border-2 border-[#f6cf92]/75 shadow-[0_22px_48px_-12px_rgba(74,26,17,0.28)] transition-transform duration-500 hover:-translate-y-1">
              <Image
                src="/image(1).jpg"
                alt="Reiki healing session with singing bowl"
                width={5333}
                height={8000}
                className="w-full h-auto block"
                priority
              />
            </div>
          </div>

        </main>
      </div>
    </div>
  );
}
