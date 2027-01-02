'use client'
import { useRouter } from 'next/navigation';
import { ArrowLeft, Mail, Phone, Shield, Eye, Users, Lock, Cookie, UserCheck, RefreshCw, MessageCircle } from 'lucide-react';
import WaveBackdrop from '../components/WaveBackdrop';

export default function PrivacyPolicy() {
  const router = useRouter();

  const handleGoBack = () => {
    router.back();
  };

  const handleGoHome = () => {
    router.push('/');
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-16 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />
      {/* Header */}
      <div className="relative z-10 pt-8 pb-4">
        <div className="container mx-auto px-6">
          <button
            type="button"
            onClick={handleGoBack}
            className="inline-flex items-center mb-6 px-4 py-2 text-[#4a1a11] hover:text-[#32120b] font-medium transition-colors duration-300 cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5 mr-2" />
            Back
          </button>

          <div className="text-center">
            <h1 
              className="text-4xl md:text-5xl lg:text-6xl font-bold italic text-[#4a1a11] mb-4 fade-in-up"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Privacy Policy
            </h1>
            <div className="flex items-center justify-center gap-4 max-w-xs mx-auto mb-5 fade-in-up" aria-hidden="true">
              <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
              <svg viewBox="0 0 64 36" className="h-6 w-11 shrink-0 text-[#cf985c]">
                <path d="M32 3 C28 12, 27 21, 32 30 C37 21, 36 12, 32 3 Z" fill="currentColor" />
                <path d="M21 8 C20 17, 23 25, 30 31 C29 22, 26 14, 21 8 Z" fill="currentColor" fillOpacity="0.85" />
                <path d="M43 8 C38 14, 35 22, 34 31 C41 25, 44 17, 43 8 Z" fill="currentColor" fillOpacity="0.85" />
              </svg>
              <span className="h-px flex-1 bg-gradient-to-l from-transparent via-[#4a1a11]/25 to-[#4a1a11]/35" />
            </div>
            <p className="text-base sm:text-lg md:text-xl text-[#4a1a11]/90 max-w-3xl mx-auto fade-in-up" style={{ animationDelay: '0.4s' }}>
              Your privacy is important to us. Learn how we protect and handle your personal information.
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="relative z-10 pb-16">
        <div className="container mx-auto px-5 sm:px-6 max-w-4xl">
          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/15 rounded-3xl shadow-[0_20px_48px_-12px_rgba(74,26,17,0.2)] p-7 sm:p-10 md:p-12 fade-in-up" style={{ animationDelay: '0.6s' }}>
            
            {/* Effective Date */}
            <div className="mb-8 p-4 bg-[#f6cf92]/30 rounded-2xl border-l-4 border-[#541b0c]">
              <p className="text-sm text-[#4a1a11] font-semibold">
                <strong>Effective Date:</strong> January 1, 2027
              </p>
            </div>

            {/* Introduction */}
            <div className="mb-10">
              <p className="text-lg leading-relaxed text-[#4A1A11]">
                At <strong>Celestials Healing</strong>, we value your privacy and are committed to protecting your personal information.
                This Privacy Policy describes the information our website actually collects, how we use it, and how you can reach us regarding your data.
              </p>
            </div>

            {/* Section 1: Information We Collect */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <Eye className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  1. Information We Collect
                </h2>
              </div>
              <p className="text-[#4A1A11] mb-4 leading-relaxed">
                We collect only the information needed to provide account access, process purchases, and respond to your enquiries:
              </p>
              <ul className="space-y-3 text-[#4A1A11] ml-6">
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Account and enquiry details such as your name, email address, securely hashed password, and messages submitted through our Contact Us form.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Order and transaction identifiers when you purchase a service or product (payment details are handled directly by Razorpay; we do not store card or UPI credentials).
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Strictly essential HTTP-only authentication cookies used to keep you signed in and protect requests. We do not use third-party advertising trackers or behavioral analytics.
                </li>
              </ul>
            </section>

            {/* Section 2: How We Use Your Information */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <UserCheck className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  2. How We Use Your Information
                </h2>
              </div>
              <p className="text-[#4A1A11] mb-4 leading-relaxed">
                We use your information solely to:
              </p>
              <ul className="space-y-3 text-[#4A1A11] ml-6">
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Create and verify your account, manage sign-in sessions, and handle password-reset requests.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Process orders via Razorpay and send transactional purchase confirmation emails.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Respond to questions or feedback you send us through Contact Us, and comply with legal obligations.
                </li>
              </ul>
            </section>

            {/* Section 3: Sharing of Information */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <Users className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  3. Sharing of Information
                </h2>
              </div>
              <p className="text-[#4A1A11] mb-4 leading-relaxed">
                We do not sell or rent your personal information to third parties. We share data only when necessary with:
              </p>
              <ul className="space-y-3 text-[#4A1A11] ml-6">
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Razorpay, strictly to authorize and verify payments for services or products you choose to buy.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Our transactional email and hosting infrastructure providers required to deliver verification links, password resets, and order receipts.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Legal authorities when required by applicable law.
                </li>
              </ul>
            </section>

            {/* Section 4: Data Security */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <Shield className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  4. Data Security
                </h2>
              </div>
              <p className="text-[#4A1A11] leading-relaxed">
                We protect accounts with password hashing, SHA-256 hashed verification and reset tokens, TLS-encrypted email delivery, and HTTP-only session cookies. While no online system can guarantee absolute security, we apply safeguards to protect stored records against unauthorized access or disclosure.
              </p>
            </section>

            {/* Section 5: Your Rights & Requests */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <Lock className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  5. Your Rights &amp; Data Requests
                </h2>
              </div>
              <p className="text-[#4A1A11] mb-4 leading-relaxed">
                You may contact us at <a href="mailto:hello@celestialshealing.com" className="underline font-semibold">hello@celestialshealing.com</a> at any time to:
              </p>
              <ul className="space-y-3 text-[#4A1A11] ml-6">
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Request access to or correction of the personal details associated with your account.
                </li>
                <li className="flex items-start">
                  <span className="w-2 h-2 bg-[#cf985c] rounded-full mt-2 mr-3 flex-shrink-0"></span>
                  Request manual account deletion or removal of stored enquiry messages (note that completed payment records may be retained as required for accounting and legal compliance).
                </li>
              </ul>
            </section>

            {/* Section 6: Cookies */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <Cookie className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  6. Essential Cookies
                </h2>
              </div>
              <p className="text-[#4A1A11] leading-relaxed">
                Celestials Healing uses strictly essential cookies required for user authentication, session security, and checkout flows. We do not set marketing, advertising, or cross-site tracking cookies. Disabling cookies in your browser may prevent signing in or completing checkout.
              </p>
            </section>

            {/* Section 7: Changes to Policy */}
            <section className="mb-10">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <RefreshCw className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  7. Changes to this Policy
                </h2>
              </div>
              <p className="text-[#4A1A11] leading-relaxed">
                We may update this Privacy Policy from time to time. Updates will be posted on this page with the revised effective date.
              </p>
            </section>

            {/* Section 8: Contact Us */}
            <section className="mb-8">
              <div className="flex items-center mb-6">
                <div className="w-12 h-12 bg-[#541b0c] rounded-full flex items-center justify-center mr-4 shrink-0 shadow-sm">
                  <MessageCircle className="w-6 h-6 text-white" />
                </div>
                <h2 className="text-2xl md:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                  8. Contact Us
                </h2>
              </div>
              <p className="text-[#4A1A11] mb-6 leading-relaxed">
                If you have any questions or concerns about this Privacy Policy, please contact us at:
              </p>
              
              <div className="bg-[#f6cf92]/20 rounded-2xl p-6 border border-[#f6d992]">
                <h3 className="text-xl font-bold text-[#4D5557] mb-4" style={{ fontFamily: 'Playfair Display' }}>
                  Celestial Healing
                </h3>
                <div className="space-y-3">
                  <div className="flex items-center">
                    <Mail className="w-5 h-5 text-[#4D5557] mr-3" />
                    <span className="text-[#4A1A11]">
                      Email: <a href="mailto:hello@celestialshealing.com" className="text-[#4D5557] hover:underline font-semibold">
                        hello@celestialshealing.com
                      </a>
                    </span>
                  </div>
                  <div className="flex items-center">
                    <Phone className="w-5 h-5 text-[#4D5557] mr-3" />
                    <span className="text-[#4A1A11]">
                      Phone: <a href="tel:+917303089983" className="text-[#4D5557] hover:underline font-semibold">
                        +91 7303089983
                      </a>
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Action Buttons */}
            <div className="text-center pt-8 border-t border-[#4a1a11]/15">
              <button
                type="button"
                onClick={handleGoHome}
                className="px-9 py-3.5 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                Return to Home
              </button>
            </div>

          </div>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        .fade-in-up {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 1s ease-out forwards;
        }

        @keyframes fadeInUp {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        button:hover {
          transform: translateY(-2px);
          box-shadow: 0 15px 35px rgba(77, 85, 87, 0.3);
        }

        section {
          opacity: 0;
          transform: translateY(20px);
          animation: fadeInUp 0.8s ease-out forwards;
        }

        section:nth-child(1) { animation-delay: 0.1s; }
        section:nth-child(2) { animation-delay: 0.2s; }
        section:nth-child(3) { animation-delay: 0.3s; }
        section:nth-child(4) { animation-delay: 0.4s; }
        section:nth-child(5) { animation-delay: 0.5s; }
        section:nth-child(6) { animation-delay: 0.6s; }
        section:nth-child(7) { animation-delay: 0.7s; }
        section:nth-child(8) { animation-delay: 0.8s; }

        .container {
          max-width: 1200px;
        }

        @media (prefers-reduced-motion: reduce) {
          .fade-in-up,
          section {
            opacity: 1 !important;
            transform: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}