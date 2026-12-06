import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Film,
  Loader2,
  Scissors,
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
  words: string[];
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
    clipTitle: 'Kaget pas lorong rahasia kebuka',
    topTitle: 'Ketik 1 kalo lu ikut kaget liat tempatnya',
    words: ['GILA', 'INI', 'SERIUSAN', 'ADA', 'JALAN?'],
    handle: '@cobaklip.id',
    scores: { total: 96, hook: 97, retention: 95, share: 96 },
    reason: 'Facecam streamer disusun 38% di atas, gameplay penuh di bawah, plus Teaser Hook 3.5 detik di detik 00:00.',
    caption: 'Beneran gak nyangka ada lorong rahasia di situ #gamingindo #livestream #cobaklip',
  },
  {
    id: 'podcast',
    label: 'Podcast Clean',
    category: 'Informatif',
    timecode: '00:28:10 → 00:29:05',
    duration: '55d',
    clipTitle: 'Kenapa bisnis sering boncos di bulan ke-3',
    topTitle: '',
    words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG', 'ARUS KAS'],
    handle: '@podcastbisnis',
    scores: { total: 94, hook: 93, retention: 96, share: 92 },
    reason: 'Framing statis bersih tanpa zoom berlebihan, jeda diam dibuang lewat Magic Cut, dan tipografi rapi.',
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
    words: ['YANG', 'MENANG', 'BUKAN', 'YANG', 'TERCEPAT'],
    handle: '@kreatorpro',
    scores: { total: 92, hook: 94, retention: 91, share: 90 },
    reason: 'Transkrip Groq Whisper presisi milidetik per kata, menyala real-time mengikuti suara tanpa delay.',
    caption: 'Setuju gak sama pendapat ini? Tulis di komentar #karir #edukasi #reelsindo',
  },
];

const COLOR_DEMO: Record<'natural' | 'crisp' | 'vivid' | 'cinema' | 'bw', { label: string; filter: string }> = {
  natural: { label: 'Natural', filter: 'none' },
  crisp: { label: 'Crisp', filter: 'contrast(1.07) saturate(1.1)' },
  vivid: { label: 'Vivid', filter: 'contrast(1.13) saturate(1.32) brightness(1.03)' },
  cinema: { label: 'Cinema', filter: 'contrast(1.15) saturate(0.88) sepia(0.08)' },
  bw: { label: 'B&W', filter: 'grayscale(1) contrast(1.2)' },
};

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Tempel tautan atau unggah MP4',
    desc: 'Pilih seluruh video atau rentang menit tertentu dari livestream 5 jam tanpa unduh penuh. File MP4 lokal langsung ditranskrip otomatis via Groq Whisper.',
  },
  {
    step: '02',
    title: 'Edit presisi di Dark Room Studio',
    desc: 'Atur Gaming Split, Karaoke per kata, Teaser Hook 3–5d, dan Magic Cut hapus hening. Terapkan gaya yang sama ke seluruh klip hanya dalam 1 klik.',
  },
  {
    step: '03',
    title: 'Ekspor MP4, Kompilasi & .SRT',
    desc: 'Render H.264 + AAC dengan metadata Author/Copyright, gabungkan beberapa klip jadi kompilasi utuh, atau ekspor .SRT + terjemahan ID ↔ EN.',
  },
];

const USE_CASES = [
  {
    id: 'stream',
    label: 'Livestream & Gaming',
    headline: 'Pisahkan facecam ke atas & gameplay ke bawah dalam satu klik.',
    desc: 'Tentukan rentang menit dari siaran 5 jam, pilih posisi pojok webcam streamer, aktifkan Teaser Hook 3.5 detik di awal, lalu terapkan ke semua klip sesi.',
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
    headline: 'Potong argumen utuh dengan framing statis yang sinematik.',
    desc: 'Default kamera stabil menjaga komposisi tetap nyaman ditonton. Aktifkan Magic Cut untuk membuang jeda diam otomatis dengan gaya Podcast Clean.',
    recommended: [
      ['Kamera', 'Statis Bersih / Split 2 Orang'],
      ['Tempo', 'Magic Cut Hapus Hening'],
      ['Gaya Subtitle', 'Podcast Clean + Cinema'],
      ['Terjemahan', 'Auto-Translate ID ↔ EN'],
    ],
  },
  {
    id: 'edukasi',
    label: 'Edukasi & Bisnis',
    headline: 'Ubah webinar & kelas panjang jadi seri micro-content padat.',
    desc: 'Cari kutipan langsung di Tab Transkrip, potong jadi klip 30–60 detik, aktifkan Progress Bar retensi, dan ekspor .SRT jika butuh finishing di CapCut.',
    recommended: [
      ['Fokus Analisa', 'Informatif / Topik Khusus'],
      ['Target Durasi', '30–60 detik'],
      ['Branding', 'Brand Kit + @handle'],
      ['Output', '1080p MP4 + .SRT + Caption'],
    ],
  },
  {
    id: 'agensi',
    label: 'Agensi & Clipper',
    headline: 'Produksi puluhan klip klien setiap hari dengan konsistensi penuh.',
    desc: 'Simpan Brand Kit per channel klien, terapkan gaya ke semua klip sekaligus, isi metadata Author/Copyright di MP4, dan gabungkan klip jadi video kompilasi.',
    recommended: [
      ['Template', 'Brand Kit Multi-Klien'],
      ['Aksi Massal', 'Terapkan ke Semua Klip'],
      ['Metadata MP4', 'Author & Copyright Custom'],
      ['Self-Host', 'cookies.txt & Docker Ready'],
    ],
  },
];

