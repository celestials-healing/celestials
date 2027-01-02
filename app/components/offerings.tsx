"use client"
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";
import WaveBackdrop from "./WaveBackdrop";
import Reveal from "./Reveal";


interface OfferingCardProps {
  title: string;
  description: string;
  href: string;
  isHighlighted: boolean;
}

const OfferingCard: React.FC<OfferingCardProps> = ({
  title,
  description,
  href,
  isHighlighted,
}) => {
  return (
    <Link
      href={href}
      className="group relative block h-full rounded-2xl focus:outline-none focus:ring-2 focus:ring-[#4A1A11] focus:ring-offset-2"
    >
      <div
        className={`h-full rounded-2xl p-8 transition-all duration-300 ease-in-out ${
          isHighlighted
            ? 'border-2 border-[#4a1a11]/60 bg-gradient-to-br from-[#f6cf92] via-[#fae0b6] to-[#fdf5e9] shadow-[0_12px_28px_-8px_rgba(74,26,17,0.22)]'
            : 'border border-[#4a1a11]/15 bg-[#fdf5e9]/90 backdrop-blur-sm shadow-[0_10px_24px_-8px_rgba(74,26,17,0.12)]'
        } group-hover:z-10 group-hover:shadow-[0_18px_36px_-10px_rgba(74,26,17,0.28)] group-hover:-translate-y-1.5`}
      >
        <h2
          className="text-2xl font-bold italic mb-3 text-[#4a1a11] transition-colors duration-300"
          style={{ fontFamily: 'Playfair Display' }}
        >
          {title}
        </h2>
        <div className="h-[2px] w-10 rounded-full bg-[#cf985c] mb-4" aria-hidden="true" />

        <p className="text-[#4a1a11]/90 leading-relaxed">{description}</p>
      </div>
    </Link>
  );
};

const cards = [
  {
    title: 'Celestials Academy',
    description:
      'Learn the ancient sciences of energy, astrology, and mindfulness through certified courses and guided mentorship.',
    href: '/courses',
    isHighlighted: true,
  },
  {
    title: 'Community',
    description:
      'Join a conscious circle of healers, learners, and seekers. Share, grow, and find support in a safe and soulful space.',
    href: '/about',
    isHighlighted: false,
  },
  {
    title: 'Corporate',
    description:
      'Bring balance to your workplace with our wellness programs — blending mindfulness, stress healing, and energy alignment.',
    href: '/ContactUs',
    isHighlighted: false,
  },
];


const products = [
  {
    name: "Reiki",
    description:
      "Rejuvenate your mind, body, and spirit with our professional Reiki healing sessions. Using ancient energy healing techniques, our certified practitioners channel positive energy to remove blockages, reduce stress, and promote emotional and physical well-being. Whether you're seeking relaxation, pain relief, or spiritual alignment, Reiki can help restore balance and harmony in your life.",
    imageSrc: "/reiki.jpg",
    route: "/courses",
  },
  {
    name: "Astrology",
    description:
      "Discover the secrets of your destiny with our expert Astrology and Palmistry services. Our experienced astrologers analyze planetary positions and cosmic influences to provide deep insights into your personality, career, relationships, and future possibilities. Meanwhile, our palmistry readings interpret the lines and mounts on your hand to reveal your strengths, challenges, and life path. Gain clarity and guidance to navigate life with confidence.",
    imageSrc: "/astro.jpg",
    route: "/Astrology",
  },
  {
    name: "Yoga Sessions",
    description:
      "Rejuvenate your mind, body, and soul with our calming yoga sessions. Guided by experienced instructors, each class blends breathing techniques, meditation, and asanas to enhance flexibility, balance, and inner peace. Whether you're a beginner or a seasoned practitioner, our yoga sessions are designed to reduce stress, improve overall well-being, and help you stay connected with your inner self.",
    imageSrc: "/yoga.jpg",
    route: "/Yoga",
  },
];

