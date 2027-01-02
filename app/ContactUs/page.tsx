'use client'
import { useState } from 'react';
import { Mail, Phone } from 'lucide-react';
import WaveBackdrop from '../components/WaveBackdrop';
import Reveal from '../components/Reveal';

export default function ContactUs() {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    message: ''
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));

    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.name.trim()) {
      newErrors.name = 'Name is required';
    } else if (formData.name.trim().length < 2) {
      newErrors.name = 'Name must be at least 2 characters';
    }

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!formData.message.trim()) {
      newErrors.message = 'Message is required';
    } else if (formData.message.trim().length < 10) {
      newErrors.message = 'Message must be at least 10 characters';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateForm()) return;

    setIsSubmitting(true);
    setErrors({});

    try {
      const response = await fetch('/api/Contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(formData),
      });

      const data = await response.json();

      if (data.success) {
        setSubmitSuccess(true);
        setFormData({ name: '', email: '', message: '' });

        // Reset success message after 5 seconds
        setTimeout(() => {
          setSubmitSuccess(false);
        }, 5000);
      } else {
        // Handle validation errors from backend
        if (data.errors && data.errors.length > 0) {
          const errorMap: Record<string, string> = {};
          data.errors.forEach((error: { field: string; message: string }) => {
            errorMap[error.field] = error.message;
          });
          setErrors(errorMap);
        } else {
          setErrors({ general: data.message || 'Failed to send message. Please try again.' });
        }
      }
    } catch (error) {
      console.error('Contact form error:', error);
      setErrors({ general: 'Something went wrong. Please try again later.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-16 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      {/* Main Content */}
      <div className="relative z-10 container mx-auto px-5 sm:px-6 py-14 md:py-20">
        {/* Centered Lotus Divider */}
        <div className="flex items-center justify-center gap-4 max-w-md mx-auto mb-3" aria-hidden="true">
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
        <div className="text-center mb-12 fade-in-up">
          <h1
            className="text-4xl sm:text-5xl md:text-6xl font-bold italic text-[#4a1a11] mb-4"
            style={{ fontFamily: 'Playfair Display' }}
          >
            Get in Touch
          </h1>
          <p className="text-base sm:text-lg md:text-xl text-[#4a1a11]/90 max-w-2xl mx-auto">
            Have questions about our healing sessions? We&apos;d love to hear from you.
          </p>
        </div>

        {/* Contact Cards Container */}
        <div className="max-w-4xl mx-auto grid md:grid-cols-2 gap-7 lg:gap-10 mb-14">
          {/* Email Card */}
          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/12 rounded-3xl p-8 md:p-10 shadow-[0_14px_34px_-10px_rgba(74,26,17,0.16)] hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1.5 fade-in-left">
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="bg-[#541b0c] p-5 rounded-full shadow-md">
                <Mail className="w-7 h-7 text-[#f6cf92]" />
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Email Us
              </h3>

              <a
                href="mailto:hello@celestialshealing.com"
                className="text-lg sm:text-xl font-semibold text-[#541b0c] hover:text-[#38150e] transition-colors break-all"
              >
                hello@celestialshealing.com
              </a>
            </div>
          </div>

          {/* Phone Card */}
          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/12 rounded-3xl p-8 md:p-10 shadow-[0_14px_34px_-10px_rgba(74,26,17,0.16)] hover:shadow-xl transition-all duration-300 transform hover:-translate-y-1.5 fade-in-right">
            <div className="flex flex-col items-center text-center space-y-4">
              <div className="bg-[#541b0c] p-5 rounded-full shadow-md">
                <Phone className="w-7 h-7 text-[#f6cf92]" />
              </div>
              <h3 className="text-2xl sm:text-3xl font-bold text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Call Us
              </h3>

              <a
                href="tel:+917303089983"
                className="text-lg sm:text-xl font-semibold text-[#541b0c] hover:text-[#38150e] transition-colors"
              >
                +91 7303089983
              </a>
            </div>
          </div>
        </div>

        {/* Contact Form */}
        <Reveal variant="scaleIn" delay={120} className="max-w-3xl mx-auto">
          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/15 rounded-3xl p-7 sm:p-10 md:p-12 shadow-[0_20px_48px_-12px_rgba(74,26,17,0.2)]">
            <h2
              className="text-3xl md:text-4xl font-bold italic text-[#4a1a11] mb-8 text-center"
              style={{ fontFamily: 'Playfair Display' }}
            >
              Tell us about your experience
            </h2>

            {submitSuccess && (
              <div className="mb-6 bg-green-50 border border-green-400 text-green-700 px-4 py-3 rounded-xl">
                Thank you for Sharing with us.
              </div>
            )}

            {errors.general && (
              <div className="mb-6 bg-red-50 border border-red-400 text-red-700 px-4 py-3 rounded-xl">
                {errors.general}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Name Input */}
              <div>
                <label htmlFor="name" className="block text-sm font-semibold text-[#4a1a11] mb-2">
                  Your Name
                </label>
                <input
                  type="text"
                  id="name"
                  name="name"
                  value={formData.name}
                  onChange={handleInputChange}
                  placeholder="Enter your full name"
                  className={`w-full px-4 py-3 bg-white border ${errors.name ? 'border-red-500' : 'border-[#4a1a11]/20'
                    } text-[#2c2c2c] rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300`}
                />
                {errors.name && <p className="text-red-500 text-xs mt-1">{errors.name}</p>}
              </div>

              {/* Email Input */}
              <div>
                <label htmlFor="email" className="block text-sm font-semibold text-[#4a1a11] mb-2">
                  Email Address
                </label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  placeholder="Enter your email"
                  className={`w-full px-4 py-3 bg-white border ${errors.email ? 'border-red-500' : 'border-[#4a1a11]/20'
                    } text-[#2c2c2c] rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300`}
                />
                {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email}</p>}
              </div>

              {/* Message Textarea */}
              <div>
                <label htmlFor="message" className="block text-sm font-semibold text-[#4a1a11] mb-2">
                  Your Message
                </label>
                <textarea
                  id="message"
                  name="message"
                  value={formData.message}
                  onChange={handleInputChange}
                  placeholder="Tell us how we can help you..."
                  rows={6}
                  className={`w-full px-4 py-3 bg-white border ${errors.message ? 'border-red-500' : 'border-[#4a1a11]/20'
                    } text-[#2c2c2c] rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300 resize-none`}
                />
                {errors.message && <p className="text-red-500 text-xs mt-1">{errors.message}</p>}
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full px-6 py-4 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                {isSubmitting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                    Sending...
                  </>
                ) : (
                  'Send Message'
                )}
              </button>
            </form>
          </div>
        </Reveal>
      </div>

      {/* Animations */}
      <style jsx>{`
        .fade-in-up {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 0.8s ease-out forwards;
        }

        .fade-in-up-delay {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 0.8s ease-out 0.2s forwards;
        }

        .fade-in-up-delay-2 {
          opacity: 0;
          transform: translateY(30px);
          animation: fadeInUp 0.8s ease-out 0.4s forwards;
        }

        .fade-in-left {
          opacity: 0;
          transform: translateX(-30px);
          animation: fadeInLeft 0.8s ease-out 0.2s forwards;
        }

        .fade-in-right {
          opacity: 0;
          transform: translateX(30px);
          animation: fadeInRight 0.8s ease-out 0.4s forwards;
        }

        @keyframes fadeInUp {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes fadeInLeft {
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        @keyframes fadeInRight {
          to {
            opacity: 1;
            transform: translateX(0);
          }
        }

        button:not(:disabled):hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 30px rgba(77, 85, 87, 0.3);
        }

        input:focus, textarea:focus {
          transform: translateY(-1px);
          box-shadow: 0 5px 15px rgba(77, 85, 87, 0.1);
        }

        @media (prefers-reduced-motion: reduce) {
          .fade-in-up,
          .fade-in-left,
          .fade-in-right {
            opacity: 1 !important;
            transform: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}