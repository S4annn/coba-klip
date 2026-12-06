import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Film,
  Gamepad2,
  Loader2,
  Mic,
  Play,
  Scissors,
  SlidersHorizontal,
  Upload,
} from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Project } from '../types';

interface DemoPreset {
  id: 'gaming' | 'podcast' | 'karaoke';
  label: string;
  category: string;
  timecode: string;
  duration: string;
  clipTitle: string;
  topTitle: string;
  subtitleLines: string[];
  activeIdx: number;
  handle: string;
  scores: { total: number; hook: number; retention: number; share: number };
  reason: string;
  caption: string;
}

const DEMO_PRESETS: DemoPreset[] = [
  {
    id: 'gaming',
    label: 'Gaming Split',
    category: 'Lucu',
    timecode: '01:14:22 → 01:15:04',
    duration: '42d',
    clipTitle: 'Kaget pas pintu rahasia kebuka',
    topTitle: 'Ketik 1 kalo lu kaget liat tempatnya',
    subtitleLines: ['GILA', 'INI', 'SERIUSAN?'],
    activeIdx: 2,
    handle: '@cobaklip.id',
    scores: { total: 96, hook: 97, retention: 95, share: 96 },
    reason: 'Facecam streamer otomatis disusun di atas, gameplay penuh di bawah, plus Teaser Hook 3 detik di awal.',
    caption: 'Beneran gak nyangka ada ruang rahasia di situ #gamingindo #livestream #cobaklip',
  },
  {
    id: 'podcast',
    label: 'Podcast Clean',
    category: 'Informatif',
    timecode: '00:28:10 → 00:29:05',
    duration: '55d',
    clipTitle: 'Kenapa bisnis sering boncos di bulan ke-3',
    topTitle: '',
    subtitleLines: ['BANYAK YANG SALAH', 'HITUNG ARUS KAS', 'DI BULAN KETIGA'],
    activeIdx: 1,
    handle: '@podcastbisnis',
    scores: { total: 93, hook: 92, retention: 96, share: 91 },
    reason: 'Kamera stabil tanpa zoom berlebihan, jeda diam dibuang otomatis (Magic Cut), dan subtitle bersih.',
    caption: 'Simpan dulu sebelum buka usaha pertama kamu. Poin ketiga paling sering kejadian. #bisnis #podcastindo',
  },
  {
    id: 'karaoke',
    label: 'Whisper Karaoke',
    category: 'Opini',
    timecode: '00:41:05 → 00:41:43',
    duration: '38d',
    clipTitle: 'Skill yang paling dicari 2 tahun ke depan',
    topTitle: 'Jangan cuma ikut tren, kuasai ini',
    subtitleLines: ['YANG', 'MENANG', 'BUKAN'],
    activeIdx: 1,
    handle: '@kreatorpro',
    scores: { total: 91, hook: 94, retention: 90, share: 89 },
    reason: 'Transkrip Groq Whisper presisi milidetik per kata, menyala real-time mengikuti suara tanpa delay.',
    caption: 'Setuju gak sama pendapat ini? Tulis di komentar #karir #edukasi #reelsindo',
  },
];

const COLOR_DEMO: Record<'natural' | 'crisp' | 'vivid' | 'cinema' | 'bw', { label: string; filter: string }> = {
  natural: { label: 'Natural', filter: 'none' },
  crisp: { label: 'Crisp', filter: 'contrast(1.08) saturate(1.1)' },
  vivid: { label: 'Vivid', filter: 'contrast(1.14) saturate(1.38) brightness(1.04)' },
  cinema: { label: 'Cinema', filter: 'contrast(1.18) saturate(0.85) sepia(0.1)' },
  bw: { label: 'B&W', filter: 'grayscale(1) contrast(1.22)' },
};

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Tempel tautan atau unggah MP4',
    desc: 'Scan seluruh video atau pilih rentang menit tertentu dari livestream 5 jam tanpa mengunduh penuh, atau unggah MP4 lokal + transkrip otomatis Whisper.',
  },
  {
    step: '02',
    title: 'Edit presisi di Dark Room Studio',
    desc: 'Atur Gaming Facecam+Gameplay Split, Karaoke kata-per-kata, Teaser Hook 3–5d di awal, Magic Cut hapus hening, dan terapkan gaya ke semua klip dalam 1 klik.',
  },
  {
    step: '03',
    title: 'Ekspor MP4, Kompilasi & .SRT',
    desc: 'Render via FFmpeg H.264 + AAC lengkap dengan metadata author/copyright, gabungkan beberapa klip jadi kompilasi, atau unduh .SRT + terjemahan ID/EN.',
  },
];

