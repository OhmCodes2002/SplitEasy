import type { AuthResponse, AuthUser } from '@spliteasy/shared';
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/$/, '') || '/api';

let accessTokenMemory: string | null = null;
let sessionListener: ((session: { accessToken: string | null; user: AuthUser | null }) => void) | null =
  null;

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

export function setAccessToken(token: string | null): void {
  accessTokenMemory = token;
}

export function onSessionChange(
  listener: ((session: { accessToken: string | null; user: AuthUser | null }) => void) | null,
): void {
  sessionListener = listener;
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise: Promise<AuthResponse> | null = null;

/**
 * Single-flight refresh call. Safe across concurrent 401s and React 18 StrictMode double-mounts
 * so we never send a rotated refresh cookie twice.
 */
export function refreshAccessTokenSingleFlight(): Promise<AuthResponse> {
  if (!refreshPromise) {
    refreshPromise = axios
      .post<AuthResponse>(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
      .then((res) => {
        accessTokenMemory = res.data.accessToken;
        sessionListener?.({ accessToken: res.data.accessToken, user: res.data.user });
        return res.data;
      })
      .catch((err) => {
        accessTokenMemory = null;
        sessionListener?.({ accessToken: null, user: null });
        throw err;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

apiClient.interceptors.request.use((config) => {
  if (accessTokenMemory && config.headers) {
    config.headers.Authorization = `Bearer ${accessTokenMemory}`;
  }
  return config;
});

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

const AUTH_SKIP_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalConfig = error.config as RetryableConfig | undefined;
    if (!originalConfig || error.response?.status !== 401 || originalConfig._retry) {
      return Promise.reject(error);
    }

    const url = originalConfig.url ?? '';
    if (AUTH_SKIP_PATHS.some((path) => url.includes(path))) {
      return Promise.reject(error);
    }

    originalConfig._retry = true;
    try {
      const refreshed = await refreshAccessTokenSingleFlight();
      originalConfig.headers.Authorization = `Bearer ${refreshed.accessToken}`;
      return apiClient(originalConfig);
    } catch (refreshError) {
      return Promise.reject(refreshError);
    }
  },
);
