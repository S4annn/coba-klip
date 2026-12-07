import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, ExternalLink, Eye, EyeOff, Loader2, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/BrandMark';
import { api } from '../lib/api';

function OtpInputs({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length: 6 }, (_, i) => value[i] || '');

  const setDigitAt = (idx: number, char: string) => {
    const clean = char.replace(/\D/g, '');
    if (!clean) {
      const next = digits.map((d, i) => (i === idx ? '' : d)).join('');
      onChange(next);
      return;
    }
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6);
      onChange(pasted);
      const focusIdx = Math.min(5, pasted.length);
      refs.current[focusIdx]?.focus();
      return;
    }
    const nextArr = [...digits];
    nextArr[idx] = clean;
    onChange(nextArr.join(''));
    if (idx < 5) {
      refs.current[idx + 1]?.focus();
    }
  };

  return (
    <div className="grid grid-cols-6 gap-2">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            refs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          disabled={disabled}
          autoFocus={idx === 0}
          value={digit}
          onChange={(e) => setDigitAt(idx, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digit && idx > 0) {
              refs.current[idx - 1]?.focus();
            } else if (e.key === 'ArrowLeft' && idx > 0) {
              refs.current[idx - 1]?.focus();
            } else if (e.key === 'ArrowRight' && idx < 5) {
              refs.current[idx + 1]?.focus();
            }
          }}
          onPaste={(e) => {
            const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
            if (pasted) {
              e.preventDefault();
              onChange(pasted);
              refs.current[Math.min(5, pasted.length)]?.focus();
            }
          }}
          className="h-12 w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] text-center font-mono text-lg font-semibold text-zinc-950 outline-none transition focus:border-zinc-950 focus:bg-white"
        />
      ))}
    </div>
  );
}

