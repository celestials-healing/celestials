// lib/api-client.ts
export interface ApiResponse<T = unknown> {
  success: boolean;
  message: string;
  user?: T;
  errors?: Array<{ field: string; message: string }>;
}

export interface SignupData {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmPassword: string;
  subscribeNewsletter?: boolean;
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

class ApiClient {
  private baseUrl: string;

  constructor() {
    this.baseUrl = process.env.NEXT_PUBLIC_API_URL || '';
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}/api${endpoint}`;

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
        user: data.user as T | undefined,
        errors: data.errors,
      };
    } catch (error) {
      console.error('API Client Error:', error);
      return {
        success: false,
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