const FAQS = [
  {
    q: 'Apakah video YouTube panjang (3–6 jam) harus diunduh seluruhnya dulu?',
    a: 'Tidak. CobaKlip membaca metadata, grafik Most-Replayed, transkrip, atau langsung menganalisa rentang menit pilihanmu. Pengunduhan segmen video hanya terjadi untuk potongan detik klip yang kamu render ke MP4.',
  },
  {
    q: 'Bagaimana cara mendapatkan subtitle paling sinkron untuk MP4 lokal maupun YouTube?',
    a: 'CobaKlip membaca timestamp per kata (tOffsetMs) YouTube sekaligus mendukung Groq Whisper Large V3 Turbo di Pengaturan. Video MP4 upload lokal maupun YouTube tanpa CC langsung mendapat subtitle akurat hingga milidetik per kata lengkap dengan animasi karaoke.',
  },
  {
    q: 'Apakah bisa mengatur posisi Facecam di atas dan Gameplay di bawah?',
    a: 'Bisa. Di tab Gaya & Frame pada Studio tersedia mode Gaming Split dengan 4 preset pojok serta slider X/Y/lebar/porsi atas dan panduan visual langsung, lalu tinggal klik "Terapkan ke Semua Klip".',
  },
  {
    q: 'Apakah bisa dijalankan di komputer sendiri atau VPS dengan Docker?',
    a: 'Ya. Repositori CobaKlip sudah dilengkapi Dockerfile & docker-compose.yml berisi Node.js, FFmpeg, dan yt-dlp sehingga render MP4 penuh, Whisper, dan kompilasi bisa berjalan mandiri 100%.',
  },
];

const WHISPER_TOKENS = [
  { t: '0.42s', word: 'Gila' },
  { t: '0.78s', word: 'ini' },
  { t: '1.12s', word: 'seriusan' },
  { t: '1.68s', word: 'ada' },
  { t: '1.96s', word: 'lorong' },
  { t: '2.40s', word: 'rahasia?' },
];

