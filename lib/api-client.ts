// lib/api-client.ts
export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  code?: string;
  status?: number;
  user?: T;
  verificationEmailSent?: boolean;
  requiresVerification?: boolean;
  errors?: Array<{ field: string; message: string }>;
}

export interface SignupData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  agreeToTerms?: boolean;
  subscribeNewsletter?: boolean;
  redirectTo?: string;
}

export interface LoginData {
  email: string;
  password: string;
  rememberMe: boolean;
}

export interface User {
  firstName: string;
  lastName: string;
  email: string;
  isVerified: boolean;
  isAdmin?: boolean;
}

export function buildApiUrl(baseUrl: string, endpoint: string): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, '');
  const trimmedEndpoint = endpoint.trim();
  const normalizedEndpoint = trimmedEndpoint.startsWith('/')
    ? trimmedEndpoint
    : `/${trimmedEndpoint}`;
  return `${normalizedBase}/api${normalizedEndpoint}`;
}

class ApiClient {
  private baseUrl: string;

  constructor() {
    this.baseUrl = (process.env.NEXT_PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<ApiResponse<T>> {
    const url = buildApiUrl(this.baseUrl, endpoint);

    const config: RequestInit = {
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
      credentials: 'include',
      ...options,
    };

    try {
      const response = await fetch(url, config);
      const data = await response.json();

      return {
        success: data.success,
        message: data.message,
        ...(typeof data.code === 'string' ? { code: data.code } : {}),
        status: response.status,
        user: data.user as T | undefined,
        ...(typeof data.verificationEmailSent === 'boolean'
          ? { verificationEmailSent: data.verificationEmailSent }
          : {}),
        ...(typeof data.requiresVerification === 'boolean'
          ? { requiresVerification: data.requiresVerification }
          : {}),
        errors: data.errors,
      };
    } catch (error) {
      console.error('API Client Error:', error);
      return {
        success: false,
        status: 0,
        message: 'Network error occurred',
        errors: [{ field: 'network', message: 'Failed to connect to server' }],
      };
    }
  }

  async signup(data: SignupData): Promise<ApiResponse<User>> {
    return this.request<User>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async login(data: LoginData): Promise<ApiResponse<User>> {
    const response = await this.request<User>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data),
    });
    return response;
  }

  async logout(): Promise<ApiResponse<null>> {
    const response = await this.request<null>('/auth/logout', { 
      method: 'POST' 
    });

    // Always clear local storage on logout
    if (typeof window !== 'undefined') {
      localStorage.removeItem('auth-token');
    }
    
    return response;
  }

  async getCurrentUser(): Promise<ApiResponse<User>> {
    return this.request<User>('/auth/me', { cache: 'no-store' });
  }

  async refreshToken(): Promise<ApiResponse<User>> {
    return this.request<User>('/auth/refresh', { method: 'POST' });
  }

  async verifyEmail(token: string): Promise<ApiResponse<null>> {
    return this.request<null>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  async resendVerification(
    email: string,
    redirectTo?: string
  ): Promise<ApiResponse<null>> {
    return this.request<null>('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({
        email,
        ...(redirectTo ? { redirectTo } : {}),
      }),
    });
  }

  async forgotPassword(email: string): Promise<ApiResponse<null>> {
    return this.request<null>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  async resetPassword(data: {
    token: string;
    password: string;
    confirmPassword: string;
  }): Promise<ApiResponse<null>> {
    return this.request<null>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  clearAuth(): void {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('auth-token');
    }
  }

  // Helper method to build headers for cookie-authenticated browser calls
  getAuthHeaders(includeJsonContentType = false): Record<string, string> {
    if (includeJsonContentType) {
      return { 'Content-Type': 'application/json' };
    }
    return {};
  }
}

export const apiClient = new ApiClient();