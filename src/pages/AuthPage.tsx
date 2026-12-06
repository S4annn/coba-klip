import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/BrandMark';

export function AuthPage({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, loginDemo } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const selectedPlan = searchParams.get('plan');
  const selectedCycle = searchParams.get('cycle') || 'monthly';

  const getNextRoute = () => {
    if (selectedPlan && selectedPlan !== 'gratis') {
      return `/checkout/${selectedPlan}?cycle=${selectedCycle}`;
    }
    return '/dashboard';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'register') {
        await register(name, email, password);
      } else {
        await login(email, password);
      }
      navigate(getNextRoute());
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setSubmitting(true);
    try {
      await loginDemo();
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Gagal masuk akun demo.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#09090B] px-4 py-12 text-zinc-100">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 inline-block">
          <BrandMark />
        </Link>

        <div className="rounded-xl border border-zinc-800 bg-[#0D0D10] p-6 sm:p-7">
          <h1 className="text-xl font-semibold tracking-tight text-white">
            {mode === 'login' ? 'Masuk' : 'Buat akun'}
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            {mode === 'login'
              ? 'Masuk ke studio untuk melanjutkan proyekmu.'
              : 'Gratis 30 menit kredit pemrosesan video.'}
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
            {mode === 'register' && (
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Nama lengkap</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Budi Santoso"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs text-zinc-400">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@email.com"
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-zinc-400">Kata sandi</label>
              <div className="relative">
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 pr-9 text-sm text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-white py-2.5 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-60"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mode === 'login' ? 'Masuk' : 'Daftar'}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-zinc-800" />
            <span className="text-[11px] text-zinc-600">atau</span>
            <div className="h-px flex-1 bg-zinc-800" />
          </div>

          <button
            type="button"
            onClick={handleDemo}
            disabled={submitting}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-white"
          >
            Masuk dengan Akun Demo
          </button>
        </div>

        <p className="mt-5 text-center text-xs text-zinc-500">
          {mode === 'login' ? (
            <>
              Belum punya akun?{' '}
              <Link to="/daftar" className="text-zinc-200 underline underline-offset-4 hover:text-white">
                Daftar
              </Link>
            </>
          ) : (
            <>
              Sudah punya akun?{' '}
              <Link to="/masuk" className="text-zinc-200 underline underline-offset-4 hover:text-white">
                Masuk
              </Link>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
