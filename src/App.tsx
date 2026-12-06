import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { AuthPage } from './pages/AuthPage';
import { PricingPage } from './pages/PricingPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { DashboardPage } from './pages/DashboardPage';
import { StudioPage } from './pages/StudioPage';
import { BillingPage } from './pages/BillingPage';
import { SettingsPage } from './pages/SettingsPage';
import { LegalPage } from './pages/LegalPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#14161C]">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      </div>
    );
  }
  if (!user) return <Navigate to="/masuk" replace />;
  return <>{children}</>;
}

function GuestOnlyRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#14161C]">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      </div>
    );
  }
  if (user) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function RouteTitleSync() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    const titles: Record<string, string> = {
      '/': 'CobaKlip',
      '/harga': 'Harga · CobaKlip',
      '/masuk': 'Masuk · CobaKlip',
      '/daftar': 'Daftar · CobaKlip',
      '/lupa-sandi': 'Reset Sandi · CobaKlip',
      '/dashboard': 'Proyek · CobaKlip',
      '/billing': 'Tagihan · CobaKlip',
      '/pengaturan': 'Pengaturan · CobaKlip',
      '/syarat': 'Syarat & Ketentuan · CobaKlip',
      '/privasi': 'Kebijakan Privasi · CobaKlip',
      '/refund': 'Kebijakan Refund · CobaKlip',
    };
    if (pathname.startsWith('/studio/')) {
      document.title = 'Studio · CobaKlip';
    } else if (pathname.startsWith('/checkout/')) {
      document.title = 'Checkout · CobaKlip';
    } else {
      document.title = titles[pathname] || 'CobaKlip';
    }
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <RouteTitleSync />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/harga" element={<PricingPage />} />
          <Route path="/syarat" element={<LegalPage doc="syarat" />} />
          <Route path="/privasi" element={<LegalPage doc="privasi" />} />
          <Route path="/refund" element={<LegalPage doc="refund" />} />
          <Route
            path="/masuk"
            element={
              <GuestOnlyRoute>
                <AuthPage mode="login" />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/daftar"
            element={
              <GuestOnlyRoute>
                <AuthPage mode="register" />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/lupa-sandi"
            element={
              <GuestOnlyRoute>
                <AuthPage mode="forgot" />
              </GuestOnlyRoute>
            }
          />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <DashboardPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/studio/:projectId"
            element={
              <ProtectedRoute>
                <StudioPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/checkout/:planId"
            element={
              <ProtectedRoute>
                <CheckoutPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/billing"
            element={
              <ProtectedRoute>
                <BillingPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/pengaturan"
            element={
              <ProtectedRoute>
                <SettingsPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
