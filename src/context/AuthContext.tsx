import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { api } from '../lib/api';
import type { User } from '../types';

interface OtpResponse {
  ok: boolean;
  email: string;
  expiresInSec: number;
  cooldownSec: number;
  deliveryMode: 'smtp' | 'resend' | 'ethereal';
  previewUrl?: string | null;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<User>;
  requestLoginOtp: (email: string) => Promise<OtpResponse>;
  verifyLoginOtp: (email: string, code: string) => Promise<User>;
  requestRegisterOtp: (name: string, email: string, password: string) => Promise<OtpResponse>;
  resendRegisterOtp: (email: string) => Promise<OtpResponse>;
  verifyRegisterOtp: (email: string, code: string) => Promise<User>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.get<{ user: User }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const login = async (email: string, password: string) => {
    const res = await api.post<{ user: User }>('/api/auth/login', { email, password });
    setUser(res.user);
    return res.user;
  };

  const requestLoginOtp = async (email: string) => {
    return api.post<OtpResponse>('/api/auth/login/request-otp', { email });
  };

  const verifyLoginOtp = async (email: string, code: string) => {
    const res = await api.post<{ user: User }>('/api/auth/login/verify-otp', { email, code });
    setUser(res.user);
    return res.user;
  };

  const requestRegisterOtp = async (name: string, email: string, password: string) => {
    return api.post<OtpResponse>('/api/auth/register/request-otp', { name, email, password });
  };

  const resendRegisterOtp = async (email: string) => {
    return api.post<OtpResponse>('/api/auth/register/resend-otp', { email });
  };

  const verifyRegisterOtp = async (email: string, code: string) => {
    const res = await api.post<{ user: User }>('/api/auth/register/verify-otp', { email, code });
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      setUser(null);
    }
  };

  const logoutAll = async () => {
    try {
      await api.post('/api/auth/logout-all');
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        setUser,
        refreshUser,
        login,
        requestLoginOtp,
        verifyLoginOtp,
        requestRegisterOtp,
        resendRegisterOtp,
        verifyRegisterOtp,
        logout,
        logoutAll,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider');
  return ctx;
}