const Carousel = () => {
  const [activeIndex, setActiveIndex] = useState(0);
  const router = useRouter();

  const nextSlide = () => {
    setActiveIndex((prev) => (prev + 1) % products.length);
  };

  const prevSlide = () => {
    setActiveIndex((prev) => (prev - 1 + products.length) % products.length);
  };

  const handleExplore = () => {
    router.push(products[activeIndex].route);
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#fae3be] overflow-hidden pb-16 sm:pb-24">
      <WaveBackdrop variant="flowA" bottomColor="#fae3be" />
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Subtle mandala watermark on right */}
        <Image
          src="/mandala.png"
          alt=""
          width={460}
          height={460}
          className="hidden lg:block absolute top-28 -right-24 w-[460px] h-[460px] opacity-20 select-none pointer-events-none"
        />

        {/* Subtle lotus watermark bottom-right */}
        <div className="hidden md:block absolute bottom-16 right-10 opacity-45">
          <svg viewBox="0 0 180 96" className="h-20 w-36 text-[#cf985c]">
            <path d="M90 8 C79 30, 76 54, 90 78 C104 54, 101 30, 90 8 Z" fill="none" stroke="currentColor" strokeWidth="2.2" />
            <path d="M62 20 C59 42, 66 63, 85 80 C82 56, 75 36, 62 20 Z" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M118 20 C105 36, 98 56, 95 80 C114 63, 121 42, 118 20 Z" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M36 38 C42 58, 57 73, 81 82 C69 61, 55 46, 36 38 Z" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M144 38 C125 46, 111 61, 99 82 C123 73, 138 58, 144 38 Z" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </div>
      </div>

      <div className="flex flex-col w-full min-h-screen justify-center items-center px-5 py-14 md:px-10 md:py-16 relative z-10">
        <div className="w-full max-w-7xl mb-16">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {cards.map((card, index) => (
              <Reveal key={index} variant="fadeUp" delay={index * 110}>
                <OfferingCard
                  title={card.title}
                  description={card.description}
                  href={card.href}
                  isHighlighted={card.isHighlighted}
                />
              </Reveal>
            ))}
          </div>
        </div>

        <Reveal variant="fadeUp">
          {/* Centered Lotus Header Ornament */}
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

          <h2
            className="text-4xl sm:text-5xl md:text-6xl font-bold italic mb-3 text-[#4a1a11] text-center tracking-tight"
            style={{ fontFamily: 'Playfair Display' }}
          >
            Our Offerings
          </h2>

          <p className="mb-12 text-base md:text-lg italic text-[#4a1a11]/85 text-center max-w-3xl mx-auto">
            A wide range of services are provided to help you understand yourself better and make
            better decisions in life.
          </p>
        </Reveal>

        {/* Desktop Carousel */}
        <div className="hidden lg:grid lg:grid-cols-12 lg:gap-12 items-center w-full max-w-7xl">
          <Reveal variant="fadeLeft" className="lg:col-span-6 relative h-[500px] flex items-center justify-center">
            {/* Curved golden arc & botanical leaf sprig behind card stack */}
            <svg
              viewBox="0 0 240 320"
              className="pointer-events-none absolute left-2 top-6 h-80 w-56 text-[#cfa064]/65"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M 45 220 C 30 120, 95 40, 210 35"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path d="M 42 190 C 18 175, 16 152, 40 165 Z" fill="currentColor" fillOpacity="0.45" />
              <path d="M 38 162 C 12 145, 14 122, 39 138 Z" fill="currentColor" fillOpacity="0.5" />
              <path d="M 43 135 C 20 115, 24 92, 48 112 Z" fill="currentColor" fillOpacity="0.45" />
              <path d="M 55 110 C 35 88, 42 66, 63 88 Z" fill="currentColor" fillOpacity="0.4" />
            </svg>

            <div className="relative w-full h-full flex items-center justify-center">
              {products.map((product, i) => {
                const indexDiff = (i - activeIndex + products.length) % products.length;

                return (
                  <Image
                    key={i}
                    src={product.imageSrc}
                    alt={product.name}
                    width={350}
                    height={460}
                    onClick={() => setActiveIndex(i)}
                    className={`absolute object-cover object-center transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] rounded-2xl cursor-pointer
                      ${indexDiff === 0 ? "w-[350px] h-[460px] translate-x-12 z-30 brightness-100 border-2 border-[#f6cf92]/80 shadow-[0_22px_48px_-12px_rgba(74,26,17,0.34)]" : ""}
                      ${indexDiff === 1 ? "w-[310px] h-[410px] -translate-x-14 z-20 brightness-75 border border-[#f6cf92]/50 shadow-xl" : ""}
                      ${indexDiff === 2 ? "w-[275px] h-[365px] -translate-x-36 z-10 brightness-50 border border-[#f6cf92]/40 shadow-lg" : ""}
                      ${indexDiff > 2 ? "hidden" : ""}
                    `}
                  />
                );
              })}
            </div>
          </Reveal>

          <Reveal variant="fadeRight" delay={120} className="lg:col-span-6 pr-4 text-left flex flex-col justify-center">
            <h2
              className="text-5xl text-[#4a1a11] font-bold italic mb-3"
              style={{ fontFamily: 'Playfair Display' }}
            >
              {products[activeIndex].name}
            </h2>
            <div className="h-[3px] w-16 rounded-full bg-[#cf985c] mb-5" aria-hidden="true" />
            <p className="text-[#4a1a11]/90 mb-8 text-lg leading-relaxed max-w-xl">
              {products[activeIndex].description}
            </p>

            <button
              onClick={handleExplore}
              className="group inline-flex items-center gap-3 px-9 py-3.5 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_14px_28px_-6px_rgba(74,26,17,0.5),0_5px_0_0_rgba(235,193,138,0.9)] cursor-pointer w-fit"
              style={{ fontFamily: 'Playfair Display' }}
            >
              <span>Explore {products[activeIndex].name}</span>
              <svg className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </button>

            {/* Desktop Navigation Buttons */}
            <div className="mt-6 flex items-center space-x-3">
              <button
                type="button"
                onClick={prevSlide}
                aria-label="Previous offering"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#541b0c] text-white shadow-sm hover:bg-[#38150e] hover:scale-110 transition-all duration-200 cursor-pointer"
              >
                <FaChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={nextSlide}
                aria-label="Next offering"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#541b0c] text-white shadow-sm hover:bg-[#38150e] hover:scale-110 transition-all duration-200 cursor-pointer"
              >
                <FaChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </Reveal>
        </div>

        {/* Mobile & Tablet Layout */}
        <div className="lg:hidden w-full max-w-xl">
          <div className="relative mb-7 flex justify-center">
            <Image
              src={products[activeIndex].imageSrc}
              alt={products[activeIndex].name}
              width={340}
              height={420}
              className="w-full max-w-[340px] h-[420px] rounded-2xl border-2 border-[#f6cf92]/80 shadow-[0_18px_36px_-10px_rgba(74,26,17,0.28)] object-cover object-center"
            />
          </div>

          <div className="text-center px-2">
            <h2
              className="text-3xl md:text-4xl text-[#4a1a11] font-bold italic mb-2.5"
              style={{ fontFamily: 'Playfair Display' }}
            >
              {products[activeIndex].name}
            </h2>
            <div className="h-[3px] w-14 rounded-full bg-[#cf985c] mx-auto mb-4" aria-hidden="true" />
            <p className="text-[#4a1a11]/90 text-base md:text-lg leading-relaxed mb-7">
              {products[activeIndex].description}
            </p>

            <div className="flex flex-col items-center gap-5">
              <button
                onClick={handleExplore}
                className="group inline-flex items-center justify-center gap-3 px-9 py-3.5 text-base font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                <span>Explore {products[activeIndex].name}</span>
                <svg className="w-4 h-4 transform group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </button>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={prevSlide}
                  aria-label="Previous offering"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#541b0c] text-white shadow-sm hover:bg-[#38150e] hover:scale-110 transition-all duration-200 cursor-pointer"
                >
                  <FaChevronLeft className="h-3.5 w-3.5" />
                </button>
                <div className="flex space-x-2 px-2">
                  {products.map((_, index) => (
                    <button
                      key={index}
                      type="button"
                      aria-label={`View offering ${index + 1}`}
                      onClick={() => setActiveIndex(index)}
                      className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${
                        index === activeIndex
                          ? 'bg-[#541b0c] scale-125'
                          : 'bg-[#4a1a11]/30 hover:bg-[#4a1a11]/55'
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={nextSlide}
                  aria-label="Next offering"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-[#541b0c] text-white shadow-sm hover:bg-[#38150e] hover:scale-110 transition-all duration-200 cursor-pointer"
                >
                  <FaChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Carousel;