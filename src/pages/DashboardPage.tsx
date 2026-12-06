import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Clock, Download, Film, Loader2, Search, Trash2, Upload } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { api, formatBytes, formatDateId, formatDurationShort } from '../lib/api';
import type { Project, RenderedVideoItem } from '../types';

export function DashboardPage() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [projects, setProjects] = useState<Project[]>([]);
  const [renderedVideos, setRenderedVideos] = useState<RenderedVideoItem[]>([]);
  const [activeTab, setActiveTab] = useState<'projects' | 'videos'>('projects');
  const [loadingList, setLoadingList] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'youtube' | 'upload'>('all');

  const [ytUrl, setYtUrl] = useState(() => searchParams.get('yt') || '');
  const [clipFocus, setClipFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [clipLength, setClipLength] = useState<'auto' | 'short' | 'medium' | 'long' | 'xl'>('auto');
  const [customPrompt, setCustomPrompt] = useState('');
  const [scanStartMin, setScanStartMin] = useState('');
  const [scanEndMin, setScanEndMin] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadDashboardData = async () => {
    try {
      const [prjRes, vidRes] = await Promise.all([
        api.get<{ projects: Project[] }>('/api/projects'),
        api.get<{ videos: RenderedVideoItem[] }>('/api/rendered-videos').catch(() => ({ videos: [] })),
      ]);
      setProjects(prjRes.projects);
      setRenderedVideos(vidRes.videos || []);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    loadDashboardData();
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
        ? 'AI Director sedang menganalisa video & memilih momen terbaik...'
        : 'Membaca metadata, heatmap, dan transkrip YouTube...'
    );
    try {
      const sMin = Number(scanStartMin);
      const eMin = Number(scanEndMin);
      const res = await api.post<{ project: Project }>('/api/projects/youtube', {
        url: ytUrl.trim(),
        clipFocus,
        clipLength,
        customPrompt: customPrompt.trim(),
        scanStartSec: Number.isFinite(sMin) && sMin > 0 ? sMin * 60 : 0,
        scanEndSec: Number.isFinite(eMin) && eMin > 0 ? eMin * 60 : 0,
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
    setBusyAction(
      user?.has_groq_key
        ? `Mengunggah "${file.name}" (${formatBytes(file.size)}) & mentranskrip dengan Groq Whisper...`
        : `Mengunggah "${file.name}" (${formatBytes(file.size)})...`
    );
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

  const handleDeleteProject = async (id: string, title: string) => {
    if (!window.confirm(`Hapus proyek "${title}" beserta seluruh klipnya?`)) return;
    try {
      await api.delete(`/api/projects/${id}`);
      setProjects((prev) => prev.filter((p) => p.id !== id));
      setRenderedVideos((prev) => prev.filter((v) => v.project_id !== id));
      await refreshUser();
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus proyek.');
    }
  };

  const handleDeleteCompiledVideo = async (id: string, title: string) => {
    if (!window.confirm(`Hapus video kompilasi "${title}"?`)) return;
    try {
      await api.delete(`/api/compiled-videos/${id}`);
      setRenderedVideos((prev) => prev.filter((v) => v.id !== id));
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus video kompilasi.');
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-8">
        <div className="flex flex-col justify-between gap-3 border-b border-zinc-200 pb-5 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-950">Proyek & Video</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span>{projects.length} proyek</span>
              <span>•</span>
              <span>{renderedVideos.length} MP4 tersimpan</span>
              <span>•</span>
              <span>sisa kredit {user?.credits_remaining.toFixed(1)} menit</span>
              <span>•</span>
              {user?.has_ai_key ? (
                <span className="font-medium text-emerald-700">AI Director aktif</span>
              ) : (
                <Link to="/pengaturan" className="font-medium text-orange-600 underline underline-offset-4 hover:text-orange-700">
                  Aktifkan AI Director
                </Link>
              )}
              {user?.has_groq_key && (
                <>
                  <span>•</span>
                  <span className="font-medium text-zinc-700">Whisper STT siap</span>
                </>
              )}
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('projects')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === 'projects' ? 'bg-zinc-950 text-white' : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Proyek ({projects.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === 'videos' ? 'bg-zinc-950 text-white' : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Hasil MP4 ({renderedVideos.length})
            </button>
          </div>
        </div>

        {/* Clean Ingest Panel */}
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-xs">
          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          {busyAction ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-orange-600" />
              <p className="mt-3 text-xs font-medium text-zinc-700">{busyAction}</p>
            </div>
          ) : (
            <form onSubmit={handleYoutubeSubmit} className="space-y-3.5">
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <div className="flex flex-1 items-center rounded-xl border border-zinc-200 bg-[#FAFAF9] px-3 py-1 transition focus-within:border-zinc-900 focus-within:bg-white">
                  <input
                    type="url"
                    value={ytUrl}
                    onChange={(e) => setYtUrl(e.target.value)}
                    placeholder="Tempel tautan YouTube (https://www.youtube.com/watch?v=...)"
                    className="w-full bg-transparent py-1.5 text-sm text-zinc-950 placeholder-zinc-400 outline-none"
                  />
                  <button
                    type="submit"
                    className="ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700"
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
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-medium text-zinc-800 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50"
                >
                  <Upload className="h-3.5 w-3.5 text-zinc-500" />
                  Unggah MP4
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[11px] font-medium text-zinc-500">Fokus:</span>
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
                            ? 'bg-zinc-950 font-medium text-white'
                            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 text-[11px] font-medium text-zinc-500">Durasi:</span>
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
                            ? 'bg-zinc-950 font-medium text-white'
                            : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                        }`}
                      >
                        {len.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Rentang Scan Livestream (Menit Mulai - Selesai) */}
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-[#FAFAF9] px-2.5 py-1 text-[11px] text-zinc-500">
                    <Clock className="h-3 w-3 text-zinc-400" />
                    <span>Scan menit:</span>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={scanStartMin}
                      onChange={(e) => setScanStartMin(e.target.value)}
                      className="w-12 rounded bg-white px-1 py-0.5 text-center font-mono text-[11px] text-zinc-900 outline-none ring-1 ring-zinc-200 [appearance:textfield] focus:ring-zinc-900 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                    <span>s/d</span>
                    <input
                      type="number"
                      min="0"
                      placeholder="Auto"
                      value={scanEndMin}
                      onChange={(e) => setScanEndMin(e.target.value)}
                      className="w-14 rounded bg-white px-1 py-0.5 text-center font-mono text-[11px] text-zinc-900 outline-none ring-1 ring-zinc-200 [appearance:textfield] focus:ring-zinc-900 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                    />
                  </div>

                  <input
                    type="text"
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="Topik khusus (opsional)..."
                    className="w-full rounded-lg border border-zinc-200 bg-[#FAFAF9] px-3 py-1.5 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-zinc-900 focus:bg-white sm:w-48"
                  />
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Projects or Saved Rendered MP4 Gallery */}
        {activeTab === 'videos' ? (
          <section className="space-y-4">
            {loadingList ? (
              <div className="flex items-center justify-center py-14">
                <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
              </div>
            ) : renderedVideos.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center">
                <p className="text-sm font-medium text-zinc-800">Belum ada hasil video MP4 yang dirender.</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Buka salah satu proyek di Studio lalu klik Export MP4 — semua hasil render akan tersimpan permanen di sini.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {renderedVideos.map((vid) => (
                  <div
                    key={`${vid.kind}_${vid.id}`}
                    className="flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs"
                  >
                    <div className="relative aspect-[9/16] max-h-72 w-full overflow-hidden bg-zinc-950">
                      <video
                        src={vid.output_url}
                        poster={vid.thumbnail_url || undefined}
                        controls
                        preload="metadata"
                        className="h-full w-full object-contain"
                      />
                      <span className="pointer-events-none absolute left-2 top-2 rounded bg-zinc-950/80 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        {vid.kind === 'compilation' ? `KOMPILASI (${vid.clip_count || 2})` : vid.aspect_ratio}
                      </span>
                    </div>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="line-clamp-1 text-[13px] font-semibold text-zinc-950">{vid.title}</div>
                        <div className="mt-0.5 truncate text-[11px] text-zinc-500">{vid.project_title}</div>
                        <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] text-zinc-400">
                          {vid.duration_sec > 0 && (
                            <>
                              <span>{formatDurationShort(vid.duration_sec)}</span>
                              <span>•</span>
                            </>
                          )}
                          <span>{formatBytes(vid.file_size_bytes)}</span>
                          <span>•</span>
                          <span>{formatDateId(vid.created_at)}</span>
                        </div>
                      </div>

                      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                        <a
                          href={vid.download_url}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-orange-700"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Unduh MP4
                        </a>
                        <div className="flex items-center gap-1.5">
                          <Link
                            to={`/studio/${vid.project_id}`}
                            className="text-xs font-medium text-zinc-700 hover:text-orange-600"
                          >
                            Studio
                          </Link>
                          {vid.kind === 'compilation' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCompiledVideo(vid.id, vid.title)}
                              className="rounded-md p-1 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600"
                              title="Hapus kompilasi"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : (
        <section className="space-y-4">
          {projects.length > 0 && (
            <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1 sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari judul proyek..."
                  className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pl-8 pr-3 text-xs text-zinc-900 placeholder-zinc-400 outline-none focus:border-zinc-900"
                />
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5">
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
                        ? 'bg-zinc-950 font-medium text-white'
                        : 'text-zinc-500 hover:text-zinc-950'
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
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-12 text-center">
              <p className="text-sm font-medium text-zinc-800">Belum ada proyek.</p>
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
                <div className="rounded-2xl border border-dashed border-zinc-300 bg-white p-10 text-center">
                  <p className="text-xs text-zinc-500">Tidak ada proyek yang cocok dengan pencarian.</p>
                </div>
              );
            }
            return (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filtered.map((prj) => (
                  <div
                    key={prj.id}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs transition hover:border-zinc-300 hover:shadow-md"
                  >
                    <Link to={`/studio/${prj.id}`} className="relative aspect-video overflow-hidden bg-zinc-900">
                      {prj.thumbnail_url ? (
                        <img
                          src={prj.thumbnail_url}
                          alt={prj.title}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-zinc-600">
                          <Film className="h-7 w-7" />
                        </div>
                      )}
                      <div className="absolute bottom-2 right-2 rounded bg-zinc-950/85 px-1.5 py-0.5 font-mono text-[10px] text-white">
                        {formatDurationShort(prj.duration_sec)}
                      </div>
                    </Link>

                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <Link
                          to={`/studio/${prj.id}`}
                          className="line-clamp-1 text-[13px] font-semibold text-zinc-950 hover:text-orange-600"
                        >
                          {prj.title}
                        </Link>
                        {(prj.channel_name || prj.analysis?.content_type) && (
                          <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                            {prj.channel_name}
                            {prj.channel_name && prj.analysis?.content_type ? ' • ' : ''}
                            {prj.analysis?.content_type}
                          </div>
                        )}
                        <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] text-zinc-400">
                          <span>{prj.clip_count || 0} klip</span>
                          <span>•</span>
                          <span>{prj.rendered_count || 0} MP4</span>
                          <span>•</span>
                          <span>{formatDateId(prj.created_at)}</span>
                        </div>
                      </div>

                      <div className="mt-3.5 flex items-center justify-between border-t border-zinc-100 pt-3">
                        <Link
                          to={`/studio/${prj.id}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-900 hover:text-orange-600"
                        >
                          Buka Studio
                          <ArrowRight className="h-3 w-3" />
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleDeleteProject(prj.id, prj.title)}
                          className="rounded-md p-1 text-zinc-400 transition hover:bg-rose-50 hover:text-rose-600"
                          title="Hapus proyek"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </section>
        )}
      </div>
    </AppShell>
  );
}