const USE_CASES = [
  {
    id: 'stream',
    label: 'Livestream & Gaming',
    headline: 'Pisahkan facecam ke atas & gameplay ke bawah dalam satu klik.',
    desc: 'Pilih rentang menit dari siaran 5 jam, atur kotak facecam streamer di pojok layar, aktifkan Teaser Hook 3 detik di depan, lalu terapkan layout yang sama ke seluruh klip sesi.',
    recommended: [
      ['Layout Frame', 'Gaming Split (Cam + Game)'],
      ['Retensi Awal', 'Teaser Hook 3.5 detik'],
      ['Subtitle', 'Karaoke Whisper per Kata'],
      ['Export Massal', 'Batch & Kompilasi MP4'],
    ],
  },
  {
    id: 'podcast',
    label: 'Podcast & Talkshow',
    headline: 'Potong argumen utuh dengan framing bersih tanpa zoom ngaco.',
    desc: 'Default kamera statis menjaga komposisi tetap sinematik. Aktifkan Magic Cut untuk membuang jeda diam otomatis dan gunakan gaya Podcast Clean bebas tumpang tindih.',
    recommended: [
      ['Kamera', 'Statis Bersih / Split 2 Orang'],
      ['Tempo', 'Magic Cut Hapus Hening'],
      ['Gaya Subtitle', 'Podcast Clean + Cinema Grade'],
      ['Terjemahan', 'Auto-Translate ID ↔ EN'],
    ],
  },
  {
    id: 'edukasi',
    label: 'Edukasi & Bisnis',
    headline: 'Ubah webinar & kelas panjang jadi seri micro-content padat.',
    desc: 'Cari kata kunci langsung di Tab Transkrip, potong jadi klip 30–60 detik, tambahkan Progress Bar retensi, dan ekspor file .SRT jika butuh finishing tambahan di CapCut/Premiere.',
    recommended: [
      ['Fokus Analisa', 'Informatif / Custom Prompt'],
      ['Target Durasi', '30–60 detik'],
      ['Branding', 'Brand Kit Tersimpan + @handle'],
      ['Output', '1080p MP4 + .SRT + Caption AI'],
    ],
  },
  {
    id: 'agensi',
    label: 'Agensi & Clipper',
    headline: 'Produksi puluhan klip klien setiap hari dengan konsistensi penuh.',
    desc: 'Simpan Brand Kit per channel klien, terapkan gaya ke semua klip sekaligus, isi metadata Author/Copyright unik di file MP4, dan gabungkan momen terbaik jadi video kompilasi.',
    recommended: [
      ['Template', 'Simpan Brand Kit Multi-Klien'],
      ['Aksi Massal', 'Terapkan ke Semua Klip'],
      ['Metadata MP4', 'Custom Author & Copyright'],
      ['Anti-Blokir', 'Dukungan cookies.txt & Docker'],
    ],
  },
];

