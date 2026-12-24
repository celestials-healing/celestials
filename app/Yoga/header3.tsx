// app/page.tsx
import Image from 'next/image';
import { Inter } from 'next/font/google';
import WaveBackdrop from '../components/WaveBackdrop';

// Initialize the font
const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'Find Your Balance: Embrace the Practice of Yoga',
  description:
    'Yoga harmonizes body, mind, and spirit through movement, breath, and mindfulness, guiding you toward inner peace and vitality.',
};

export default function header3() {
  return (
    <div className="relative min-h-screen bg-gradient-to-br from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-20 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#fdf5e9" />
      <div className={`relative z-10 w-full min-h-screen ${inter.className}`}>
        <main className="flex flex-col lg:flex-row items-center justify-between px-5 py-12 md:px-16 max-w-7xl mx-auto text-[#4a1a11] gap-10">
          
          {/* Left Content */}
          <div className="w-full lg:w-3/5 pr-0 lg:pr-12 text-center lg:text-left animate-celestial-fade-left">
            <h1
              className="font-celestial text-4xl sm:text-5xl lg:text-6xl font-bold italic text-[#4a1a11] mb-5 leading-tight tracking-tight"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Find Your Balance: The Journey of Yoga
            </h1>

            {/* Lotus Ornament Divider */}
            <div className="flex items-center gap-4 max-w-xs sm:max-w-md mx-auto lg:mx-0 mb-6" aria-hidden="true">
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

            <p className="text-base sm:text-lg mb-6 text-[#4a1a11]/90 leading-relaxed">
              Yoga is an ancient practice that unites movement, breath, and awareness to create harmony between body, mind, and spirit. Rooted in thousands of years of tradition, yoga is both a physical discipline and a path to inner peace.
            </p>

            <p className="text-base sm:text-lg mb-6 text-[#4a1a11]/90 leading-relaxed">
              Through postures (asanas), mindful breathing (pranayama), and meditation, yoga strengthens the body, calms the mind, and nurtures emotional well-being. It encourages presence in the moment and deepens the connection to your inner self.
            </p>

            <p className="text-base sm:text-lg text-[#4a1a11]/90 leading-relaxed">
              Whether you seek flexibility, strength, stress relief, or spiritual growth, yoga offers a timeless path to balance and self-discovery for people of all ages and abilities.
            </p>
          </div>

          {/* Right Image */}
          <div className="w-full lg:w-2/5 relative flex justify-center animate-celestial-fade-right">
            <div className="animate-celestial-float gradient-border-wrapper aspect-[4/5] w-[280px] sm:w-[360px] lg:w-[400px] max-w-full mx-auto rounded-full p-1 shadow-[0_20px_44px_-12px_rgba(74,26,17,0.28)]">
              <div className="relative w-full h-full rounded-full overflow-hidden">
                <Image
                  src="/yoga.jpg"
                  alt="Person practicing yoga in a peaceful natural setting at sunrise"
                  fill
                  className="rounded-full object-cover"
                  priority
                />
              </div>
            </div>
          </div>

        </main>
      </div>
    </div>
  );
}
