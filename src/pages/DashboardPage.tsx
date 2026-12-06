import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Film, Loader2, Search, Trash2, Upload } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { api, formatBytes, formatDateId, formatDurationShort } from '../lib/api';
import type { Project } from '../types';

export function DashboardPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'youtube' | 'upload'>('all');

  const [ytUrl, setYtUrl] = useState('');
  const [clipFocus, setClipFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [clipLength, setClipLength] = useState<'auto' | 'short' | 'medium' | 'long' | 'xl'>('auto');
  const [customPrompt, setCustomPrompt] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadProjects = async () => {
    try {
      const res = await api.get<{ projects: Project[] }>('/api/projects');
      setProjects(res.projects);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleYoutubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ytUrl.trim()) {
      setError('Tempel tautan YouTube terlebih dahulu.');
      return;
    }
    setError('');
    setBusyAction(
      user?.has_ai_key
        ? 'AI Director sedang menganalisa transkrip & memilih momen terbaik...'
        : 'Membaca metadata, heatmap, dan transkrip YouTube...'
    );
    try {
      const res = await api.post<{ project: Project }>('/api/projects/youtube', {
        url: ytUrl.trim(),
        clipFocus,
        clipLength,
        customPrompt: customPrompt.trim(),
      });
      await refreshUser();
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setError(err.message || 'Gagal membaca tautan YouTube.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFilePicked = async (file: File | null) => {
    if (!file) return;
    setError('');
    setBusyAction(`Mengunggah "${file.name}" (${formatBytes(file.size)})...`);
    try {
      const form = new FormData();
      form.append('video', file);
      form.append('title', file.name.replace(/\.[^.]+$/, ''));
      form.append('clipLength', clipLength);
      const res = await api.post<{ project: Project }>('/api/projects/upload', form);
      await refreshUser();
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setError(err.message || 'Gagal mengunggah video.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateSample = async () => {
    setError('');
    setBusyAction('Membuat video sampel 42 detik...');
    try {
      const res = await api.post<{ project: Project }>('/api/projects/sample');
      await refreshUser();
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setError(err.message || 'Gagal membuat video sampel.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteProject = async (id: string, title: string) => {
    if (!window.confirm(`Hapus proyek "${title}" beserta seluruh klipnya?`)) return;
    try {
      await api.delete(`/api/projects/${id}`);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      await refreshUser();
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus proyek.');
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-8">
        <div className="flex flex-col justify-between gap-3 border-b border-zinc-800/80 pb-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-white">Proyek</h1>
            <p className="mt-1 text-xs text-zinc-500">
              {projects.length} proyek • sisa kredit {user?.credits_remaining.toFixed(1)} menit •{' '}
              {user?.has_ai_key ? (
                <span className="text-emerald-400">AI Director aktif</span>
              ) : (
                <Link to="/pengaturan" className="text-zinc-300 underline underline-offset-4 hover:text-white">
                  Aktifkan AI Director
                </Link>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={handleCreateSample}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-white disabled:opacity-50"
          >
            <Film className="h-3.5 w-3.5 text-zinc-400" />
            Buat video sampel
          </button>
        </div>

        {/* Clean Ingest Panel */}
        <section className="rounded-xl border border-zinc-800 bg-[#0D0D10] p-5">
          {error && (
            <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          {busyAction ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-white" />
              <p className="mt-3 text-xs font-medium text-zinc-200">{busyAction}</p>
            </div>
          ) : (
            <form onSubmit={handleYoutubeSubmit} className="space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <div className="flex flex-1 items-center rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1 transition focus-within:border-zinc-500">
                  <input
                    type="url"
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    placeholder="Tempel tautan YouTube (https://www.youtube.com/watch?v=...)"
                    className="w-full bg-transparent py-1.5 text-sm text-white placeholder-zinc-600 outline-none"
                  />
                  <button
                    type="submit"
                    className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-md bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
                  >
                    Proses
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
                >
                  <Upload className="h-3.5 w-3.5 text-zinc-400" />
                  Unggah file
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[11px] text-zinc-500">Fokus:</span>
                    {[
                      { id: 'auto', label: 'Otomatis' },
                      { id: 'funny', label: 'Lucu' },
                      { id: 'informative', label: 'Informatif' },
                      { id: 'debate', label: 'Opini' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setClipFocus(f.id as any)}
                        className={`rounded-md px-2.5 py-1 text-xs transition ${
                          clipFocus === f.id
                            ? 'bg-zinc-800 font-medium text-white'
                            : 'text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[11px] text-zinc-500">Durasi:</span>
                    {[
                      { id: 'auto', label: 'Auto' },
                      { id: 'short', label: '< 30d' },
                      { id: 'medium', label: '30–60d' },
                      { id: 'long', label: '60–90d' },
                      { id: 'xl', label: '90–180d' },
                    ].map((len) => (
                      <button
                        key={len.id}
                        type="button"
                        onClick={() => setClipLength(len.id as any)}
                        className={`rounded-md px-2 py-1 font-mono text-[11px] transition ${
                          clipLength === len.id
                            ? 'bg-zinc-800 font-medium text-white'
                            : 'text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300'
                        }`}
                      >
                        {len.label}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  placeholder="Topik khusus (opsional)..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-500 sm:w-56"
                />
              </div>
            </form>
          )}
        </section>

        {/* Projects Grid */}
        <section className="space-y-4">
          {projects.length > 0 && (
            <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul proyek..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-600 outline-none focus:border-zinc-500"
                />
              </div>
              <div className="flex items-center gap-1">
                {[
                  { id: 'all', label: 'Semua' },
                  { id: 'youtube', label: 'YouTube' },
                  { id: 'upload', label: 'File Lokal' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id as any)}
                    className={`rounded-md px-2.5 py-1 text-xs transition ${
                      sourceFilter === tab.id
                        ? 'bg-zinc-800 font-medium text-white'
                        : 'text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {loadingList ? (
            <div className="flex items-center justify-center py-14">
              <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 p-12 text-center">
              <p className="text-sm text-zinc-300">Belum ada proyek.</p>
              <p className="mt-1 text-xs text-zinc-500">
                Tempel tautan YouTube atau unggah video di atas untuk memulai.
              </p>
            </div>
          ) : (() => {
            const q = searchQuery.trim().toLowerCase();
            const filtered = projects.filter((p) => {
              if (sourceFilter !== 'all' && p.source_type !== sourceFilter) return false;
              if (q && !p.title.toLowerCase().includes(q)) return false;
              return true;
            });
            if (filtered.length === 0) {
              return (
                <div className="rounded-xl border border-dashed border-zinc-800 p-10 text-center">
                  <p className="text-xs text-zinc-400">Tidak ada proyek yang cocok dengan pencarian.</p>
                </div>
              );
            }
            return (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((prj) => (
                <div
                  key={prj.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-zinc-800/90 bg-[#0D0D10] transition hover:border-zinc-700"
                >
                  <Link to={`/studio/${prj.id}`} className="relative aspect-video overflow-hidden bg-zinc-950">
                    {prj.thumbnail_url ? (
                      <img
                        src={prj.thumbnail_url}
                        alt={prj.title}
                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-zinc-700">
                        <Film className="h-7 w-7" />
                      </div>
                    )}
                    <div className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
                      {formatDurationShort(prj.duration_sec)}
                    </div>
                  </Link>

                  <div className="flex flex-1 flex-col justify-between p-3.5">
                    <div>
                      <Link
                        to={`/studio/${prj.id}`}
                        className="line-clamp-1 text-[13px] font-medium text-zinc-100 hover:text-white"
                      >
                        {prj.title}
                      </Link>
                      {(prj.channel_name || prj.analysis?.content_type) && (
                        <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                          {prj.channel_name}
                          {prj.channel_name && prj.analysis?.content_type ? ' • ' : ''}
                          {prj.analysis?.content_type}
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-zinc-500">
                        <span>{prj.clip_count || 0} klip</span>
                        <span>•</span>
                        <span>{prj.rendered_count || 0} MP4</span>
                      </div>
                    </div>

                    <div className="mt-3.5 flex items-center justify-between border-t border-zinc-800/80 pt-2.5">
                      <span className="font-mono text-[10px] text-zinc-600">{formatDateId(prj.created_at)}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteProject(prj.id, prj.title)}
                          className="rounded p-1 text-zinc-600 hover:bg-zinc-900 hover:text-rose-400"
                          title="Hapus proyek"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <Link
                          to={`/studio/${prj.id}`}
                          className="rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-950 transition hover:bg-zinc-200"
                        >
                          Buka
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
                ))}
              </div>
            );
          })()}
        </section>
      </div>
    </AppShell>
  );
}
