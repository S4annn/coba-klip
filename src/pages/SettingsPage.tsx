import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Cookie, Loader2, LogOut, Mic, ShieldAlert, Upload } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { User } from '../types';

export function SettingsPage() {
  const { user, setUser, logout, logoutAll } = useAuth();
  const navigate = useNavigate();
  const [activeSessions, setActiveSessions] = useState<number>(1);
  const [loggingOut, setLoggingOut] = useState(false);
  const [serverHealth, setServerHealth] = useState<{
    runtime?: string;
    dbMode?: string;
    nativeRender?: boolean;
    email?: { configured: boolean; provider: string };
  } | null>(null);

  useEffect(() => {
    api
      .get<{ activeSessions: number }>('/api/account/sessions')
      .then((res) => setActiveSessions(res.activeSessions || 1))
      .catch(() => {});
    api
      .get<{ runtime?: string; dbMode?: string; nativeRender?: boolean; email?: { configured: boolean; provider: string } }>('/api/health')
      .then((res) => setServerHealth(res))
      .catch(() => {});
  }, []);

  const [name, setName] = useState(user?.name || '');
  const [profileMsg, setProfileMsg] = useState('');
  const [profileErr, setProfileErr] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const [aiProvider, setAiProvider] = useState<'gemini' | 'openai' | 'groq' | 'openrouter'>(user?.ai_provider || 'gemini');
  const [aiKey, setAiKey] = useState('');
  const [groqKey, setGroqKey] = useState('');
  const [ytCookies, setYtCookies] = useState('');
  const [aiMsg, setAiMsg] = useState('');
  const [aiErr, setAiErr] = useState('');
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passMsg, setPassMsg] = useState('');
  const [passErr, setPassErr] = useState('');
  const [savingPass, setSavingPass] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg('');
    setProfileErr('');
    setSavingProfile(true);
    try {
      const res = await api.patch<{ user: User }>('/api/account/profile', { name });
      setUser(res.user);
      setProfileMsg('Profil diperbarui.');
    } catch (err: any) {
      setProfileErr(err.message || 'Gagal memperbarui profil.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiMsg('');
    setAiErr('');
    setSavingAi(true);
    try {
      const payload: Record<string, string> = { ai_provider: aiProvider };
      if (aiKey.trim()) payload.ai_api_key = aiKey.trim();
      if (groqKey.trim()) payload.groq_api_key = groqKey.trim();
      if (ytCookies.trim()) payload.yt_cookies = ytCookies.trim();
      const res = await api.patch<{ user: User; message: string }>('/api/account/ai', payload);
      setUser(res.user);
      setAiKey('');
      setGroqKey('');
      setYtCookies('');
      setAiMsg(res.message);
    } catch (err: any) {
      setAiErr(err.message || 'Gagal menyimpan pengaturan AI.');
    } finally {
      setSavingAi(false);
    }
  };

  const handleClearKey = async (field: 'ai_api_key' | 'groq_api_key' | 'yt_cookies', label: string) => {
    setSavingAi(true);
    setAiMsg('');
    setAiErr('');
    try {
      const res = await api.patch<{ user: User }>('/api/account/ai', { [field]: '' });
      setUser(res.user);
      setAiMsg(`${label} dihapus.`);
    } catch (err: any) {
      setAiErr(err.message || `Gagal menghapus ${label}.`);
    } finally {
      setSavingAi(false);
    }
  };

  const handleCookieFile = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setYtCookies(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleTestAi = async () => {
    setAiMsg('');
    setAiErr('');
    setTestingAi(true);
    try {
      const res = await api.post<{ message: string }>('/api/account/ai/test', {
        ai_provider: aiProvider,
        ai_api_key: aiKey.trim(),
      });
      setAiMsg(res.message);
    } catch (err: any) {
      setAiErr(err.message || 'Gagal terhubung ke API AI.');
    } finally {
      setTestingAi(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPassMsg('');
    setPassErr('');
    setSavingPass(true);
    try {
      const res = await api.patch<{ message: string }>('/api/account/password', {
        currentPassword,
        newPassword,
      });
      setPassMsg(res.message);
      setCurrentPassword('');
      setNewPassword('');
    } catch (err: any) {
      setPassErr(err.message || 'Gagal mengganti kata sandi.');
    } finally {
      setSavingPass(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="border-b border-zinc-200 pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">Pengaturan</h1>
          {serverHealth && (
            <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-zinc-500">
              <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-zinc-700">
                Runtime: {serverHealth.runtime === 'vercel-serverless' ? 'Vercel Cloud' : 'Node / Docker'}
              </span>
              <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-zinc-700">
                DB:{' '}
                {serverHealth.dbMode === 'turso'
                  ? 'Turso Cloud'
                  : serverHealth.dbMode === 'tmp-sqlite'
                    ? 'Vercel Sementara (/tmp)'
                    : 'SQLite Lokal'}
              </span>
              <span className="rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-zinc-700">
                Email OTP: {serverHealth.email?.provider || 'ethereal'}
              </span>
            </div>
          )}
        </div>

        {/* AI Director + Groq Whisper + YouTube Cookies */}
        <form onSubmit={handleSaveAi} className="space-y-5 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">AI Director, Groq Whisper &amp; YouTube Cookies</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Mendukung otomatis Gemini / Vertex AI (<code className="text-zinc-800">AIza</code> / <code className="text-zinc-800">AQ.</code>), OpenRouter (<code className="text-zinc-800">sk-or-</code>), Groq (<code className="text-zinc-800">gsk_</code>), dan OpenAI (<code className="text-zinc-800">sk-</code>).
              </p>
            </div>
            <span
              className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-medium ${
                user?.has_ai_key
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-zinc-200 bg-zinc-50 text-zinc-500'
              }`}
            >
              {user?.has_ai_key ? 'AI Aktif' : 'Lokal'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { id: 'gemini', label: 'Gemini / Vertex' },
              { id: 'openrouter', label: 'OpenRouter' },
              { id: 'groq', label: 'Groq Llama' },
              { id: 'openai', label: 'OpenAI' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setAiProvider(p.id as any)}
                className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                  aiProvider === p.id
                    ? 'border-zinc-950 bg-zinc-950 text-white'
                    : 'border-zinc-200 bg-[#EEF0F4] text-zinc-600 hover:border-zinc-300 hover:text-zinc-950'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="text-xs font-medium text-zinc-700">
                AI Director API Key {user?.ai_key_masked ? `(tersimpan: ${user.ai_key_masked})` : ''}
              </label>
              {user?.ai_key_masked && (
                <button
                  type="button"
                  onClick={() => handleClearKey('ai_api_key', 'AI Director API Key')}
                  className="text-[10.5px] font-medium text-rose-600 hover:underline"
                >
                  Hapus
                </button>
              )}
            </div>
            <input
              type="password"
              value={aiKey}
              onChange={(e) => setAiKey(e.target.value)}
              placeholder="Tempel API key baru (kosongkan jika tidak mengubah)..."
              className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 font-mono text-xs text-zinc-950 outline-none focus:border-zinc-900 focus:bg-white"
            />
          </div>

          {/* Groq Whisper Dedicated Key */}
          <div className="rounded-xl border border-zinc-200 bg-[#EEF0F4] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <Mic className="h-3.5 w-3.5 text-orange-600" />
                Groq Whisper Large V3 (Transkrip Presisi Kata)
              </div>
              <div className="flex items-center gap-1.5">
                {user?.groq_key_masked && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('groq_api_key', 'Groq Whisper Key')}
                    className="text-[10.5px] font-medium text-rose-600 hover:underline"
                  >
                    Hapus
                  </button>
                )}
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    user?.has_groq_key ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-200 text-zinc-600'
                  }`}
                >
                  {user?.has_groq_key ? 'Siap' : 'Opsional'}
                </span>
              </div>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              Opsional: masukkan Groq API Key gratis (<code className="text-zinc-700">gsk_...</code>) untuk karaoke subtitle akurat hingga milidetik per kata dan transkrip otomatis video MP4 lokal.
            </p>
            <input
              type="password"
              value={groqKey}
              onChange={(e) => setGroqKey(e.target.value)}
              placeholder={user?.groq_key_masked ? `Tersimpan: ${user.groq_key_masked}` : 'gsk_...'}
              className="mt-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 font-mono text-xs text-zinc-950 outline-none focus:border-zinc-900"
            />
          </div>

          {/* YouTube cookies.txt — opsional, disembunyikan untuk pengguna biasa */}
          <details className="rounded-xl border border-zinc-200 bg-[#EEF0F4] p-3.5">
            <summary className="cursor-pointer text-xs font-medium text-zinc-600">
              Pengaturan lanjutan (opsional) — tidak perlu diisi
            </summary>
            <div className="mt-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-900">
                <Cookie className="h-3.5 w-3.5 text-orange-600" />
                YouTube cookies.txt pribadi
              </div>
              <div className="flex items-center gap-1.5">
                {user?.has_yt_cookies && (
                  <button
                    type="button"
                    onClick={() => handleClearKey('yt_cookies', 'YouTube cookies')}
                    className="text-[10.5px] font-medium text-rose-600 hover:underline"
                  >
                    Hapus
                  </button>
                )}
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${
                    user?.has_yt_cookies ? 'bg-emerald-100 text-emerald-700' : 'bg-zinc-200 text-zinc-600'
                  }`}
                >
                  {user?.has_yt_cookies ? 'Terpasang' : 'Belum ada'}
                </span>
              </div>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
              Server CobaKlip sudah mengurus akses YouTube. Isi ini hanya jika diminta tim bantuan, misalnya untuk video yang dibatasi usia.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50">
                <Upload className="h-3 w-3" />
                Pilih file cookies.txt
                <input
                  type="file"
                  accept=".txt"
                  className="hidden"
                  onChange={(e) => handleCookieFile(e.target.files?.[0] || null)}
                />
              </label>
              {ytCookies && (
                <span className="font-mono text-[10.5px] text-emerald-700">
                  File terbaca ({ytCookies.length} karakter) — klik Simpan
                </span>
              )}
            </div>
            </div>
          </details>

          {aiErr && <p className="text-xs text-rose-600">{aiErr}</p>}
          {aiMsg && (
            <p className="flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" />
              {aiMsg}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={savingAi}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-60"
            >
              {savingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Simpan Pengaturan
            </button>
            <button
              type="button"
              onClick={handleTestAi}
              disabled={testingAi}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50 disabled:opacity-60"
            >
              {testingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Tes Koneksi AI
            </button>
          </div>
        </form>

        {/* Profile */}
        <form onSubmit={handleSaveProfile} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-zinc-950">Profil</h2>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Nama lengkap</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-900 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email</label>
            <input
              type="email"
              disabled
              value={user?.email || ''}
              className="w-full cursor-not-allowed rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-2 text-sm text-zinc-500"
            />
          </div>

          {profileErr && <p className="text-xs text-rose-600">{profileErr}</p>}
          {profileMsg && (
            <p className="flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" />
              {profileMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Simpan profil
          </button>
        </form>

        {/* Password */}
        <form onSubmit={handleChangePassword} className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <h2 className="text-sm font-semibold text-zinc-950">Kata sandi</h2>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Kata sandi saat ini</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-900 focus:bg-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Kata sandi baru</label>
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 8 karakter"
              className="w-full rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-2 text-sm text-zinc-950 outline-none focus:border-zinc-900 focus:bg-white"
            />
          </div>

          {passErr && <p className="text-xs text-rose-600">{passErr}</p>}
          {passMsg && (
            <p className="flex items-center gap-1 text-xs font-medium text-emerald-700">
              <Check className="h-3.5 w-3.5" />
              {passMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={savingPass}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            {savingPass && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Perbarui kata sandi
          </button>
        </form>

        {/* Session & Logout */}
        <section className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">Sesi &amp; Keluar Akun</h2>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Sedang masuk sebagai <span className="font-medium text-zinc-800">{user?.email}</span>. Saat ini terdapat{' '}
              <span className="font-mono font-semibold text-zinc-800">{activeSessions}</span> sesi aktif.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={loggingOut}
              onClick={async () => {
                setLoggingOut(true);
                await logout();
                navigate('/');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar dari Akun
            </button>

            <button
              type="button"
              disabled={loggingOut}
              onClick={async () => {
                if (!window.confirm('Keluar dari seluruh browser dan perangkat yang sedang login?')) return;
                setLoggingOut(true);
                await logoutAll();
                navigate('/masuk');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-zinc-500" />
              Keluar Semua Perangkat
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