const FAQS = [
  {
    q: 'Apakah video YouTube panjang (3–6 jam) harus diunduh seluruhnya dulu?',
    a: 'Tidak. CobaKlip membaca metadata, heatmap Most-Replayed, transkrip, atau langsung menganalisa rentang menit pilihanmu. Pengunduhan segmen video hanya terjadi untuk potongan detik klip yang kamu render ke MP4.',
  },
  {
    q: 'Bagaimana cara mendapatkan subtitle paling sinkron untuk MP4 lokal maupun YouTube?',
    a: 'CobaKlip membaca timestamp per kata (tOffsetMs) YouTube sekaligus mendukung Groq Whisper Large V3 Turbo di Pengaturan. Dengan Groq Whisper, video MP4 upload lokal maupun klip YouTube tanpa CC langsung mendapat subtitle presisi milidetik per kata lengkap dengan animasi karaoke.',
  },
  {
    q: 'Apakah CobaKlip bisa membuat layout Facecam di atas & Gameplay di bawah?',
    a: 'Ya. Di tab Gaya & Frame pada Studio tersedia mode Gaming Split. Kamu cukup pilih posisi pojok facecam (atau atur slider X/Y/lebar/tinggi) dengan live preview, lalu klik "Terapkan ke Semua Klip" agar konsisten satu sesi.',
  },
  {
    q: 'Apakah bisa dipakai di server sendiri / Docker agar render MP4 100% gratis?',
    a: 'Bisa. Repositori CobaKlip sudah dilengkapi Dockerfile & docker-compose.yml berisi Node.js, FFmpeg, dan yt-dlp sehingga kamu bisa langsung menjalankannya secara penuh di komputer lokal maupun VPS sendiri.',
  },
];

