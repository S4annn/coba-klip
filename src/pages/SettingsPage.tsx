import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Loader2, LogOut, ShieldAlert } from 'lucide-react';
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

  const [aiProvider, setAiProvider] = useState<'gemini' | 'openai'>(user?.ai_provider || 'gemini');
  const [aiKey, setAiKey] = useState('');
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
      const res = await api.patch<{ user: User; message: string }>('/api/account/ai', {
        ai_provider: aiProvider,
        ai_api_key: aiKey.trim(),
      });
      setUser(res.user);
      setAiKey('');
      setAiMsg(res.message);
    } catch (err: any) {
      setAiErr(err.message || 'Gagal menyimpan pengaturan AI.');
    } finally {
      setSavingAi(false);
    }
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
        <div className="border-b border-zinc-800/80 pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-white">Pengaturan</h1>
          {serverHealth && (
            <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-zinc-500">
              <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                Runtime: {serverHealth.runtime === 'vercel-serverless' ? 'Vercel Cloud' : 'Node Lokal'}
              </span>
              <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                DB:{' '}
                {serverHealth.dbMode === 'turso'
                  ? 'Turso Cloud'
                  : serverHealth.dbMode === 'tmp-sqlite'
                    ? 'Vercel Sementara (/tmp)'
                    : 'SQLite Lokal'}
              </span>
              <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-zinc-300">
                Email OTP: {serverHealth.email?.provider || 'ethereal'}
              </span>
            </div>
          )}
        </div>

        {/* AI Director */}
        <form onSubmit={handleSaveAi} className="space-y-4 rounded-xl border border-zinc-800 bg-[#0D0D10] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">AI Director</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Mendukung otomatis Vertex AI (<code className="text-zinc-300">AQ.</code>), Google AI Studio (
                <code className="text-zinc-300">AIza</code>), Groq (<code className="text-zinc-300">gsk_</code>), dan OpenAI (
                <code className="text-zinc-300">sk-</code>).
              </p>
            </div>
            <span
              className={`rounded border px-2 py-0.5 font-mono text-[10px] ${
                user?.has_ai_key
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-500'
              }`}
            >
              {user?.has_ai_key ? 'Aktif' : 'Lokal'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'gemini', label: 'Google Gemini / Vertex AI' },
              { id: 'openai', label: 'OpenAI / Groq' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setAiProvider(p.id as 'gemini' | 'openai')}
                className={`rounded-lg border px-3 py-2 text-xs font-medium transition ${
                  aiProvider === p.id
                    ? 'border-white bg-zinc-900 text-white'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div>
            <label className="mb-1 block text-xs text-zinc-400">
              API Key {user?.ai_key_masked ? `(tersimpan: ${user.ai_key_masked})` : ''}
            </label>
            <input
              type="password"
              value={aiKey}
              onChange={(e) => setAiKey(e.target.value)}
              placeholder="Tempel API key baru..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white outline-none focus:border-zinc-500"
            />
          </div>

          {aiErr && <p className="text-xs text-rose-400">{aiErr}</p>}
          {aiMsg && (
            <p className="flex items-center gap-1 text-xs text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              {aiMsg}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={savingAi}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-medium text-zinc-950 hover:bg-zinc-200 disabled:opacity-60"
            >
              {savingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Simpan Key
            </button>
            <button
              type="button"
              onClick={handleTestAi}
              disabled={testingAi}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
            >
              {testingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Tes Koneksi
            </button>
          </div>
        </form>

        {/* Profile */}
        <form onSubmit={handleSaveProfile} className="space-y-4 rounded-xl border border-zinc-800 bg-[#0D0D10] p-5">
          <h2 className="text-sm font-semibold text-white">Profil</h2>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Nama lengkap</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-zinc-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Email</label>
            <input
              type="email"
              disabled
              value={user?.email || ''}
              className="w-full cursor-not-allowed rounded-lg border border-zinc-800/70 bg-zinc-950/50 px-3 py-2 text-sm text-zinc-500"
            />
          </div>

          {profileErr && <p className="text-xs text-rose-400">{profileErr}</p>}
          {profileMsg && (
            <p className="flex items-center gap-1 text-xs text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              {profileMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
          >
            {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Simpan profil
          </button>
        </form>

        {/* Password */}
        <form onSubmit={handleChangePassword} className="space-y-4 rounded-xl border border-zinc-800 bg-[#0D0D10] p-5">
          <h2 className="text-sm font-semibold text-white">Kata sandi</h2>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Kata sandi saat ini</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-zinc-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-zinc-400">Kata sandi baru</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Minimal 6 karakter"
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-zinc-500"
            />
          </div>

          {passErr && <p className="text-xs text-rose-400">{passErr}</p>}
          {passMsg && (
            <p className="flex items-center gap-1 text-xs text-emerald-400">
              <Check className="h-3.5 w-3.5" />
              {passMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={savingPass}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
          >
            {savingPass && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Perbarui kata sandi
          </button>
        </form>

        {/* Session & Logout */}
        <section className="space-y-4 rounded-xl border border-zinc-800 bg-[#0D0D10] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Sesi & Keluar Akun</h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                Sedang masuk sebagai <span className="text-zinc-300">{user?.email}</span>. Saat ini terdapat{' '}
                <span className="font-mono text-zinc-300">{activeSessions}</span> sesi aktif.
              </p>
            </div>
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-50"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white disabled:opacity-50"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-zinc-400" />
              Keluar Semua Perangkat
            </button>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
