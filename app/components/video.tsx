"use client"
import { useState} from 'react';
import Head from 'next/head';
import Link from 'next/link';
import WaveBackdrop from './WaveBackdrop';
import Reveal from './Reveal';

// Video player component that supports YouTube and Google Drive links
const VideoPlayer = ({ videoUrl }: { videoUrl: string }) => {
  // Function to determine video type and extract ID
  const getVideoSource = () => {
    if (videoUrl.includes('youtube.com') || videoUrl.includes('youtu.be')) {
      // Extract YouTube video ID
      let videoId = '';
      if (videoUrl.includes('youtu.be/')) {
        videoId = videoUrl.split('youtu.be/')[1];
      } else if (videoUrl.includes('watch?v=')) {
        videoId = videoUrl.split('watch?v=')[1].split('&')[0];
      }
      return `https://www.youtube.com/embed/${videoId}`;
    } else if (videoUrl.includes('drive.google.com')) {
      // Convert Google Drive link to embed format
      if (videoUrl.includes('/view')) {
        const fileId = videoUrl.split('/d/')[1]?.split('/view')[0];
        if (fileId) {
          return `https://drive.google.com/file/d/${fileId}/preview`;
        }
      }
    }
    // Return original URL if not YouTube or Drive, or if parsing failed
    return videoUrl;
  };

  return (
    <div className="relative w-full h-full bg-gradient-to-br from-[#541b0c] via-[#4a1708] to-[#38150e] rounded-2xl overflow-hidden border border-[#f6cf92]/40">
      {videoUrl ? (
        <iframe
          src={getVideoSource()}
          className="absolute w-full h-full"
          title="Video Player"
          frameBorder="0"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <div className="flex items-center justify-center w-full h-full">
          <button className="rounded-full bg-[#fdf5e9] border border-[#f6cf92] p-4 flex items-center justify-center shadow-lg">
            <svg 
              xmlns="http://www.w3.org/2000/svg" 
              className="h-8 w-8 text-[#541b0c]" 
              viewBox="0 0 20 20" 
              fill="currentColor"
            >
              <path 
                fillRule="evenodd" 
                d="M10 18a8 8 0 100-16 8 8 0 000 16zM9.555 7.168A1 1 0 008 8v4a1 1 0 001.555.832l3-2a1 1 0 000-1.664l-3-2z" 
                clipRule="evenodd" 
              />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
};

export default function WellnessLandingPage() {
  // You can replace this URL with your YouTube or Google Drive video link
  const [videoUrl] = useState<string>('');
  
  return (
    <div className="relative bg-gradient-to-b from-[#fdf5e9] via-[#fbe8cb] to-[#f6cf92] pt-4 pb-24 sm:pb-28 overflow-hidden">
      <Head>
        <title>Inner Peace Journey</title>
        <meta name="description" content="Find your path to inner peace" />
        <link rel="icon" href="/favicon.ico" />
      </Head>
      <WaveBackdrop variant="flowA" bottomColor="#f6cf92" />
      <main className="relative z-10">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 lg:px-8 py-16 md:py-20">
          <div className="lg:flex lg:items-center lg:justify-between gap-12">
            {/* Left side - Heading and text */}
            <Reveal variant="fadeLeft" className="lg:w-1/2 mb-10 lg:mb-0 text-center lg:text-left">
              <h1 className="text-4xl sm:text-5xl font-bold italic text-[#4a1a11] mb-5 leading-tight" style={{ fontFamily: 'Playfair Display' }}>
                Embrace Your Journey to Inner Peace
              </h1>
              <p className="text-base sm:text-lg mb-8 text-[#4a1a11]/90 leading-relaxed">
                Welcome to a sanctuary of spirituality and devotion. Here, you can explore 
                paths to tranquility through our offerings in Reiki, astrology, tarot, and 
                yoga.
              </p>
              <div className="flex flex-wrap justify-center lg:justify-start gap-4">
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
            </Reveal>
            
            {/* Right side - Video */}
            <Reveal variant="fadeRight" delay={140} className="lg:w-1/2">
              <div className="relative w-full pb-[56.25%] rounded-2xl p-1.5 bg-[#f6cf92]/35 border border-[#4a1a11]/15 shadow-[0_18px_36px_-10px_rgba(74,26,17,0.22)]">
                <div className="absolute inset-0">
                  <VideoPlayer videoUrl={videoUrl} />
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </main>
    </div>
  );
}