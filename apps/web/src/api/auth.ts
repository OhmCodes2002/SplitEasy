import type { AuthResponse, LoginInput, MeResponse, RegisterInput } from '@spliteasy/shared';
import axios from 'axios';
import { apiClient, refreshAccessTokenSingleFlight, setAccessToken } from './client';

export async function registerApi(input: RegisterInput): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>('/auth/register', input);
  setAccessToken(data.accessToken);
  return data;
}

export async function loginApi(input: LoginInput): Promise<AuthResponse> {
  const { data } = await apiClient.post<AuthResponse>('/auth/login', input);
  setAccessToken(data.accessToken);
  return data;
}

export async function refreshApi(): Promise<AuthResponse> {
  return refreshAccessTokenSingleFlight();
}

export async function logoutApi(): Promise<void> {
  try {
    await apiClient.post('/auth/logout');
  } finally {
    setAccessToken(null);
  }
}

export async function getMeApi(): Promise<MeResponse> {
  const { data } = await apiClient.get<MeResponse>('/me');
  return data;
}

export function getApiErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (axios.isAxiosError(err)) {
    const apiMessage = (err.response?.data as { error?: { message?: string } } | undefined)?.error
      ?.message;
    if (apiMessage) {
      return apiMessage;
    }
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}