export function LandingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [heroUrl, setHeroUrl] = useState('');
  const [clipFocus, setClipFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [clipLength, setClipLength] = useState<'auto' | 'short' | 'medium' | 'long' | 'xl'>('auto');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroErr, setHeroErr] = useState('');

  const [activePresetId, setActivePresetId] = useState<DemoPreset['id']>('gaming');
  const [demoColor, setDemoColor] = useState<keyof typeof COLOR_DEMO>('crisp');
  const [demoSpeed, setDemoSpeed] = useState<number>(1.05);
  const [demoProgressBar, setDemoProgressBar] = useState(true);
  const [demoTeaser, setDemoTeaser] = useState(true);
  const [karaokeTick, setKaraokeTick] = useState(0);
  const [activeUseCase, setActiveUseCase] = useState<string>('stream');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setKaraokeTick((n) => n + 1);
    }, 680);
    return () => window.clearInterval(id);
  }, []);

  const activePreset = DEMO_PRESETS.find((p) => p.id === activePresetId) || DEMO_PRESETS[0];
  const currentUseCase = USE_CASES.find((u) => u.id === activeUseCase) || USE_CASES[0];
  const activeWordIdx = karaokeTick % activePreset.words.length;
  const whisperActiveIdx = karaokeTick % WHISPER_TOKENS.length;

  const handleHeroSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = heroUrl.trim();
    setHeroErr('');

    if (!url) {
      navigate(user ? '/dashboard' : '/daftar');
      return;
    }

    if (!user) {
      navigate(`/daftar?yt=${encodeURIComponent(url)}`);
      return;
    }

    setHeroBusy(true);
    try {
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

      {/* HERO: Asymmetric 12-Column Editorial Split + Real Visual Transformation */}
      <section className="overflow-hidden border-b border-zinc-200/80">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-18 pt-12 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:pb-24 lg:pt-18">
          {/* Left 6 Cols: Editorial Copy + Tool-First Ingest */}
          <div className="lg:col-span-6">
            <div className="flex items-center gap-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
              <span className="h-2 w-2 rounded-full bg-orange-600" />
              <span className="font-semibold text-zinc-900">CobaKlip Studio</span>
              <span className="text-zinc-300">/</span>
              <span>Shorts · TikTok · Reels</span>
            </div>

            <h1 className="mt-5 text-[38px] font-bold leading-[1.03] tracking-tight text-zinc-950 sm:text-[54px]">
              Satu video panjang, jadi klip{' '}
              <span className="font-serif-editorial font-normal italic text-orange-600">siap tayang.</span>
            </h1>

            <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-zinc-600 sm:text-[16px]">
              Tempel link YouTube atau unggah MP4. Susun Gaming Facecam+Gameplay Split, karaoke Groq Whisper presisi kata, Teaser Hook 3 detik, dan Magic Cut dalam satu studio.
            </p>

            {/* Elevated Ingest Dock */}
            <form onSubmit={handleHeroSubmit} className="mt-8">
              <div className="rounded-2xl border border-zinc-200/90 bg-white p-2 shadow-[0_14px_40px_rgba(9,9,11,0.07)]">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="flex flex-1 items-center rounded-xl border border-zinc-200 bg-[#FAFAF9] px-3.5 py-1 transition focus-within:border-zinc-900 focus-within:bg-white">
                    <input
                      type="url"
                      value={heroUrl}
                      onChange={(e) => setHeroUrl(e.target.value)}
                      placeholder="Tempel tautan YouTube..."
                      className="w-full bg-transparent py-2 text-sm text-zinc-950 placeholder-zinc-400 outline-none"
                    />
                    <button
                      type="submit"
                      disabled={heroBusy}
                      className="ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-60"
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
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-xs font-semibold text-zinc-800 transition hover:border-zinc-300 hover:bg-zinc-50"
                  >
                    <Upload className="h-3.5 w-3.5 text-zinc-500" />
                    MP4
                  </Link>
                </div>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 px-1.5 pt-2">
                  <div className="flex flex-wrap items-center gap-1">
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
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                          clipFocus === item.id
                            ? 'bg-zinc-950 text-white'
                            : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-1 font-mono text-[10.5px]">
                    {[
                      { id: 'auto', label: 'Auto' },
                      { id: 'short', label: '<30d' },
                      { id: 'medium', label: '30-60d' },
                      { id: 'long', label: '60-90d' },
                    ].map((len) => (
                      <button
                        key={len.id}
                        type="button"
                        onClick={() => setClipLength(len.id as any)}
                        className={`rounded-md px-2 py-1 transition ${
                          clipLength === len.id
                            ? 'bg-zinc-950 font-semibold text-white'
                            : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900'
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

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-zinc-500">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                30 menit kredit gratis
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                Tanpa unduh livestream penuh
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-orange-600" />
                Export MP4 + .SRT
              </span>
            </div>
          </div>

          {/* Right 6 Cols: Real Visual Transformation Showcase (16:9 Source -> 2 Crisp 9:16 Finished Clips) */}
          <div className="relative lg:col-span-6">
            <div className="rounded-3xl border border-zinc-200/90 bg-white p-4 shadow-[0_24px_60px_rgba(9,9,11,0.09)] sm:p-5">
              {/* Top: 16:9 Long Video Source with Authentic Heatmap */}
              <div className="relative overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-950">
                <img
                  src="/showcase/podcast.jpg"
                  alt="Video panjang 16:9"
                  className="aspect-[16/8.2] w-full object-cover brightness-95"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />

                <div className="absolute left-3 top-3 flex items-center gap-2">
                  <span className="rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-xs">
                    SUMBER 16:9
                  </span>
                  <span className="rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10px] text-zinc-300 backdrop-blur-xs">
                    01:42:18
                  </span>
                </div>

                {/* YouTube Most-Replayed Heatmap Overlay */}
                <div className="absolute inset-x-3 bottom-2.5">
                  <div className="mb-1 flex items-center justify-between font-mono text-[9.5px] text-zinc-300">
                    <span>Grafik Most-Replayed &amp; Transkrip AI</span>
                    <span className="text-orange-400">3 puncak terdeteksi</span>
                  </div>
                  <div className="relative h-7 w-full overflow-hidden rounded-md bg-black/55 backdrop-blur-xs">
                    <svg viewBox="0 0 300 32" preserveAspectRatio="none" className="h-full w-full">
                      <path
                        d="M0,30 L18,26 L36,24 L54,10 L70,22 L95,25 L125,24 L148,5 L168,21 L195,26 L225,22 L248,8 L266,23 L300,29 L300,32 L0,32 Z"
                        fill="rgba(234,88,12,0.38)"
                      />
                      <path
                        d="M0,30 L18,26 L36,24 L54,10 L70,22 L95,25 L125,24 L148,5 L168,21 L195,26 L225,22 L248,8 L266,23 L300,29"
                        fill="none"
                        stroke="#F97316"
                        strokeWidth="1.8"
                      />
                    </svg>
                    <div className="absolute bottom-0 left-[17%] top-0 w-px bg-orange-400/90" />
                    <div className="absolute bottom-0 left-[49%] top-0 w-px bg-orange-400/90" />
                    <div className="absolute bottom-0 left-[82%] top-0 w-px bg-orange-400/90" />
                  </div>
                </div>
              </div>

              {/* Subtle Connector Label */}
              <div className="my-3 flex items-center justify-center gap-2 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                <span className="h-px flex-1 bg-zinc-200" />
                <span className="text-zinc-600">Otomatis dipotong &amp; diformat 9:16</span>
                <span className="h-px flex-1 bg-zinc-200" />
              </div>

              {/* Bottom: 2 Realistic Finished 9:16 Clips */}
              <div className="grid grid-cols-2 gap-3.5">
                {/* Clip 1: Gaming Split (Facecam + Gameplay + Live Karaoke) */}
                <div className="group relative overflow-hidden rounded-2xl border border-zinc-900 bg-zinc-950 shadow-lg">
                  <div className="relative aspect-[9/14.5] w-full overflow-hidden">
                    {/* Top Facecam 38% */}
                    <div className="relative h-[38%] w-full overflow-hidden border-b-2 border-black">
                      <img
                        src="/showcase/facecam.jpg"
                        alt="Facecam streamer"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                    </div>
                    {/* Bottom Gameplay 62% */}
                    <div className="relative h-[62%] w-full overflow-hidden">
                      <img
                        src="/showcase/gameplay.jpg"
                        alt="Gameplay"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    </div>

                    {/* Top Progress Bar */}
                    <div className="absolute inset-x-0 top-0 h-1 bg-white/20">
                      <div className="h-full w-[62%] bg-orange-500" />
                    </div>

                    {/* Score Badge */}
                    <div className="absolute right-2 top-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-orange-400">
                      96/100
                    </div>

                    {/* Handle */}
                    <div className="pointer-events-none absolute inset-x-0 top-[40.5%] text-center font-mono text-[8.5px] text-white/80 drop-shadow">
                      @cobaklip.id
                    </div>

                    {/* Live Animated Karaoke Subtitle */}
                    <div className="pointer-events-none absolute inset-x-2 bottom-[14%] text-center">
                      <div className="inline-flex flex-wrap justify-center gap-1">
                        {['GILA', 'INI', 'SERIUSAN?'].map((w, i) => (
                          <span
                            key={w}
                            className={`text-[13px] font-black uppercase leading-none transition-transform duration-150 ${
                              i === karaokeTick % 3 ? 'scale-110 text-[#FFE600]' : 'text-white'
                            }`}
                            style={{
                              textShadow:
                                '0 2px 0 #000, -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000',
                            }}
                          >
                            {w}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between bg-zinc-950 px-2.5 py-2 font-mono text-[9.5px] text-zinc-400">
                    <span className="truncate text-zinc-200">Gaming Split</span>
                    <span>42d • 9:16</span>
                  </div>
                </div>

                {/* Clip 2: Podcast Clean (Static Crisp Framing) */}
                <div className="group relative overflow-hidden rounded-2xl border border-zinc-900 bg-zinc-950 shadow-lg">
                  <div className="relative aspect-[9/14.5] w-full overflow-hidden">
                    <img
                      src="/showcase/podcast.jpg"
                      alt="Klip podcast vertikal"
                      className="h-full w-full object-cover object-[24%_50%] transition duration-500 group-hover:scale-105"
                      style={{ filter: 'contrast(1.08) saturate(0.95)' }}
                    />
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{ background: 'radial-gradient(circle, transparent 42%, rgba(0,0,0,0.65) 100%)' }}
                    />

                    <div className="absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[8.5px] font-medium text-zinc-200">
                      STATIS • MAGIC CUT
                    </div>
                    <div className="absolute right-2 top-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-emerald-400">
                      94/100
                    </div>

                    {/* Clean Podcast Subtitle */}
                    <div className="pointer-events-none absolute inset-x-3 bottom-[14%] text-center">
                      <p
                        className="text-balance text-[12px] font-black uppercase leading-tight tracking-tight text-white"
                        style={{
                          textShadow:
                            '0 2px 6px rgba(0,0,0,0.95), -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000',
                        }}
                      >
                        BANYAK YANG SALAH HITUNG ARUS KAS
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between bg-zinc-950 px-2.5 py-2 font-mono text-[9.5px] text-zinc-400">
                    <span className="truncate text-zinc-200">Podcast Clean</span>
                    <span>55d • 9:16</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FULL-BLEED OBSIDIAN STUDIO SANDBOX (High-Contrast Dark Cinema Band) */}
      <section id="preview" className="bg-[#0B0B0D] py-20 text-zinc-100 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-xl">
              <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-500">
                Dark Grading Room
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Coba langsung tampilan &amp; color grading di CobaKlip Studio.
              </h2>
            </div>

            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1 text-xs">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setActivePresetId(preset.id)}
                  className={`rounded-lg px-3.5 py-1.5 font-medium transition ${
                    activePresetId === preset.id ? 'bg-orange-600 text-white' : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Realistic Studio Frame */}
          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#101013] shadow-[0_32px_90px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-950 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="ml-2 font-mono text-[11px] text-zinc-500">studio.cobaklip.id / workspace</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10.5px] text-zinc-400">
                <span className="hidden sm:inline">{activePreset.timecode}</span>
                <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-200">
                  9:16 • {demoSpeed}x
                </span>
              </div>
            </div>

            <div className="grid lg:grid-cols-12">
              {/* Left: Clip Queue */}
              <div className="border-b border-zinc-800/80 bg-[#0C0C0F] p-4 lg:col-span-4 lg:border-b-0 lg:border-r">
                <div className="mb-3 flex items-center justify-between text-[11px] text-zinc-500">
                  <span>Momen Terpilih AI Director</span>
                  <span className="font-mono">3 klip</span>
                </div>
                <div className="space-y-2">
                  {DEMO_PRESETS.map((item, idx) => {
                    const selected = item.id === activePresetId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActivePresetId(item.id)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          selected
                            ? 'border-orange-500/70 bg-zinc-900/90 text-white'
                            : 'border-zinc-800/80 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-1 text-xs font-semibold">
                            {idx + 1}. {item.clipTitle}
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-orange-400">
                            {item.scores.total}
                          </span>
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

                <div className="mt-4 rounded-xl border border-zinc-800/90 bg-zinc-950 p-3.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-zinc-300">Skor Momen</span>
                    <span className="font-mono font-semibold text-white">{activePreset.scores.total}/100</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2.5">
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
                  <p className="mt-3 border-t border-zinc-800/80 pt-2.5 text-[11px] leading-relaxed text-zinc-400">
                    {activePreset.reason}
                  </p>
                </div>
              </div>

              {/* Center: Live Graded 9:16 Viewport with REAL Photography */}
              <div className="flex flex-col items-center justify-center bg-[#070709] p-6 sm:p-8 lg:col-span-4">
                <div className="relative aspect-[9/16] w-full max-w-[248px] overflow-hidden rounded-2xl border border-zinc-800 bg-black shadow-2xl">
                  <div
                    className="absolute inset-0 transition-all duration-300"
                    style={{ filter: COLOR_DEMO[demoColor].filter }}
                  >
                    {activePreset.id === 'gaming' ? (
                      <div className="flex h-full flex-col">
                        <div className="relative h-[38%] w-full overflow-hidden border-b-2 border-black">
                          <img src="/showcase/facecam.jpg" alt="Facecam" className="h-full w-full object-cover" />
                        </div>
                        <div className="relative flex-1 overflow-hidden">
                          <img src="/showcase/gameplay.jpg" alt="Gameplay" className="h-full w-full object-cover" />
                        </div>
                      </div>
                    ) : (
                      <img
                        src="/showcase/podcast.jpg"
                        alt="Podcast frame"
                        className={`h-full w-full object-cover ${
                          activePreset.id === 'podcast' ? 'object-[24%_50%]' : 'object-[76%_50%]'
                        }`}
                      />
                    )}
                  </div>

                  {/* Subtle cinematic bottom readability vignette */}
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0.05) 35%, rgba(0,0,0,0.12) 68%, rgba(0,0,0,0.68) 100%)',
                    }}
                  />

                  {demoProgressBar && (
                    <div className="pointer-events-none absolute inset-x-0 top-0 z-20 h-1 bg-white/20">
                      <div
                        className="h-full bg-orange-500 transition-all duration-500"
                        style={{ width: `${20 + ((karaokeTick * 14) % 78)}%` }}
                      />
                    </div>
                  )}

                  {demoTeaser && (
                    <div className="pointer-events-none absolute left-2.5 top-2.5 z-20 rounded bg-orange-600 px-1.5 py-0.5 font-mono text-[8.5px] font-bold tracking-wider text-white shadow">
                      CUPLIKAN 3.5d
                    </div>
                  )}

                  {activePreset.topTitle && (
                    <div
                      className={`pointer-events-none absolute inset-x-4 z-10 text-center ${
                        activePreset.id === 'gaming' ? 'top-[12%]' : 'top-[14%]'
                      }`}
                    >
                      <p
                        className="text-balance text-[12.5px] font-bold leading-snug text-white"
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
                    className={`pointer-events-none absolute inset-x-0 z-10 text-center font-mono text-[9px] text-white/80 ${
                      activePreset.id === 'gaming' ? 'top-[40%]' : 'top-3'
                    }`}
                    style={{ textShadow: '0 1px 4px rgba(0,0,0,0.9)' }}
                  >
                    {activePreset.handle}
                  </div>

                  {/* Live Animated Subtitle */}
                  <div className="pointer-events-none absolute inset-x-3 bottom-[14%] z-10 text-center">
                    {activePreset.id === 'podcast' ? (
                      <p
                        className="text-balance text-[13.5px] font-black uppercase leading-tight tracking-tight text-white"
                        style={{
                          textShadow:
                            '0 2px 6px rgba(0,0,0,0.95), -1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000',
                        }}
                      >
                        {activePreset.words.join(' ')}
                      </p>
                    ) : (
                      <div className="inline-flex flex-wrap justify-center gap-x-1.5 gap-y-0.5">
                        {activePreset.words.slice(0, 3).map((w, idx) => {
                          const isLit = idx === activeWordIdx % 3;
                          return (
                            <span
                              key={w}
                              className={`text-[17px] font-black uppercase leading-none transition-transform duration-150 ${
                                isLit ? 'scale-110 text-[#FFE600]' : 'text-white'
                              }`}
                              style={{
                                textShadow:
                                  '0 3px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000',
                              }}
                            >
                              {w}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Live Controls */}
              <div className="flex flex-col justify-between border-t border-zinc-800/80 bg-[#0C0C0F] p-5 lg:col-span-4 lg:border-l lg:border-t-0">
                <div className="space-y-4">
                  <div>
                    <div className="mb-2 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-zinc-300">Color Grading (Live)</span>
                      <span className="font-mono text-orange-400">{COLOR_DEMO[demoColor].label}</span>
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
                      <span className="font-medium text-zinc-300">Kecepatan Klip</span>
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

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDemoTeaser((v) => !v)}
                      className={`rounded-lg border px-2.5 py-2 text-left text-[11px] font-medium transition ${
                        demoTeaser
                          ? 'border-orange-500/60 bg-orange-600/15 text-orange-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Teaser Hook: {demoTeaser ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDemoProgressBar((v) => !v)}
                      className={`rounded-lg border px-2.5 py-2 text-left text-[11px] font-medium transition ${
                        demoProgressBar
                          ? 'border-orange-500/60 bg-orange-600/15 text-orange-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300'
                      }`}
                    >
                      Progress Bar: {demoProgressBar ? 'ON' : 'OFF'}
                    </button>
                  </div>

                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-950 p-3.5">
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
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-orange-600 py-2.5 text-xs font-semibold text-white transition hover:bg-orange-500"
                  >
                    Buka Studio Penuh
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2.5 font-mono text-[10px] text-zinc-400">
                    MP4 + .SRT
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* VISUAL FEATURE SHOWCASE (Asymmetric 12-Col Product-UI Cards, ZERO boring icon boxes) */}
      <section id="kemampuan" className="border-b border-zinc-200/80 py-22">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-600">
              Dirancang untuk Clipper Harian
            </span>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
              Setiap detail edit dibangun supaya tidak perlu bolak-balik aplikasi.
            </h2>
          </div>

          <div className="mt-12 grid gap-5 lg:grid-cols-12">
            {/* Card 1 (7 Cols): Gaming Split Visual Before -> After */}
            <div className="flex flex-col justify-between overflow-hidden rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-7">
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-orange-600">01 · Gaming Mode</div>
                <h3 className="mt-1.5 text-lg font-bold text-zinc-950">Facecam Atas + Gameplay Bawah, Presisi 1 Klik</h3>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-600">
                  Pilih posisi pojok webcam streamer dengan panduan visual langsung, susun otomatis ke bagian atas 9:16 tanpa memotong aksi utama, lalu terapkan ke semua klip sesi.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-12 items-center gap-3 rounded-2xl border border-zinc-200/80 bg-[#FAFAF9] p-3.5">
                {/* Source 16:9 with Orange Crop Box */}
                <div className="relative col-span-7 overflow-hidden rounded-xl border border-zinc-300 bg-zinc-950">
                  <img src="/showcase/gameplay.jpg" alt="Gameplay source" className="aspect-video w-full object-cover" />
                  <div className="absolute bottom-2 right-2 h-[38%] w-[34%] overflow-hidden rounded-md border-2 border-dashed border-orange-500 shadow-lg">
                    <img src="/showcase/facecam.jpg" alt="Facecam box" className="h-full w-full object-cover" />
                    <span className="absolute left-1 top-0.5 rounded bg-orange-600 px-1 font-mono text-[7px] font-bold text-white">
                      CAM
                    </span>
                  </div>
                </div>

                <div className="col-span-1 flex justify-center text-zinc-400">
                  <ArrowRight className="h-4 w-4" />
                </div>

                {/* Output 9:16 Split */}
                <div className="col-span-4 flex justify-center">
                  <div className="flex aspect-[9/15] w-24 flex-col overflow-hidden rounded-xl border-2 border-zinc-900 bg-black shadow-md">
                    <div className="h-[38%] border-b border-black">
                      <img src="/showcase/facecam.jpg" alt="Top cam" className="h-full w-full object-cover" />
                    </div>
                    <div className="flex-1">
                      <img src="/showcase/gameplay.jpg" alt="Bottom game" className="h-full w-full object-cover" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2 (5 Cols): Groq Whisper Word-Level Timeline */}
            <div className="flex flex-col justify-between rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-5">
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-orange-600">02 · Speech-to-Text</div>
                <h3 className="mt-1.5 text-lg font-bold text-zinc-950">Groq Whisper &amp; Karaoke per Kata</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Transkripsi audio langsung menghasilkan timestamp milidetik per kata untuk upload MP4 lokal maupun YouTube tanpa CC, plus terjemahan 1 klik ID ↔ EN.
                </p>
              </div>

              <div className="mt-6 space-y-3 rounded-2xl border border-zinc-200/80 bg-[#FAFAF9] p-4">
                <div className="flex flex-wrap gap-1.5">
                  {WHISPER_TOKENS.map((tk, i) => {
                    const active = i === whisperActiveIdx;
                    return (
                      <div
                        key={tk.t}
                        className={`rounded-lg border px-2.5 py-1.5 transition ${
                          active
                            ? 'border-orange-500 bg-orange-600 text-white shadow-sm'
                            : 'border-zinc-200 bg-white text-zinc-800'
                        }`}
                      >
                        <div className={`font-mono text-[8.5px] ${active ? 'text-orange-100' : 'text-zinc-400'}`}>
                          {tk.t}
                        </div>
                        <div className="text-xs font-bold">{tk.word}</div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center justify-between border-t border-zinc-200 pt-2.5 font-mono text-[10px] text-zinc-500">
                  <span>whisper-large-v3-turbo</span>
                  <span className="font-semibold text-zinc-900">ID ↔ EN · ±0.1d</span>
                </div>
              </div>
            </div>

            {/* Card 3 (5 Cols): Magic Cut & Teaser Hook Waveform */}
            <div className="flex flex-col justify-between rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-5">
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-orange-600">03 · Retensi Otomatis</div>
                <h3 className="mt-1.5 text-lg font-bold text-zinc-950">Teaser Hook 3.5d &amp; Magic Cut</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-600">
                  Sambungkan cuplikan puncak di detik 00:00 dan buang jeda diam otomatis via FFmpeg — semua subtitle ikut bergeser presisi tanpa delay.
                </p>
              </div>

              <div className="mt-6 space-y-2.5 rounded-2xl border border-zinc-200/80 bg-[#FAFAF9] p-4">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md bg-orange-600 px-2 py-1 font-mono text-[9.5px] font-bold text-white">
                    TEASER 3.5d
                  </span>
                  <span className="flex-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 font-mono text-[9.5px] text-zinc-600">
                    KLIP UTAMA (JEDA HENING DIBUANG)
                  </span>
                </div>
                <div className="flex h-12 items-end gap-[3px] rounded-xl border border-zinc-200 bg-white px-3 py-2">
                  {[42, 78, 65, 92, 12, 10, 8, 70, 88, 55, 84, 62, 10, 9, 76, 95, 68, 82, 54, 72].map((h, i) => {
                    const isSilent = h <= 15;
                    return (
                      <div
                        key={i}
                        className={`flex-1 rounded-full ${
                          i < 4 ? 'bg-orange-500' : isSilent ? 'bg-rose-200' : 'bg-zinc-900'
                        }`}
                        style={{ height: `${h}%` }}
                      />
                    );
                  })}
                </div>
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
                  <span className="inline-flex items-center gap-1 text-rose-600">
                    <Scissors className="h-3 w-3" />2 jeda diam terpotong
                  </span>
                  <span>Subtitle 100% sinkron</span>
                </div>
              </div>
            </div>

            {/* Card 4 (7 Cols): Brand Kit, Batch Render & Multi-Clip Compilation */}
            <div className="flex flex-col justify-between rounded-3xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-7">
              <div>
                <div className="font-mono text-[10.5px] uppercase tracking-wider text-orange-600">04 · Skala Produksi</div>
                <h3 className="mt-1.5 text-lg font-bold text-zinc-950">Brand Kit, Render Massal &amp; Kompilasi MP4</h3>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-zinc-600">
                  Simpan identitas visual tiap channel, terapkan gaya ke semua klip sekaligus, gabungkan beberapa klip jadi satu video kompilasi utuh, atau unduh .SRT + Caption AI.
                </p>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-zinc-200/80 bg-[#FAFAF9] p-3.5">
                  <div className="font-mono text-[10px] uppercase text-zinc-400">Brand Kit Tersimpan</div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {['@podcastbisnis', '@windahclips', '@edukasitech'].map((kit, i) => (
                      <span
                        key={kit}
                        className={`rounded-lg px-2.5 py-1.5 font-mono text-[10.5px] font-medium ${
                          i === 0 ? 'bg-zinc-950 text-white' : 'border border-zinc-200 bg-white text-zinc-700'
                        }`}
                      >
                        {kit}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-zinc-200/80 bg-[#FAFAF9] p-3.5">
                  <div className="font-mono text-[10px] uppercase text-zinc-400">Output Siap Unggah</div>
                  <div className="mt-2.5 space-y-1.5 font-mono text-[10.5px]">
                    <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-zinc-800">
                      <span className="inline-flex items-center gap-1.5">
                        <Film className="h-3 w-3 text-orange-600" />
                        kompilasi-3klip.mp4
                      </span>
                      <span className="text-emerald-700">1080p</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-zinc-800">
                      <span className="inline-flex items-center gap-1.5">
                        <FileText className="h-3 w-3 text-orange-600" />
                        subtitle-sinkron.srt
                      </span>
                      <span className="text-zinc-400">CapCut</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CLEAN EDITORIAL 3-STEP WORKFLOW */}
      <section className="border-b border-zinc-200/80 bg-white py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-10 md:grid-cols-3 md:gap-8">
            {WORKFLOW_STEPS.map((s) => (
              <div key={s.step} className="border-t-2 border-zinc-950 pt-5">
                <span className="font-mono text-xs font-bold text-orange-600">{s.step}</span>
                <h3 className="mt-3 text-base font-bold text-zinc-950">{s.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-600">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="border-b border-zinc-200/80 py-22">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-600">
                Untuk Setiap Format
              </span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">
                Preset yang menyesuaikan jenis kontenmu.
              </h2>
            </div>

            <div className="flex flex-wrap gap-1.5 lg:shrink-0">
              {USE_CASES.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => setActiveUseCase(u.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                    activeUseCase === u.id
                      ? 'bg-zinc-950 text-white'
                      : 'border border-zinc-200 bg-white text-zinc-600 hover:border-zinc-300 hover:text-zinc-950'
                  }`}
                >
                  {u.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-8 rounded-3xl border border-zinc-200 bg-white p-7 shadow-2xs md:grid-cols-12 md:p-9">
            <div className="md:col-span-7">
              <h3 className="text-xl font-bold tracking-tight text-zinc-950">{currentUseCase.headline}</h3>
              <p className="mt-3 text-sm leading-relaxed text-zinc-600">{currentUseCase.desc}</p>
              <Link
                to={user ? '/dashboard' : '/daftar'}
                className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-orange-700"
              >
                Coba preset ini
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-3 md:col-span-5">
              {currentUseCase.recommended.map(([k, v]) => (
                <div key={k} className="rounded-2xl border border-zinc-200 bg-[#FAFAF9] p-3.5">
                  <div className="text-[10px] font-medium text-zinc-500">{k}</div>
                  <div className="mt-1 text-xs font-bold text-zinc-950">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="harga" className="border-b border-zinc-200/80 py-22">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-10 max-w-xl">
            <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-600">Paket &amp; Kredit</span>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950 sm:text-3xl">Harga transparan.</h2>
            <p className="mt-2.5 text-sm text-zinc-600">
              Mulai gratis dengan 30 menit kredit. Gunakan kode{' '}
              <code className="rounded bg-zinc-200/70 px-1.5 py-0.5 font-semibold text-zinc-950">COBA20</code> untuk diskon 20% lewat QRIS atau Virtual Account.
            </p>
          </div>
          <PricingCards />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="py-22">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-4">
              <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-600">FAQ</span>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-zinc-950">Pertanyaan umum</h2>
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
                      className="flex w-full items-center justify-between py-4.5 text-left text-sm font-semibold text-zinc-900 hover:text-orange-600"
                    >
                      <span className="pr-4">{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpen && <p className="pb-4.5 text-sm leading-relaxed text-zinc-600">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* DARK OBSIDIAN CLOSING BANNER */}
      <section className="px-4 pb-16 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 rounded-3xl bg-zinc-950 px-7 py-12 text-white sm:px-12 md:flex-row md:items-center">
          <div className="max-w-lg">
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Ubah arsip video panjang jadi klip{' '}
              <span className="font-serif-editorial font-normal italic text-orange-400">hari ini.</span>
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-500" />
                30 menit kredit gratis
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-500" />
                Tanpa kartu kredit
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-orange-500" />
                Verifikasi OTP email nyata
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={user ? '/dashboard' : '/daftar'}
              className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-6 py-3 text-xs font-semibold text-white transition hover:bg-orange-500"
            >
              {user ? 'Buka Dashboard' : 'Mulai Gratis'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/harga"
              className="rounded-xl border border-zinc-800 bg-zinc-900 px-5 py-3 text-xs font-semibold text-zinc-200 transition hover:border-zinc-700 hover:text-white"
            >
              Lihat Paket
            </Link>
          </div>
        </div>
      </section>

      {/* STRUCTURED FOOTER */}
      <footer className="border-t border-zinc-200/80 py-12">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 text-xs text-zinc-500 sm:grid-cols-4 sm:px-6">
          <div className="sm:col-span-2">
            <BrandMark tone="light" />
            <p className="mt-3 max-w-xs leading-relaxed text-zinc-500">
              Studio pemotong video panjang menjadi klip vertikal siap unggah untuk TikTok, Reels, dan YouTube Shorts.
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