export function LandingPage() {
  const { user, loginDemo } = useAuth();
  const navigate = useNavigate();

  const [heroUrl, setHeroUrl] = useState('');
  const [clipFocus, setClipFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [clipLength, setClipLength] = useState<'auto' | 'short' | 'medium' | 'long' | 'xl'>('auto');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroErr, setHeroErr] = useState('');

  const [activePresetId, setActivePresetId] = useState<DemoPreset['id']>('gaming');
  const [demoColor, setDemoColor] = useState<keyof typeof COLOR_DEMO>('crisp');
  const [demoSpeed, setDemoSpeed] = useState<number>(1.05);
  const [activeUseCase, setActiveUseCase] = useState<string>('stream');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const activePreset = DEMO_PRESETS.find((p) => p.id === activePresetId) || DEMO_PRESETS[0];
  const currentUseCase = USE_CASES.find((u) => u.id === activeUseCase) || USE_CASES[0];

  const handleHeroSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = heroUrl.trim();
    setHeroErr('');

    if (!url) {
      navigate(user ? '/dashboard' : '/daftar');
      return;
    }

    setHeroBusy(true);
    try {
      if (!user) {
        await loginDemo();
      }
      const res = await api.post<{ project: Project }>('/api/projects/youtube', {
        url,
        clipFocus,
        clipLength,
      });
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setHeroErr(err.message || 'Gagal membaca tautan YouTube.');
    } finally {
      setHeroBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAF9] text-zinc-950">
      <Navbar />

      {/* HERO: Clean Editorial Paper Surface + Tool-First Ingest */}
      <section className="border-b border-zinc-200/80">
        <div className="mx-auto max-w-5xl px-4 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-20">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
              <span className="font-semibold text-orange-600">Shorts · TikTok · Reels</span>
              <span aria-hidden="true" className="text-zinc-300">/</span>
              <span>YouTube &amp; MP4 Lokal</span>
            </div>

            <h1 className="mt-4 text-3xl font-semibold leading-[1.06] tracking-tight text-zinc-950 sm:text-[54px]">
              Potong video panjang jadi klip siap unggah.
            </h1>

            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-600 sm:text-base">
              Tempel tautan YouTube atau unggah MP4. Dapatkan momen terbaik dengan Gaming Split, subtitle Karaoke Groq Whisper presisi kata, Teaser Hook, dan Magic Cut dalam satu studio.
            </p>
          </div>

          {/* Working Ingest Bar */}
          <form onSubmit={handleHeroSubmit} className="mt-8 max-w-3xl">
            <div className="rounded-2xl border border-zinc-200 bg-white p-2.5 shadow-[0_8px_30px_rgba(9,9,11,0.06)]">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex flex-1 items-center rounded-xl border border-zinc-200 bg-[#FAFAF9] px-3.5 py-1 transition focus-within:border-zinc-900 focus-within:bg-white">
                  <input
                    type="url"
                    value={heroUrl}
                    onChange={(e) => setHeroUrl(e.target.value)}
                    placeholder="Tempel tautan YouTube (https://www.youtube.com/watch?v=...)"
                    className="w-full bg-transparent py-2 text-sm text-zinc-950 placeholder-zinc-400 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={heroBusy}
                    className="ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-60"
                  >
                    {heroBusy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <>
                        Buat Klip
                        <ArrowRight className="h-3.5 w-3.5" />
                      </>
                    )}
                  </button>
                </div>

                <Link
                  to={user ? '/dashboard' : '/daftar'}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 transition hover:border-zinc-300 hover:bg-zinc-50"
                >
                  <Upload className="h-3.5 w-3.5 text-zinc-500" />
                  Unggah MP4
                </Link>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-zinc-100 px-1 pt-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[11px] font-medium text-zinc-500">Fokus:</span>
                  {[
                    { id: 'auto', label: 'Otomatis' },
                    { id: 'funny', label: 'Lucu' },
                    { id: 'informative', label: 'Informatif' },
                    { id: 'debate', label: 'Opini' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setClipFocus(item.id as any)}
                      className={`rounded-md px-2.5 py-1 text-[11px] transition ${
                        clipFocus === item.id
                          ? 'bg-zinc-950 font-medium text-white'
                          : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                      }`}
                    >
                      {item.label}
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
            </div>

            {heroErr && <p className="mt-3 text-xs font-medium text-rose-600">{heroErr}</p>}
            {heroBusy && (
              <p className="mt-3 font-mono text-xs text-zinc-600">
                Membaca metadata, transkrip, dan memilih momen terbaik...
              </p>
            )}
          </form>

          {/* Technical Spec Strip */}
          <div className="mt-12 grid grid-cols-2 gap-6 border-t border-zinc-200 pt-7 sm:grid-cols-4">
            {[
              ['Layout Pro', 'Gaming Split, Blur BG & Crop'],
              ['Transkrip Presisi', 'Groq Whisper + Karaoke Kata'],
              ['Retensi Otomatis', 'Teaser Hook 3–5d & Magic Cut'],
              ['Output Lengkap', 'MP4, Kompilasi & Export .SRT'],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="text-[11px] font-medium text-zinc-500">{k}</div>
                <div className="mt-1 text-[13px] font-semibold text-zinc-900">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INTERACTIVE DARK-ROOM STUDIO PREVIEW (Nested Dark Stage inside Light Page) */}
      <section id="preview" className="border-b border-zinc-200/80 py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-wider text-orange-600">Preview Interaktif</span>
              <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
                Ruang edit gelap yang fokus pada akurasi warna &amp; subtitle
              </h2>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs shadow-2xs">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setActivePresetId(preset.id)}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    activePresetId === preset.id ? 'bg-zinc-950 text-white' : 'text-zinc-500 hover:text-zinc-950'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Dark Pro Grading Room Window */}
          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#0C0C0E] text-zinc-100 shadow-[0_24px_60px_rgba(9,9,11,0.18)]">
            <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-950 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
                <span className="ml-2 font-mono text-[11px] text-zinc-400">studio.cobaklip.id</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] text-zinc-400">
                <span className="hidden sm:inline">{activePreset.timecode}</span>
                <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-200">
                  9:16 • {demoSpeed}x
                </span>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              {/* Left: Clip Queue */}
              <div className="border-b border-zinc-800/80 bg-[#0B0B0D] p-3.5 lg:col-span-4 lg:border-b-0 lg:border-r">
                <div className="mb-2.5 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Momen Terpilih AI</span>
                  <span className="font-mono">3 klip</span>
                </div>
                <div className="space-y-1.5">
                  {DEMO_PRESETS.map((item, idx) => {
                    const selected = item.id === activePresetId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActivePresetId(item.id)}
                        className={`w-full rounded-lg border p-3 text-left transition ${
                          selected
                            ? 'border-orange-500/60 bg-zinc-900 text-white'
                            : 'border-zinc-800/70 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-1 text-xs font-medium">
                            {idx + 1}. {item.clipTitle}
                          </span>
                          <span className="font-mono text-[11px] text-orange-400">{item.scores.total}</span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-300">
                            {item.category}
                          </span>
                          <span>{item.duration}</span>
                          <span>• {item.label}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3.5 rounded-lg border border-zinc-800/90 bg-zinc-950 p-3">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-400">Analisa Momen</span>
                    <span className="font-mono font-medium text-white">{activePreset.scores.total}/100</span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {[
                      ['Hook', activePreset.scores.hook],
                      ['Retensi', activePreset.scores.retention],
                      ['Share', activePreset.scores.share],
                    ].map(([label, val]) => (
                      <div key={label as string}>
                        <div className="flex justify-between font-mono text-[10px] text-zinc-500">
                          <span>{label}</span>
                          <span className="text-zinc-300">{val}</span>
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-zinc-800">
                          <div className="h-full rounded-full bg-orange-500" style={{ width: `${val}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 border-t border-zinc-800/80 pt-2 text-[11px] leading-relaxed text-zinc-400">
                    {activePreset.reason}
                  </p>
                </div>
              </div>

              {/* Center: Interactive 9:16 Viewport */}
              <div className="flex flex-col items-center justify-center bg-[#070709] p-6 lg:col-span-4">
                <div className="relative aspect-[9/16] w-full max-w-[230px] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950 shadow-2xl">
                  <div
                    className="absolute inset-0 transition-all duration-300"
                    style={{ filter: COLOR_DEMO[demoColor].filter }}
                  >
                    {activePreset.id === 'gaming' ? (
                      <div className="flex h-full flex-col">
                        <div className="relative flex h-[38%] flex-col justify-between border-b-2 border-black bg-[linear-gradient(135deg,#2a1f1d_0%,#18181b_100%)] p-2.5">
                          <div className="flex items-center justify-between font-mono text-[8px] text-orange-400">
                            <span>FACECAM • 38%</span>
                            <span>1080p</span>
                          </div>
                          <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white/80">
                            <Gamepad2 className="h-3.5 w-3.5" />
                          </div>
                          <div />
                        </div>
                        <div className="relative flex flex-1 flex-col justify-between bg-[linear-gradient(180deg,#16202a_0%,#0c0e14_100%)] p-3">
                          <div className="font-mono text-[8px] text-zinc-400">GAMEPLAY • 62%</div>
                          <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white/80">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </div>
                          <div />
                        </div>
                      </div>
                    ) : (
                      <div className="flex h-full flex-col justify-between bg-[linear-gradient(180deg,#1d1e24_0%,#111216_50%,#09090b_100%)] p-4">
                        <div className="flex items-center justify-between font-mono text-[8px] text-zinc-400">
                          <span>STATIS • 9:16</span>
                          <span>{activePreset.duration}</span>
                        </div>
                        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/35 text-white/75">
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        </div>
                        <div />
                      </div>
                    )}
                  </div>

                  {activePreset.topTitle && (
                    <div
                      className={`pointer-events-none absolute inset-x-4 z-10 text-center ${
                        activePreset.id === 'gaming' ? 'top-[9%]' : 'top-[13%]'
                      }`}
                    >
                      <p
                        className="text-balance text-[12px] font-bold leading-snug text-white"
                        style={{
                          textShadow:
                            '0 2px 8px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                        }}
                      >
                        {activePreset.topTitle}
                      </p>
                    </div>
                  )}

                  <div
                    className={`pointer-events-none absolute inset-x-0 z-10 text-center font-mono text-[9px] text-white/75 ${
                      activePreset.id === 'gaming' ? 'top-[40%]' : 'top-3'
                    }`}
                  >
                    {activePreset.handle}
                  </div>

                  <div className="pointer-events-none absolute inset-x-3 bottom-[18%] z-10 text-center">
                    {activePreset.id === 'podcast' ? (
                      <div className="flex flex-col items-center leading-[1.08]">
                        {activePreset.subtitleLines.map((ln, idx) => (
                          <span
                            key={ln}
                            className={`text-[14px] font-black uppercase tracking-tight ${
                              idx === activePreset.activeIdx ? 'scale-105 text-white' : 'text-zinc-400/60'
                            }`}
                            style={{ textShadow: '0 3px 10px rgba(0,0,0,0.95)' }}
                          >
                            {ln}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <div className="inline-flex flex-wrap justify-center gap-1.5">
                        {activePreset.subtitleLines.map((w, idx) => (
                          <span
                            key={w}
                            className={`text-[16px] font-black uppercase leading-none ${
                              idx === activePreset.activeIdx ? 'scale-110 text-[#FFE600]' : 'text-white'
                            }`}
                            style={{
                              textShadow:
                                '0 3px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000',
                            }}
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Live Controls */}
              <div className="flex flex-col justify-between border-t border-zinc-800/80 bg-[#0B0B0D] p-4 lg:col-span-4 lg:border-l lg:border-t-0">
                <div className="space-y-4">
                  <div>
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Color Grading Preset</span>
                      <span className="font-mono text-zinc-500">{COLOR_DEMO[demoColor].label}</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {(Object.keys(COLOR_DEMO) as (keyof typeof COLOR_DEMO)[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setDemoColor(key)}
                          className={`rounded-md border py-1.5 text-[10px] font-medium transition ${
                            demoColor === key
                              ? 'border-orange-500 bg-zinc-900 text-white'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {COLOR_DEMO[key].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="text-zinc-400">Kecepatan Klip</span>
                      <span className="font-mono text-zinc-500">Subtitle ikut sinkron</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[1, 1.05, 1.15, 1.25].map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setDemoSpeed(sp)}
                          className={`rounded-md border py-1.5 font-mono text-[11px] transition ${
                            demoSpeed === sp
                              ? 'border-orange-500 bg-zinc-900 text-white'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                          }`}
                        >
                          {sp}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-lg border border-zinc-800/90 bg-zinc-950 p-3">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-300">Caption AI Siap Posting</span>
                      <span className="font-mono text-[10px] text-orange-400">Otomatis</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{activePreset.caption}</p>
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-zinc-800/80 pt-4">
                  <Link
                    to={user ? '/dashboard' : '/daftar'}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-orange-600 py-2 text-xs font-medium text-white transition hover:bg-orange-500"
                  >
                    Buka di Studio
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 font-mono text-[10px] text-zinc-400">
                    MP4 + .SRT
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-STEP WORKFLOW */}
      <section className="border-b border-zinc-200/80 py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="grid gap-4 md:grid-cols-3">
            {WORKFLOW_STEPS.map((s) => (
              <div key={s.step} className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
                <span className="font-mono text-xs font-semibold text-orange-600">{s.step}</span>
                <h3 className="mt-3 text-[15px] font-semibold text-zinc-950">{s.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-600">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BENTO CAPABILITIES */}
      <section id="kemampuan" className="border-b border-zinc-200/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="max-w-xl">
            <span className="font-mono text-[11px] uppercase tracking-wider text-orange-600">Fitur Studio Pro</span>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
              Dibuat khusus untuk alur kerja clipper Indonesia
            </h2>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {/* Bento 1: Gaming Split */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
              <div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600">
                  <Gamepad2 className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-zinc-950">Gaming Mode: Facecam Atas + Gameplay Bawah</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Atur kotak posisi webcam streamer di pojok layar dengan live preview, susun otomatis ke bagian atas 9:16 sementara gameplay penuh di bawah, lalu klik <strong>Terapkan ke Semua Klip</strong>.
                </p>
              </div>
              <div className="mt-5 flex flex-wrap gap-1.5">
                {['Preset 4 Pojok', 'Slider X/Y/W/H', 'Porsi Cam 30–45%', 'Terapkan Massal'].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-zinc-200 bg-[#FAFAF9] px-2.5 py-1 font-mono text-[10.5px] text-zinc-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* Bento 2: Groq Whisper + Karaoke */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
              <div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600">
                  <Mic className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-zinc-950">Groq Whisper STT &amp; Karaoke Kata-per-Kata</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Transkripsi audio langsung pakai Groq Whisper Large V3 menghasilkan timestamp per kata akurat untuk upload MP4 lokal maupun YouTube tanpa CC, lengkap dengan sorotan karaoke &amp; terjemahan ID ↔ EN.
                </p>
              </div>
              <div className="mt-5 flex items-center justify-between rounded-xl border border-zinc-200 bg-[#FAFAF9] px-3.5 py-2.5 font-mono text-[11px] text-zinc-600">
                <span>whisper-large-v3-turbo</span>
                <span className="font-semibold text-emerald-700">Word-level sync</span>
              </div>
            </div>

            {/* Bento 3: Teaser Hook & Magic Cut */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
              <div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600">
                  <Scissors className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-zinc-950">Teaser Hook 3–5d &amp; Magic Cut Hapus Hening</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Tarik perhatian penonton sejak detik 00:00 dengan cuplikan klimaks di awal klip, lalu aktifkan Magic Cut agar jeda diam terpotong otomatis sementara subtitle tetap sinkron.
                </p>
              </div>
              <div className="mt-5 flex flex-wrap gap-1.5">
                {['Teaser Hook 3–5d', 'Magic Cut Hening', 'Kamera Statis Bersih', 'Fine-tune ±0.1d'].map((tag) => (
                  <span
                    key={tag}
                    className="rounded-md border border-zinc-200 bg-[#FAFAF9] px-2.5 py-1 font-mono text-[10.5px] text-zinc-700"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* Bento 4: Brand Kit, Kompilasi & Export */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
              <div>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-orange-200 bg-orange-50 text-orange-600">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-zinc-950">Brand Kit, Kompilasi Multi-Klip &amp; Export .SRT</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Simpan preset channel sendiri, gabungkan beberapa klip hasil render jadi 1 video kompilasi utuh, tambahkan metadata Author/Copyright, atau ekspor <code className="text-zinc-900">.SRT</code> + Caption AI.
                </p>
              </div>
              <div className="mt-5 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-[#FAFAF9] px-2.5 py-1.5 text-zinc-700">
                  <Film className="h-3 w-3 text-orange-600" />
                  kompilasi-final.mp4
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-[#FAFAF9] px-2.5 py-1.5 text-zinc-700">
                  <FileText className="h-3 w-3 text-orange-600" />
                  subtitle.srt
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="border-b border-zinc-200/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-8">
            <span className="font-mono text-[11px] uppercase tracking-wider text-orange-600">Untuk Setiap Kreator</span>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
              Preset yang menyesuaikan jenis kontenmu
            </h2>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-zinc-200 pb-4">
            {USE_CASES.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setActiveUseCase(u.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  activeUseCase === u.id
                    ? 'bg-zinc-950 text-white'
                    : 'border border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-950'
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>

          <div className="mt-6 grid gap-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs md:grid-cols-12">
            <div className="md:col-span-7">
              <h3 className="text-lg font-semibold text-zinc-950">{currentUseCase.headline}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-600">{currentUseCase.desc}</p>
              <Link
                to={user ? '/dashboard' : '/daftar'}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-orange-700"
              >
                Coba preset ini
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:col-span-5">
              {currentUseCase.recommended.map(([k, v]) => (
                <div key={k} className="rounded-xl border border-zinc-200 bg-[#FAFAF9] p-3">
                  <div className="text-[10px] font-medium text-zinc-500">{k}</div>
                  <div className="mt-1 text-xs font-semibold text-zinc-900">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="harga" className="border-b border-zinc-200/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-10 max-w-xl">
            <span className="font-mono text-[11px] uppercase tracking-wider text-orange-600">Paket &amp; Kredit</span>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">Harga transparan</h2>
            <p className="mt-2 text-sm text-zinc-600">
              Mulai gratis dengan 30 menit kredit. Gunakan kode <code className="font-semibold text-zinc-900">COBA20</code> untuk diskon 20% lewat QRIS atau Virtual Account.
            </p>
          </div>
          <PricingCards />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-b border-zinc-200/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-4">
              <h2 className="text-xl font-semibold tracking-tight text-zinc-950">Pertanyaan umum</h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                Hal yang paling sering ditanyakan sebelum mulai memotong klip di CobaKlip.
              </p>
            </div>
            <div className="divide-y divide-zinc-200 border-y border-zinc-200 md:col-span-8">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between py-4 text-left text-sm font-medium text-zinc-900 hover:text-orange-600"
                    >
                      <span className="pr-4">{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpen && <p className="pb-4 text-sm leading-relaxed text-zinc-600">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="border-b border-zinc-200/80 bg-white py-16">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
              Siap buat klip pertamamu di CobaKlip?
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600">
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                30 menit kredit gratis
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                Tanpa kartu kredit
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                Bisa langsung akun demo
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={user ? '/dashboard' : '/daftar'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-5 py-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700"
            >
              {user ? 'Buka Dashboard' : 'Mulai Gratis'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/harga"
              className="rounded-lg border border-zinc-200 bg-white px-4 py-2.5 text-xs font-medium text-zinc-800 transition hover:bg-zinc-50"
            >
              Lihat Paket
            </Link>
          </div>
        </div>
      </section>

      {/* STRUCTURED FOOTER */}
      <footer className="py-12">
        <div className="mx-auto grid max-w-5xl gap-8 px-4 text-xs text-zinc-500 sm:grid-cols-4 sm:px-6">
          <div className="sm:col-span-2">
            <BrandMark tone="light" />
            <p className="mt-3 max-w-xs leading-relaxed text-zinc-500">
              Studio pemotong video panjang menjadi klip pendek siap unggah untuk TikTok, Reels, dan YouTube Shorts.
            </p>
            <p className="mt-4 font-mono text-[11px] text-zinc-400">© {new Date().getFullYear()} CobaKlip</p>
          </div>

          <div>
            <div className="mb-3 font-semibold text-zinc-900">Produk</div>
            <ul className="space-y-2">
              <li>
                <a href="#preview" className="hover:text-zinc-950">
                  Preview Studio
                </a>
              </li>
              <li>
                <a href="#kemampuan" className="hover:text-zinc-950">
                  Fitur Pro
                </a>
              </li>
              <li>
                <Link to="/harga" className="hover:text-zinc-950">
                  Harga &amp; Paket
                </Link>
              </li>
              <li>
                <a href="#faq" className="hover:text-zinc-950">
                  Pertanyaan Umum
                </a>
              </li>
            </ul>
          </div>

          <div>
            <div className="mb-3 font-semibold text-zinc-900">Akun</div>
            <ul className="space-y-2">
              {user ? (
                <>
                  <li>
                    <Link to="/dashboard" className="hover:text-zinc-950">
                      Dashboard Proyek
                    </Link>
                  </li>
                  <li>
                    <Link to="/pengaturan" className="hover:text-zinc-950">
                      Pengaturan &amp; AI Key
                    </Link>
                  </li>
                  <li>
                    <Link to="/billing" className="hover:text-zinc-950">
                      Tagihan &amp; Invoice
                    </Link>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <Link to="/masuk" className="hover:text-zinc-950">
                      Masuk
                    </Link>
                  </li>
                  <li>
                    <Link to="/daftar" className="hover:text-zinc-950">
                      Daftar Gratis
                    </Link>
                  </li>
                </>
              )}
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
