"use client"
// import { useState} from 'react';
import { Play } from 'lucide-react';
import WaveBackdrop from './WaveBackdrop';
import Reveal from './Reveal';

// Video player component that supports YouTube and Google Drive links
const VideoPlayer = ({ videoUrl }: { videoUrl: string }) => {
  const getVideoSource = () => {
    if (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')) {
      let videoId = '';
      if (videoUrl.includes('youtu.be/')) {
        videoId = videoUrl.split('youtu.be/')[1];
      } else if (videoUrl.includes('watch?v=')) {
        videoId = videoUrl.split('watch?v=')[1].split('&')[0];
      }
      return `https://www.youtube.com/embed/${videoId}`;
    } else if (videoUrl.includes('drive.google.com')) {
      if (videoUrl.includes('/view')) {
        const fileId = videoUrl.split('/d/')[1]?.split('/view')[0];
        if (fileId) {
          return `https://drive.google.com/file/d/${fileId}/preview`;
        }
      }
    }
    return videoUrl;
  };

  return (
    <div className="w-full h-full bg-gradient-to-br from-[#541b0c] via-[#4a1708] to-[#38150e] rounded-3xl overflow-hidden border-2 border-[#f6cf92]/45 shadow-[0_20px_48px_-12px_rgba(74,26,17,0.35)]">
      {videoUrl ? (
        <iframe
          src={getVideoSource()}
          className="w-full h-full"
          title="Video Player"
          frameBorder="0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <div className="flex items-center justify-center w-full h-full">
          <div className="flex flex-col items-center gap-4">
            <div className="w-20 h-20 rounded-full bg-[#fdf5e9] flex items-center justify-center shadow-lg border border-[#f6cf92]">
              <Play className="text-[#541b0c] w-9 h-9 fill-[#541b0c] ml-1" />
            </div>
            <p className="text-[#fdf5e9]/85 text-lg italic" style={{ fontFamily: 'Playfair Display' }}>
              Video will appear here
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default function WellnessLandingPage() {
  // const [videoUrl] = useState<string>('');
  // const [scrollProgress, setScrollProgress] = useState(0);

  // // Track scroll for mandala animation - continues from offerings section
  // useEffect(() => {
  //   const handleScroll = () => {
  //     const scrollPosition = window.scrollY;
  //     const windowHeight = window.innerHeight;
  //     // Track from offerings section (2vh) through video section (3-4vh)
  //     const sectionStart = windowHeight * 2.5;
  //     const sectionLength = windowHeight * 1.5;
  //     const progress = Math.max(0, Math.min((scrollPosition - sectionStart) / sectionLength, 1));
  //     setScrollProgress(progress);
  //   };

  //   window.addEventListener('scroll', handleScroll);
  //   handleScroll(); // Initial calculation
  //   return () => window.removeEventListener('scroll', handleScroll);
  // }, []);



  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#fbe8cb] pt-16 pb-28 sm:pb-32 px-6 overflow-hidden">
      <WaveBackdrop variant="flowA" bottomColor="#fbe8cb" />
      <div className="max-w-7xl mx-auto relative z-10">
        <Reveal variant="fadeUp">
          {/* Centered Lotus Divider */}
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

          {/* Text Section */}
          <div className="text-center mb-14">
            <h1
              className="text-4xl sm:text-5xl lg:text-6xl font-bold italic text-[#4a1a11] mb-5 tracking-tight"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Embrace Your Journey to Inner Peace
            </h1>
            <p className="text-base sm:text-lg lg:text-xl text-[#4a1a11]/90 max-w-3xl mx-auto leading-relaxed">
              Welcome to a sanctuary of spirituality and devotion. Here, you can explore 
              paths to tranquility through our offerings in Reiki, astrology, tarot, and 
              yoga.
            </p>
          </div>
        </Reveal>

        {/* Video Section */}
        <Reveal variant="scaleIn" delay={140} className="w-full max-w-5xl mx-auto">
          <div className="aspect-video rounded-3xl p-2 bg-[#f6cf92]/35 border border-[#4a1a11]/15 shadow-[0_18px_40px_-10px_rgba(74,26,17,0.2)]">
            <VideoPlayer videoUrl={"https://youtu.be/BrACkUh7sA0"} />
          </div>
        </Reveal>
      </div>
    </div>
  );
}