export function AuthPage({ mode }: { mode: 'login' | 'register' | 'forgot' }) {
  const { login, requestLoginOtp, verifyLoginOtp, requestRegisterOtp, resendRegisterOtp, verifyRegisterOtp } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');

  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [otpCode, setOtpCode] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [deliveryMode, setDeliveryMode] = useState<'smtp' | 'resend' | 'ethereal' | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState(
    searchParams.get('reset') === '1' ? 'Kata sandi berhasil diperbarui. Silakan masuk.' : ''
  );
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);

  const selectedPlan = searchParams.get('plan');
  const selectedCycle = searchParams.get('cycle') || 'monthly';
  const pendingYt = searchParams.get('yt');

  // Reset step when switching between /masuk, /daftar, /lupa-sandi
  useEffect(() => {
    setStep('form');
    setOtpCode('');
    setError('');
    setPreviewUrl(null);
    setDeliveryMode(null);
  }, [mode]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const getNextRoute = () => {
    if (selectedPlan && selectedPlan !== 'gratis') {
      return `/checkout/${selectedPlan}?cycle=${selectedCycle}`;
    }
    if (pendingYt) {
      return `/dashboard?yt=${encodeURIComponent(pendingYt)}`;
    }
    return '/dashboard';
  };

  const passwordStrength =
    password.length === 0 ? 0 : password.length < 8 ? 1 : password.length >= 10 && /[0-9]/.test(password) ? 3 : 2;

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        if (loginMethod === 'otp') {
          const res = await requestLoginOtp(email);
          setDeliveryMode(res.deliveryMode);
          setPreviewUrl(res.previewUrl || null);
          setCooldown(res.cooldownSec || 60);
          setOtpCode('');
          setStep('otp');
        } else {
          await login(email, password);
          navigate(getNextRoute());
        }
      } else if (mode === 'register') {
        const res = await requestRegisterOtp(name, email, password);
        setDeliveryMode(res.deliveryMode);
        setPreviewUrl(res.previewUrl || null);
        setCooldown(res.cooldownSec || 60);
        setOtpCode('');
        setStep('otp');
      } else {
        const res = await api.post<{
          ok: boolean;
          cooldownSec: number;
          deliveryMode: 'smtp' | 'resend' | 'ethereal';
          previewUrl?: string | null;
        }>('/api/auth/forgot-password/request-otp', { email });
        setDeliveryMode(res.deliveryMode);
        setPreviewUrl(res.previewUrl || null);
        setCooldown(res.cooldownSec || 60);
        setOtpCode('');
        setPassword('');
        setStep('otp');
      }
    } catch (err: any) {
      setError(err.message || 'Terjadi kesalahan. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otpCode.length < 6) {
      setError('Masukkan 6 digit kode verifikasi terlebih dahulu.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await verifyLoginOtp(email, otpCode);
        navigate(getNextRoute());
      } else if (mode === 'register') {
        await verifyRegisterOtp(email, otpCode);
        navigate(getNextRoute());
      } else {
        await api.post('/api/auth/forgot-password/reset', {
          email,
          code: otpCode,
          newPassword: password,
        });
        navigate('/masuk?reset=1');
      }
    } catch (err: any) {
      setError(err.message || 'Kode verifikasi tidak valid.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setError('');
    setResending(true);
    try {
      if (mode === 'login') {
        const res = await requestLoginOtp(email);
        setDeliveryMode(res.deliveryMode);
        setPreviewUrl(res.previewUrl || null);
        setCooldown(res.cooldownSec || 60);
        setNotice('Kode masuk baru telah dikirim.');
      } else if (mode === 'register') {
        const res = await resendRegisterOtp(email);
        setDeliveryMode(res.deliveryMode);
        setPreviewUrl(res.previewUrl || null);
        setCooldown(res.cooldownSec || 60);
        setNotice('Kode verifikasi baru telah dikirim.');
      } else {
        const res = await api.post<{
          cooldownSec: number;
          deliveryMode: 'smtp' | 'resend' | 'ethereal';
          previewUrl?: string | null;
        }>('/api/auth/forgot-password/request-otp', { email });
        setDeliveryMode(res.deliveryMode);
        setPreviewUrl(res.previewUrl || null);
        setCooldown(res.cooldownSec || 60);
        setNotice('Kode reset baru telah dikirim.');
      }
    } catch (err: any) {
      setError(err.message || 'Gagal mengirim ulang kode.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-paper text-zinc-950 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Panel kiri: konteks produk (desktop saja) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-night p-10 text-white lg:flex">
        <Link to="/" className="inline-block">
          <BrandMark tone="dark" />
        </Link>
        <div>
          <p className="max-w-[16ch] font-display text-[44px] font-extrabold leading-[0.95] tracking-[-0.035em]" style={{ fontStretch: '78%' }}>
            {mode === 'register' ? 'Klip pertamamu tinggal beberapa menit lagi.' : 'Lanjutkan memotong klipmu.'}
          </p>
          <ul className="mt-8 space-y-3 text-[15px] text-zinc-400">
            {[
              ['#FF5C9A', '30 menit render gratis setiap bulan'],
              ['#35E0A8', 'Link YouTube atau unggah MP4 sampai 500 MB'],
              ['#A99BFF', 'Ekspor MP4 1080×1920 dengan subtitle'],
            ].map(([c, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c }} />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div className="flex h-12 items-end gap-[3px] opacity-60" aria-hidden="true">
          {Array.from({ length: 64 }).map((_, i) => (
            <span
              key={i}
              className="flex-1 rounded-full"
              style={{
                height: `${20 + Math.abs(Math.sin(i * 1.7) * 80)}%`,
                backgroundColor: i >= 10 && i < 18 ? '#FF5C9A' : i >= 30 && i < 37 ? '#35E0A8' : i >= 48 && i < 56 ? '#A99BFF' : 'rgba(255,255,255,.18)',
              }}
            />
          ))}
        </div>
      </aside>

      <div className="flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Link to="/" className="mb-8 inline-block lg:hidden">
          <BrandMark tone="light" />
        </Link>

        <div className="rounded-2xl border border-zinc-200 bg-white p-6 sm:p-7">
          {step === 'otp' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setStep('form');
                  setError('');
                  setNotice('');
                }}
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Ubah email
              </button>

              <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-orange-200 bg-orange-50 text-orange-600">
                <Mail className="h-4 w-4" />
              </div>

              <h1 className="mt-3.5 text-lg font-semibold tracking-tight text-zinc-950">
                {mode === 'register'
                  ? 'Verifikasi email kamu'
                  : mode === 'login'
                    ? 'Masukkan kode masuk'
                    : 'Masukkan kode reset'}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Kami telah mengirim 6 digit kode verifikasi ke <span className="font-semibold text-zinc-900">{email}</span>.
              </p>

              {deliveryMode === 'ethereal' && previewUrl && (
                <div className="mt-4 rounded-xl border border-zinc-200 bg-[#EEF0F4] p-3 text-xs">
                  <div className="font-semibold text-zinc-900">Inbox Email Tes Aktif</div>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                    SMTP Gmail/Resend belum diisi di <code className="text-zinc-800">.env</code>, jadi email dikirim ke inbox tes Ethereal nyata:
                  </p>
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-zinc-950 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800"
                  >
                    Buka Email Verifikasi
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}

              {deliveryMode && deliveryMode !== 'ethereal' && (
                <p className="mt-3 text-[11px] text-zinc-500">
                  Cek kotak masuk atau folder Spam / Promosi di email kamu.
                </p>
              )}

              {error && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}
              {notice && (
                <div className="mt-4 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  {notice}
                </div>
              )}

              <form onSubmit={handleOtpSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="mb-2 block text-xs font-medium text-zinc-700">Kode verifikasi (6 digit)</label>
                  <OtpInputs value={otpCode} onChange={setOtpCode} disabled={submitting} />
                </div>

                {mode === 'forgot' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700">Kata sandi baru</label>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 pr-9 text-sm text-zinc-950 placeholder-zinc-400 outline-none focus:border-zinc-900 focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || otpCode.length < 6}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 py-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {mode === 'register'
                    ? 'Verifikasi & Aktifkan Akun'
                    : mode === 'login'
                      ? 'Verifikasi & Masuk'
                      : 'Simpan Kata Sandi Baru'}
                </button>
              </form>

              <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-4 text-xs">
                <span className="text-zinc-500">Tidak menerima kode?</span>
                <button
                  type="button"
                  disabled={cooldown > 0 || resending}
                  onClick={handleResend}
                  className="font-medium text-orange-600 hover:text-orange-700 disabled:cursor-not-allowed disabled:text-zinc-400"
                >
                  {resending ? 'Mengirim...' : cooldown > 0 ? `Kirim ulang (${cooldown}d)` : 'Kirim ulang kode'}
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 className="font-display text-[28px] font-bold leading-tight tracking-[-0.03em] text-zinc-950">
                {mode === 'login' ? 'Masuk' : mode === 'register' ? 'Buat akun' : 'Reset kata sandi'}
              </h1>
              <p className="mt-1 text-xs text-zinc-500">
                {mode === 'login'
                  ? 'Masuk untuk melanjutkan proyekmu.'
                  : mode === 'register'
                    ? 'Verifikasi emailmu untuk langsung dapat 30 menit kredit gratis.'
                    : 'Masukkan email terdaftar untuk menerima kode verifikasi 6 digit.'}
              </p>

              {error && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {error}
                </div>
              )}
              {notice && (
                <div className="mt-4 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  {notice}
                </div>
              )}

              {mode === 'login' && (
                <div className="mt-4 grid grid-cols-2 rounded-lg border border-zinc-200 bg-[#EEF0F4] p-0.5 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('password');
                      setError('');
                    }}
                    className={`rounded-md py-1.5 font-medium transition ${
                      loginMethod === 'password' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    Kata Sandi
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLoginMethod('otp');
                      setError('');
                    }}
                    className={`rounded-md py-1.5 font-medium transition ${
                      loginMethod === 'otp' ? 'bg-white text-zinc-950 shadow-2xs' : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    Kode Email (OTP)
                  </button>
                </div>
              )}

              <form onSubmit={handleFormSubmit} className="mt-5 space-y-3.5">
                {mode === 'register' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-700">Nama lengkap</label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Budi Santoso"
                      className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 text-sm text-zinc-950 placeholder-zinc-400 outline-none focus:border-zinc-900 focus:bg-white"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-700">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 text-sm text-zinc-950 placeholder-zinc-400 outline-none focus:border-zinc-900 focus:bg-white"
                  />
                </div>

                {mode !== 'forgot' && !(mode === 'login' && loginMethod === 'otp') && (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-medium text-zinc-700">Kata sandi</label>
                      {mode === 'login' && (
                        <Link to="/lupa-sandi" className="text-[11px] font-medium text-zinc-500 hover:text-zinc-950">
                          Lupa kata sandi?
                        </Link>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showPass ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Minimal 8 karakter"
                        className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 pr-9 text-sm text-zinc-950 placeholder-zinc-400 outline-none focus:border-zinc-900 focus:bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass(!showPass)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {mode === 'register' && password.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5">
                        {[1, 2, 3].map((lvl) => (
                          <div
                            key={lvl}
                            className={`h-1 flex-1 rounded-full ${
                              passwordStrength >= lvl
                                ? lvl === 1
                                  ? 'bg-rose-500'
                                  : lvl === 2
                                    ? 'bg-amber-500'
                                    : 'bg-emerald-500'
                                : 'bg-zinc-200'
                            }`}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 py-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-60"
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {mode === 'login'
                    ? loginMethod === 'otp'
                      ? 'Kirim Kode Masuk (OTP)'
                      : 'Masuk'
                    : mode === 'register'
                      ? 'Kirim Kode Verifikasi'
                      : 'Kirim Kode Reset'}
                </button>
                {mode === 'register' && (
                  <p className="text-center text-[12px] leading-relaxed text-zinc-500">
                    Dengan mendaftar, kamu menyetujui{' '}
                    <Link to="/syarat" className="underline underline-offset-2 hover:text-zinc-900">Syarat &amp; Ketentuan</Link>{' '}
                    dan{' '}
                    <Link to="/privasi" className="underline underline-offset-2 hover:text-zinc-900">Kebijakan Privasi</Link>.
                  </p>
                )}
              </form>
            </>
          )}
        </div>

        <p className="mt-5 text-center text-xs text-zinc-500">
          {mode === 'login' ? (
            <>
              Belum punya akun?{' '}
              <Link to="/daftar" className="font-medium text-zinc-900 underline underline-offset-4 hover:text-orange-600">
                Daftar
              </Link>
            </>
          ) : (
            <>
              Sudah punya akun?{' '}
              <Link to="/masuk" className="font-medium text-zinc-900 underline underline-offset-4 hover:text-orange-600">
                Masuk
              </Link>
            </>
          )}
        </p>
      </div>
      </div>
    </div>
  );
}
