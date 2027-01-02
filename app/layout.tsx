import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Footer from './components/Footer';
 import Navbar from './components/navbar';
 import CookieNotice from './components/CookieNotice';
 import { AuthProvider } from '@/lib/AuthContext';
//  import DesktopCursor from "./components/DesktopCursor";

//  import MusicPlayer from "./components/MusicPlayer";

// Add celestial font variable
const celestialFont = {
  variable: "--font-celestial",
};

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Celestials Healing — Reiki, Astrology, Yoga & Meditation",
    template: "%s | Celestials Healing",
  },
  description:
    "Holistic spiritual wellness sanctuary offering Reiki healing and certification, Vedic Astrology consultations, Yoga & Meditation programs, and healing essentials.",
  icons: {
    icon: "/Logo (2).png", // path inside public/
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${celestialFont.variable} antialiased`}
      >
    <AuthProvider>
        <Navbar/>
        {/* <DesktopCursor /> */}
        {children}
        {/* <MusicPlayer /> */}
        <Footer/>
        <CookieNotice />
    </AuthProvider>
      </body>
    </html>
  );
}