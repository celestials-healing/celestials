'use client'
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/AuthContext';
import { sanitizeRedirectPath } from '@/lib/password-policy';
import WaveBackdrop from '../components/WaveBackdrop';

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'), '/');
  
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    rememberMe: false
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [isResending, setIsResending] = useState(false);
  const [resendMessage, setResendMessage] = useState('');
  const [resendError, setResendError] = useState('');

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));

    if (name === 'email' && pendingVerificationEmail) {
      setPendingVerificationEmail('');
      setResendMessage('');
      setResendError('');
    }
    
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!formData.password) {
      newErrors.password = 'Password is required';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsLoading(true);
    setPendingVerificationEmail('');
    setResendMessage('');
    setResendError('');
    try {
      const response = await apiClient.login(formData);
      
      if (response.success && response.user) {
        login(response.user);
        window.location.assign(safeRedirect);
      } else {
        const errorMap: Record<string, string> = {};
        response.errors?.forEach(error => {
          errorMap[error.field] = error.message;
        });
        if (!errorMap.general && (!response.errors || response.errors.length === 0)) {
          errorMap.general = response.message || 'Invalid credentials';
        }
        if (response.code === 'EMAIL_NOT_VERIFIED') {
          setPendingVerificationEmail(formData.email.trim().toLowerCase());
        }
        setErrors(errorMap);
      }
    } catch (error) {
      console.error('Login error:', error);
      setErrors({ general: 'Something went wrong. Please try again.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!pendingVerificationEmail || isResending) return;
    setIsResending(true);
    setResendMessage('');
    setResendError('');

    try {
      const res = await apiClient.resendVerification(pendingVerificationEmail);
      if (res.success) {
        setResendMessage(
          res.message ||
            'If an eligible unverified account exists for that email, verification instructions have been sent.'
        );
      } else {
        setResendError(
          res.errors?.[0]?.message ||
            res.message ||
            'Unable to send verification email right now.'
        );
      }
    } catch {
      setResendError('Unable to resend verification email right now.');
    } finally {
      setIsResending(false);
    }
  };

  const handleSignUpClick = () => {
    router.push(
      safeRedirect !== '/'
        ? `/Register?redirect=${encodeURIComponent(safeRedirect)}`
        : '/Register'
    );
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-16 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-7xl">
          {/* Header Section */}
          <div className="text-center mb-12 fade-in">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-bold italic text-[#4a1a11] mb-4" style={{ fontFamily: 'Playfair Display' }}>
              Welcome Back
            </h1>
            <p className="text-lg sm:text-xl text-[#4a1a11]/90 mb-4" style={{ fontFamily: 'Playfair Display' }}>
              Continue your healing journey with us
            </p>
          </div>

          {/* Main Content Grid */}
          <div className="grid lg:grid-cols-2 gap-12 items-start max-w-6xl mx-auto">
            
            {/* Left Side - Video and Features */}
            <div className="space-y-8 slide-left">
              {/* Video Container */}
              <div className="relative rounded-3xl overflow-hidden border-2 border-[#f6cf92]/75 shadow-[0_20px_48px_-12px_rgba(74,26,17,0.28)]">
                <div className="relative" style={{ paddingBottom: '56.25%' }}>
                  <iframe
                    className="absolute top-0 left-0 w-full h-full"
                    src="https://www.youtube.com/embed/BrACkUh7sA0?autoplay=1&mute=1&loop=1&playlist=BrACkUh7sA0&controls=1&showinfo=0&rel=0&modestbranding=1"
                    title="Healing Journey"
                    frameBorder="0"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  ></iframe>
                </div>
              </div>

              {/* Feature Points - Cleaner Layout */}
              <div className="space-y-5">
                {[
                  { text: 'You only live once, live like it.', delay: '0.3s' },
                  { text: 'Find peace now with expert advice.', delay: '0.5s' },
                  { text: 'Transform your mind, embrace peace.', delay: '0.7s' }
                ].map((feature, index) => (
                  <div
                    key={index}
                    className="flex items-center gap-5 feature-item"
                    style={{ animationDelay: feature.delay }}
                  >
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#541b0c] flex items-center justify-center shadow-md border border-[#f6cf92]/40">
                      <svg
                        className="w-4 h-4 text-[#f6cf92] check-mark"
                        fill="none"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2.5"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path d="M5 13l4 4L19 7"></path>
                      </svg>
                    </div>
                    <p className="text-[#4a1a11] text-lg font-medium" style={{ fontFamily: 'Playfair Display' }}>
                      {feature.text}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Side - Login Form */}
            <div className="slide-right">
              <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/15 rounded-3xl shadow-[0_20px_48px_-12px_rgba(74,26,17,0.22)] p-7 sm:p-8 md:p-10">
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* General Error */}
                  {errors.general && (
                    <div className="bg-red-50 border border-red-400 text-red-700 px-4 py-3 rounded-xl space-y-2.5 text-sm">
                      <p>{errors.general}</p>
                      {pendingVerificationEmail && (
                        <div className="pt-1 space-y-2">
                          <button
                            type="button"
                            onClick={handleResendVerification}
                            disabled={isResending}
                            className="inline-flex items-center px-4 py-2 text-xs font-semibold text-white bg-[#541b0c] hover:bg-[#3d1308] rounded-full transition disabled:opacity-50 cursor-pointer"
                          >
                            {isResending ? 'Sending Link...' : 'Resend Verification Email'}
                          </button>
                          {resendMessage && (
                            <p className="text-xs text-green-800 bg-green-50 border border-green-300 rounded-lg px-3 py-2" role="status">
                              {resendMessage}
                            </p>
                          )}
                          {resendError && (
                            <p className="text-xs text-red-800 bg-red-100/70 border border-red-300 rounded-lg px-3 py-2" role="alert">
                              {resendError}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Email */}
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
                      className="w-full px-5 py-3.5 border border-[#4a1a11]/20 text-[#2c2c2c] rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300 bg-white"
                    />
                    {errors.email && <p className="text-red-500 text-xs mt-2">{errors.email}</p>}
                  </div>

                  {/* Password */}
                  <div className="relative">
                    <label htmlFor="password" className="block text-sm font-semibold text-[#4a1a11] mb-2">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        id="password"
                        name="password"
                        value={formData.password}
                        onChange={handleInputChange}
                        placeholder="Enter your password"
                        className="w-full px-5 py-3.5 pr-20 text-[#2c2c2c] border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300 bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(prev => !prev)}
                        className="absolute right-4 top-1/2 transform -translate-y-1/2 text-sm text-[#541b0c] hover:text-[#32120b] font-semibold cursor-pointer"
                      >
                        {showPassword ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    {errors.password && <p className="text-red-500 text-xs mt-2">{errors.password}</p>}
                  </div>

                  {/* Remember Me */}
                  <div className="flex items-center justify-between pt-2">
                    <div className="flex items-center">
                      <input
                        type="checkbox"
                        id="rememberMe"
                        name="rememberMe"
                        checked={formData.rememberMe}
                        onChange={handleInputChange}
                        className="h-4 w-4 accent-[#541b0c] border-[#4a1a11]/30 rounded"
                      />
                      <label htmlFor="rememberMe" className="ml-3 text-sm text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                        Remember me
                      </label>
                    </div>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full px-6 py-4 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed mt-6 cursor-pointer"
                    style={{ fontFamily: 'Playfair Display' }}
                  >
                    {isLoading ? (
                      <div className="flex items-center justify-center">
                        <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                        Signing In...
                      </div>
                    ) : 'Sign In'}
                  </button>
                </form>

                {/* Sign Up Link */}
                <p className="text-[#4a1a11] mt-6 text-center" style={{ fontFamily: 'Playfair Display' }}>
                  Don&apos;t have an account?{' '}
                  <button
                    onClick={handleSignUpClick}
                    className="text-[#541b0c] font-bold hover:underline transition duration-300 cursor-pointer"
                  >
                    Sign Up
                  </button>
                </p>
                <p className="text-sm text-[#4a1a11] mt-3 text-center">
                  <Link
                    href="/forgot-password"
                    className="text-[#541b0c] font-semibold hover:underline transition duration-300"
                  >
                    Forgot password?
                  </Link>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        .fade-in {
          opacity: 0;
          animation: fadeIn 0.8s ease-out forwards;
        }
        @keyframes fadeIn {
          to { opacity: 1; }
        }
        
        .slide-left {
          opacity: 0;
          transform: translateX(-30px);
          animation: slideLeft 0.8s ease-out 0.2s forwards;
        }
        @keyframes slideLeft {
          to { 
            opacity: 1; 
            transform: translateX(0); 
          }
        }
        
        .slide-right {
          opacity: 0;
          transform: translateX(30px);
          animation: slideRight 0.8s ease-out 0.2s forwards;
        }
        @keyframes slideRight {
          to { 
            opacity: 1; 
            transform: translateX(0); 
          }
        }
        
        .feature-item {
          opacity: 0;
          transform: translateY(20px);
          animation: fadeUp 0.6s ease-out forwards;
        }
        @keyframes fadeUp {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        
        .check-mark {
          animation: checkDraw 0.5s ease-out 0.3s forwards;
          stroke-dasharray: 20;
          stroke-dashoffset: 20;
        }
        @keyframes checkDraw {
          to {
            stroke-dashoffset: 0;
          }
        }
        
        button[type="submit"]:not(:disabled):hover {
          transform: translateY(-2px);
        }
        
        input:focus {
          transform: scale(1.01);
        }

        @media (prefers-reduced-motion: reduce) {
          .fade-in,
          .slide-left,
          .slide-right,
          .feature-item,
          .check-mark {
            opacity: 1 !important;
            transform: none !important;
            animation: none !important;
            stroke-dashoffset: 0 !important;
          }
        }
      `}</style>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center">
          <p className="text-[#4a1a11] text-lg font-medium">Loading...</p>
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}