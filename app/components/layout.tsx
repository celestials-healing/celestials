// app/page.tsx
import Image from 'next/image';
import { Inter } from 'next/font/google';
import Link from 'next/link';
import WaveBackdrop from './WaveBackdrop';
import Reveal from './Reveal';

// Initialize the font
const inter = Inter({ subsets: ['latin'] });



export default function Layout() {
  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#fbe8cb] pt-4 pb-24 sm:pb-28 overflow-hidden">
    <WaveBackdrop variant="flowA" bottomColor="#fbe8cb" />
    <div className={`relative z-10 w-full min-h-screen ${inter.className} px-4 py-12 md:px-8 lg:px-16`}>
      {/* Hero Section */}
      <Reveal variant="fadeUp">
        <section className="max-w-6xl mx-auto text-center mb-14 text-[#4a1a11]">
          <p className="text-sm uppercase tracking-[0.2em] font-semibold mb-2 text-[#cf985c]">Empower</p>
          <h1 className="font-celestial text-4xl sm:text-5xl md:text-6xl font-bold italic mb-5 text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
            Transform Your Journey with Our Offerings
          </h1>
          <p className="text-base sm:text-lg max-w-3xl mx-auto mb-6 text-[#4a1a11]/90 leading-relaxed">
            Unlock your potential with our comprehensive online courses. 
            Designed for all levels, our platform ensures a fulfilling learning experience.
          </p>
        </section>
      </Reveal>

      {/* Three Column Features */}
      <section className="max-w-6xl mx-auto mb-14">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
          {/* Column 1 */}
          <Reveal variant="fadeUp" delay={0}>
            <div className="flex flex-col items-center rounded-2xl border border-[#4a1a11]/12 bg-[#fdf5e9]/90 p-5 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 h-full">
              <div className="w-full h-60 relative mb-5 rounded-xl overflow-hidden">
                <Image
                  src="/image1.jpg"
                  alt="Hand with chakra crystals"
                  fill
                  style={{ objectFit: 'cover' }}
                />
              </div>
              <h2 className="font-celestial text-xl sm:text-2xl font-bold mb-3 text-center text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Learn from Seasoned Professionals
              </h2>
              <p className="text-center text-sm sm:text-base text-[#4a1a11]/85 leading-relaxed">
                Our instructors bring years of experience and wisdom.
              </p>
            </div>
          </Reveal>

          {/* Column 2 */}
          <Reveal variant="fadeUp" delay={120}>
            <div className="flex flex-col items-center rounded-2xl border border-[#4a1a11]/12 bg-[#fdf5e9]/90 p-5 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 h-full">
              <div className="w-full h-60 relative mb-5 rounded-xl overflow-hidden">
                <Image
                  src="/image2.jpg"
                  alt="Reiki healing session"
                  fill
                  style={{ objectFit: 'cover' }}
                />
              </div>
              <h2 className="font-celestial text-xl sm:text-2xl font-bold mb-3 text-center text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Engage with Our Interactive Learning Tools
              </h2>
              <p className="text-center text-sm sm:text-base text-[#4a1a11]/85 leading-relaxed">
                Experience a dynamic platform that enhances your learning.
              </p>
            </div>
          </Reveal>

          {/* Column 3 */}
          <Reveal variant="fadeUp" delay={240}>
            <div className="flex flex-col items-center rounded-2xl border border-[#4a1a11]/12 bg-[#fdf5e9]/90 p-5 shadow-md hover:shadow-xl transition-all duration-300 hover:-translate-y-1 h-full">
              <div className="w-full h-60 relative mb-5 rounded-xl overflow-hidden">
                <Image
                  src="/image3.jpg"
                  alt="Meditation space with amethyst, candle and Buddha statue"
                  fill
                  style={{ objectFit: 'cover' }}
                />
              </div>
              <h2 className="font-celestial text-xl sm:text-2xl font-bold mb-3 text-center text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Start Your Journey Today
              </h2>
              <p className="text-center text-sm sm:text-base text-[#4a1a11]/85 leading-relaxed">
                Join our community and embrace the healing arts.
              </p>
            </div>
          </Reveal>
        </div>
      </section>

      {/* CTA Section */}
      <Reveal variant="fadeUp" delay={200}>
        <section className="max-w-6xl mx-auto flex flex-col items-center">
          <div className="flex flex-wrap justify-center gap-4">
            <Link
              href="/Register"
              className="inline-flex items-center px-8 py-3 font-semibold italic bg-gradient-to-r from-[#541b0c] to-[#3d1308] text-white rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.4),0_3px_0_0_rgba(235,193,138,0.8)] hover:-translate-y-0.5 transition-all"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Register
            </Link>
            <Link
              href="/about"
              className="inline-flex items-center gap-2 px-7 py-3 font-semibold text-[#4a1a11] border border-[#4a1a11]/30 bg-[#fdf5e9]/85 rounded-full hover:bg-[#fdf5e9] hover:-translate-y-0.5 transition-all"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Explore
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4">
                <path d="M5 12h14"></path>
                <path d="M12 5l7 7-7 7"></path>
              </svg>
            </Link>
          </div>
        </section>
      </Reveal>
    </div>
    </div>
  );
}