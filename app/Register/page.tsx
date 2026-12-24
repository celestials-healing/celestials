'use client'
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiClient } from '@/lib/api-client';
import { useAuth } from '@/lib/AuthContext';
import {
  PASSWORD_REQUIREMENTS_HINT,
  sanitizeRedirectPath,
  validatePasswordComplexity,
} from '@/lib/password-policy';
import WaveBackdrop from '../components/WaveBackdrop';

function SignUpPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const safeRedirect = sanitizeRedirectPath(searchParams.get('redirect'), '/');
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    agreeToTerms: false
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  // State for toggling password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
    
    // Clear error when user starts typing
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required';
    if (!formData.lastName.trim()) newErrors.lastName = 'Last name is required';

    if (!formData.email.trim()) {
      newErrors.email = 'Email is required';
    } else if (!/\S+@\S+\.\S+/.test(formData.email)) {
      newErrors.email = 'Please enter a valid email';
    }

    if (!formData.password) {
      newErrors.password = 'Password is required';
    } else {
      const passwordCheck = validatePasswordComplexity(formData.password);
      if (!passwordCheck.valid) {
        newErrors.password = passwordCheck.errors[0];
      }
    }

    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    if (!formData.agreeToTerms) {
      newErrors.agreeToTerms = 'You must agree to the terms and conditions';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handlePrivacyPolicyClick = (e: React.MouseEvent) => {
    e.preventDefault(); 
    router.push('/Privacy-Policy');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsLoading(true);
    try {
      const response = await apiClient.signup(formData);
      if (response.success) {
        if (response.user) {
          login(response.user);
          window.location.assign(safeRedirect);
        } else {
          router.push('/login');
        }
      } else {
        const errorMap: Record<string, string> = {};
        response.errors?.forEach(error => {
          errorMap[error.field] = error.message;
        });
        if (!errorMap.general && (!response.errors || response.errors.length === 0)) {
          errorMap.general = response.message || 'Unable to create account. Please try again.';
        }
        setErrors(errorMap);
      }
    } catch (error) {
      console.error('Signup error:', error);
      setErrors({ general: 'Something went wrong. Please try again.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignInClick = () => {
    router.push(
      safeRedirect !== '/'
        ? `/login?redirect=${encodeURIComponent(safeRedirect)}`
        : '/login'
    );
  };

  return (
    <div className="relative min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] pb-16 sm:pb-24 overflow-hidden">
      <WaveBackdrop variant="hero" bottomColor="#f6cf92" />

      <img
        src="/mandala.png"
        alt="Background Decorative Shape"
        className="pointer-events-none absolute z-0 opacity-20 pop-up"
        style={{
          width: '400px',
          height: '400px',
          top: '50%',
          left: '50%',
          transform: 'translate(-50%, -50%)',
          animationDelay: '0s',
        }}
      />

      <div className="relative z-10 min-h-screen flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          {/* Header */}
          <div className="text-center mb-8">
            <h1 className="text-4xl md:text-5xl font-bold italic text-[#4a1a11] mb-3 pop-up" style={{ fontFamily: 'Playfair Display', animationDelay: '0.2s' }}>
              Join Our<br />
              Healing Journey
            </h1>
            <p className="text-base sm:text-lg text-[#4a1a11]/90 slide-in" style={{ fontFamily: 'Playfair Display', animationDelay: '0.4s' }}>
              Create your account to begin your spiritual transformation
            </p>
          </div>

          {/* Sign Up Form */}
          <div className="bg-[#fdf5e9]/95 backdrop-blur-sm border border-[#4a1a11]/15 rounded-3xl shadow-[0_20px_48px_-12px_rgba(74,26,17,0.22)] p-6 md:p-8 slide-in" style={{ animationDelay: '0.6s' }}>
            <form onSubmit={handleSubmit} className="space-y-4 text-[#2c2c2c]">
              {errors.general && (
                <div className="bg-red-50 border border-red-400 text-red-700 px-4 py-3 rounded-xl text-sm">
                  {errors.general}
                </div>
              )}
              {/* Name Fields */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="firstName" className="block text-sm font-semibold text-[#4a1a11] mb-1">First Name</label>
                  <input
                    type="text"
                    id="firstName"
                    name="firstName"
                    value={formData.firstName}
                    onChange={handleInputChange}
                    className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300"
                    style={{ fontFamily: 'Playfair Display' }}
                  />
                  {errors.firstName && <p className="text-red-500 text-xs mt-1">{errors.firstName}</p>}
                </div>

                <div>
                  <label htmlFor="lastName" className="block text-sm font-semibold text-[#4a1a11] mb-1">Last Name</label>
                  <input
                    type="text"
                    id="lastName"
                    name="lastName"
                    value={formData.lastName}
                    onChange={handleInputChange}
                    className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300"
                    style={{ fontFamily: 'Playfair Display' }}
                  />
                  {errors.lastName && <p className="text-red-500 text-xs mt-1">{errors.lastName}</p>}
                </div>
              </div>

              {/* Email */}
              <div>
                <label htmlFor="email" className="block text-sm font-semibold text-[#4a1a11] mb-1">Email Address</label>
                <input
                  type="email"
                  id="email"
                  name="email"
                  value={formData.email}
                  onChange={handleInputChange}
                  className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300"
                  style={{ fontFamily: 'Playfair Display' }}
                />
                {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email}</p>}
              </div>

              {/* Password */}
              <div className="relative">
                <label htmlFor="password" className="block text-sm font-semibold text-[#4a1a11] mb-1">Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  id="password"
                  name="password"
                  value={formData.password}
                  onChange={handleInputChange}
                  className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300"
                  style={{ fontFamily: 'Playfair Display' }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-sm text-[#541b0c] hover:text-[#32120b] font-semibold cursor-pointer"
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
                {errors.password && <p className="text-red-500 text-xs mt-1">{errors.password}</p>}
                <p className="text-xs text-[#4a1a11]/75 mt-1">{PASSWORD_REQUIREMENTS_HINT}</p>
              </div>

              {/* Confirm Password */}
              <div className="relative">
                <label htmlFor="confirmPassword" className="block text-sm font-semibold text-[#4a1a11] mb-1">Confirm Password</label>
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  id="confirmPassword"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleInputChange}
                  className="w-full px-4 py-3 bg-white border border-[#4a1a11]/20 rounded-xl focus:ring-2 focus:ring-[#541b0c] focus:border-transparent outline-none transition duration-300"
                  style={{ fontFamily: 'Playfair Display' }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(prev => !prev)}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-sm text-[#541b0c] hover:text-[#32120b] font-semibold cursor-pointer"
                >
                  {showConfirmPassword ? 'Hide' : 'Show'}
                </button>
                {errors.confirmPassword && <p className="text-red-500 text-xs mt-1">{errors.confirmPassword}</p>}
              </div>

              {/* Checkboxes */}
              <div className="space-y-3">
                <div className="flex items-start">
                  <input
                    type="checkbox"
                    id="agreeToTerms"
                    name="agreeToTerms"
                    checked={formData.agreeToTerms}
                    onChange={handleInputChange}
                    className="mt-1 h-4 w-4 accent-[#541b0c] border-[#4a1a11]/30 rounded"
                  />
                  <label htmlFor="agreeToTerms" className="ml-3 text-sm text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                    I agree to the{' '}
                    <span 
                      className="text-[#541b0c] font-semibold underline cursor-pointer hover:text-[#32120b] transition-colors duration-200"
                      onClick={handlePrivacyPolicyClick}
                    >
                      Privacy Policy
                    </span>
                  </label>
                </div>
                {errors.agreeToTerms && <p className="text-red-500 text-xs">{errors.agreeToTerms}</p>}
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isLoading}
                className="w-full mt-6 px-6 py-3.5 text-lg font-semibold italic text-white bg-gradient-to-r from-[#541b0c] to-[#3d1308] hover:from-[#4a1708] hover:to-[#2e0e06] rounded-full border border-[#f6cf92]/35 shadow-[0_10px_24px_-6px_rgba(74,26,17,0.45),0_4px_0_0_rgba(235,193,138,0.85)] transition duration-300 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                style={{ fontFamily: 'Playfair Display' }}
              >
                {isLoading ? (
                  <div className="flex items-center justify-center">
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                    Creating Account...
                  </div>
                ) : (
                  'Create Account'
                )}
              </button>
            </form>

            {/* Sign In Link */}
            <div className="mt-6 text-center">
              <p className="text-[#4a1a11]" style={{ fontFamily: 'Playfair Display' }}>
                Already have an account?{' '}
                <button
                  onClick={handleSignInClick}
                  className="text-[#541b0c] font-bold hover:underline transition duration-300 cursor-pointer"
                >
                  Sign In
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Animations */}
      <style jsx>{`
        .pop-up {
          opacity: 0;
          transform: scale(0.5);
          animation: popUp 0.6s ease-out forwards;
        }
        @keyframes popUp {
          to {
            opacity: 1;
            transform: scale(1);
          }
        }
        .slide-in {
          opacity: 0;
          transform: translateY(30px);
          animation: slideIn 0.8s ease-out forwards;
        }
        @keyframes slideIn {
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
        button:not(:disabled):hover {
          transform: translateY(-2px);
          box-shadow: 0 10px 30px rgba(77, 85, 87, 0.3);
        }
        input:focus {
          transform: translateY(-1px);
          box-shadow: 0 5px 15px rgba(77, 85, 87, 0.1);
        }
      `}</style>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-b from-[#f6cf92] via-[#fbe8cb] to-[#fdf5e9] flex items-center justify-center">
          <p className="text-[#4a1a11] text-lg font-medium">Loading...</p>
        </div>
      }
    >
      <SignUpPageContent />
    </Suspense>
  );
}
