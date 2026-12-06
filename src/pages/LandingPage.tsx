import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChevronDown,
  FileText,
  Film,
  Loader2,
  Play,
  Search,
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
  id: 'pov' | 'podcast' | 'hormozi';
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
    id: 'pov',
    label: 'Blur BG + POV',
    category: 'Lucu',
    timecode: '01:14:22 → 01:15:04',
    duration: '42d',
    clipTitle: 'Kaget pas pintu rahasia kebuka',
    topTitle: 'Ketik 1 kalo lu kaget liat tempatnya',
    subtitleLines: ['Gila ini seriusan ada ruangan rahasia di sini?!'],
    activeIdx: 0,
    handle: '@cobaklip.id',
    scores: { total: 96, hook: 97, retention: 95, share: 96 },
    reason: 'Setup tenang 3 detik langsung pecah jadi reaksi spontan dengan puncak replay tertinggi di grafik Most-Replayed.',
    caption: 'Beneran gak nyangka ada ruang rahasia di situ 😭 #gamingindo #livestream #cobaklip',
  },
  {
    id: 'podcast',
    label: 'Podcast Kinetic',
    category: 'Informatif',
    timecode: '00:28:10 → 00:29:05',
    duration: '55d',
    clipTitle: 'Kenapa bisnis sering boncos di bulan ke-3',
    topTitle: '',
    subtitleLines: ['BANYAK YANG SALAH', 'HITUNG ARUS KAS', 'DI BULAN KETIGA'],
    activeIdx: 1,
    handle: '@podcastbisnis',
    scores: { total: 93, hook: 92, retention: 96, share: 91 },
    reason: 'Argumen tajam dengan angka konkret sejak kalimat pertama, ritme padat tanpa jeda kosong.',
    caption: 'Simpan dulu sebelum buka usaha pertama kamu. Poin ketiga paling sering kejadian. #bisnis #podcastindo',
  },
  {
    id: 'hormozi',
    label: 'Hormozi Bold',
    category: 'Opini',
    timecode: '00:41:05 → 00:41:43',
    duration: '38d',
    clipTitle: 'Skill yang paling dicari 2 tahun ke depan',
    topTitle: 'Jangan cuma ikut tren, kuasai ini',
    subtitleLines: ['YANG', 'MENANG', 'BUKAN'],
    activeIdx: 1,
    handle: '@kreatorpro',
    scores: { total: 91, hook: 94, retention: 90, share: 89 },
    reason: 'Pernyataan kontras yang memicu diskusi di kolom komentar dan durasi pas untuk Shorts/Reels.',
    caption: 'Setuju gak sama pendapat ini? Tulis di komentar 👇 #karir #edukasi #reelsindo',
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
    title: 'Tempel tautan atau unggah file',
    desc: 'Masukkan link YouTube (bahkan livestream 4 jam) tanpa unduh penuh, atau unggah MP4/MOV hingga 500MB.',
  },
  {
    step: '02',
    title: 'Analisa momen & edit di Studio Pro',
    desc: 'AI memilih klip dengan skor Hook, Retensi & Share. Atur color grading, speed, subtitle, hingga cari kutipan di transkrip.',
  },
  {
    step: '03',
    title: 'Ekspor MP4, .SRT & caption siap unggah',
    desc: 'Render hanya rentang detik terpilih via FFmpeg H.264 + AAC, lengkap dengan file .SRT dan caption TikTok/Reels.',
  },
];

const USE_CASES = [
  {
    id: 'stream',
    label: 'Livestream & Gaming',
    headline: 'Ambil momen lucu & reaksi klimaks dari siaran berjam-jam.',
    desc: 'Tidak perlu menonton ulang rekaman 4 jam. CobaKlip membaca heatmap Most-Replayed dan transkrip penuh untuk menemukan puncak reaksi, lalu membungkusnya dalam frame 9:16 Blur BG + judul POV yang rapi.',
    recommended: [
      ['Fokus Analisa', 'Lucu / Otomatis'],
      ['Target Durasi', '30–60 detik'],
      ['Layout Frame', '9:16 Blur BG / 4:3 Raw'],
      ['Gaya Subtitle', 'Meme / POV + Voice Boost'],
    ],
  },
  {
    id: 'podcast',
    label: 'Podcast & Talkshow',
    headline: 'Potong argumen utuh dari pembuka sampai kesimpulan.',
    desc: 'AI Director menjaga konteks obrolan agar tidak terpotong di tengah kalimat. Gunakan Split 2 Pembicara atau Crop Tengah dengan tipografi Podcast Kinetic yang tegas.',
    recommended: [
      ['Fokus Analisa', 'Informatif / Opini'],
      ['Target Durasi', '60–90 detik'],
      ['Layout Frame', 'Split 2 Pembicara / 9:16'],
      ['Gaya Subtitle', 'Podcast Kinetic + 1.08x'],
    ],
  },
  {
    id: 'edukasi',
    label: 'Edukasi & Bisnis',
    headline: 'Ubah webinar dan kelas panjang jadi seri micro-content.',
    desc: 'Gunakan Tab Transkrip untuk mencari kata kunci topik tertentu, potong langsung jadi klip 30 detik, lalu generate caption & hashtag siap posting dalam satu klik.',
    recommended: [
      ['Fokus Analisa', 'Informatif'],
      ['Target Durasi', '< 30d / 30–60d'],
      ['Layout Frame', '9:16 / 4:5 IG Feed'],
      ['Gaya Subtitle', 'Hormozi Bold + Export .SRT'],
    ],
  },
  {
    id: 'agensi',
    label: 'Agensi & Clipper',
    headline: 'Produksi puluhan klip per hari dengan branding @handle konsisten.',
    desc: 'Duplikat klip 1 klik untuk A/B test hook, pasang watermark @handle klien, seragamkan color preset, dan unduh file .SRT jika ingin finishing lanjutan di Premiere atau CapCut.',
    recommended: [
      ['Fokus Analisa', 'Custom Prompt'],
      ['Target Durasi', 'Semua (Auto – 180d)'],
      ['Branding', '@handle + Color Preset'],
      ['Output', '1080p MP4 + .SRT + Caption'],
    ],
  },
];

const FAQS = [
  {
    q: 'Apakah video YouTube panjang harus diunduh seluruhnya dulu?',
    a: 'Tidak. Saat kamu menempel link YouTube, server hanya mengambil metadata, grafik Most-Replayed, dan transkripnya dalam hitungan detik. Pemrosesan video hanya dilakukan untuk potongan detik klip yang kamu ekspor ke MP4.',
  },
  {
    q: 'Fitur edit apa saja yang tersedia di CobaKlip Studio?',
    a: 'Tersedia rasio 9:16, 4:5, 1:1, 4:3, dan 16:9; mode Blur BG Penuh, Crop Tengah/Kiri/Kanan, dan Split 2 Pembicara; Color Grading (Natural, Crisp, Vivid, Cinema, B&W); kecepatan 0.9x–1.25x; kontrol posisi, ukuran & warna sorotan subtitle; Mirror/Flip; Voice Boost; @handle kreator; pencarian transkrip; serta export .SRT dan caption AI.',
  },
  {
    q: 'Bagaimana cara mengaktifkan AI Director?',
    a: 'Buka menu Pengaturan setelah masuk, lalu masukkan API Key Gemini (AI Studio maupun Vertex AI), Groq, atau OpenAI. Tersedia tombol Tes Koneksi untuk memastikan langsung aktif.',
  },
  {
    q: 'Apakah bisa mencoba gratis dulu sebelum berlangganan?',
    a: 'Ya. Setiap akun baru langsung mendapat paket Gratis dengan 30 menit kredit pemrosesan video, atau kamu bisa langsung menempel tautan YouTube di atas untuk mencoba lewat akun demo.',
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

  // Interactive preview states
  const [activePresetId, setActivePresetId] = useState<DemoPreset['id']>('pov');
  const [demoColor, setDemoColor] = useState<keyof typeof COLOR_DEMO>('crisp');
  const [demoSpeed, setDemoSpeed] = useState<number>(1.08);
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
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <Navbar />

      {/* HERO: Architectural subtle grid + tool-first ingest */}
      <section className="relative overflow-hidden border-b border-zinc-800/80">
        <div
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#27272a28_1px,transparent_1px),linear-gradient(to_bottom,#27272a28_1px,transparent_1px)] bg-[size:48px_48px]"
          style={{
            maskImage: 'radial-gradient(ellipse 75% 65% at 50% 0%, #000 45%, transparent 100%)',
            WebkitMaskImage: 'radial-gradient(ellipse 75% 65% at 50% 0%, #000 45%, transparent 100%)',
          }}
        />

        <div className="relative mx-auto max-w-5xl px-4 pb-16 pt-14 sm:px-6 sm:pb-20 sm:pt-20">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-500">
              <span className="text-zinc-300">Shorts · TikTok · Reels</span>
              <span aria-hidden="true" className="text-zinc-700">/</span>
              <span>YouTube &amp; MP4 Lokal</span>
            </div>

            <h1 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-tight text-white sm:text-[52px]">
              Potong video panjang jadi klip siap unggah.
            </h1>

            <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-zinc-400 sm:text-base">
              Tempel tautan YouTube atau unggah berkas lokal. Temukan momen lucu maupun informatif, atur color grading & subtitle tanpa tumpang tindih, lalu ekspor MP4 + .SRT dalam satu studio.
            </p>
          </div>

          {/* Real Working Ingest Bar */}
          <form onSubmit={handleHeroSubmit} className="mt-8 max-w-3xl">
            <div className="rounded-2xl border border-zinc-800 bg-[#0D0D10]/95 p-2.5 shadow-2xl">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="flex flex-1 items-center rounded-xl border border-zinc-800/90 bg-zinc-950 px-3.5 py-1 transition focus-within:border-zinc-500">
                  <input
                    type="url"
                    value={heroUrl}
                    onChange={(e) => setHeroUrl(e.target.value)}
                    placeholder="Tempel tautan YouTube (https://www.youtube.com/watch?v=...)"
                    className="w-full bg-transparent py-2 text-sm text-white placeholder-zinc-600 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={heroBusy}
                    className="ml-2 inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-60"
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
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
                >
                  <Upload className="h-3.5 w-3.5 text-zinc-400" />
                  Unggah file
                </Link>
              </div>

              {/* Clean Focus & Duration Selectors */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-zinc-800/70 px-1 pt-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-1 text-[11px] text-zinc-500">Fokus:</span>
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
                      className={`rounded-md px-2 py-1 text-[11px] transition ${
                        clipFocus === item.id
                          ? 'bg-zinc-800 font-medium text-white'
                          : 'text-zinc-500 hover:bg-zinc-900 hover:text-zinc-300'
                      }`}
                    >
                      {item.label}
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
            </div>

            {heroErr && <p className="mt-3 text-xs text-rose-400">{heroErr}</p>}
            {heroBusy && (
              <p className="mt-3 font-mono text-xs text-zinc-400">
                Membaca metadata, transkrip, dan memilih momen terbaik...
              </p>
            )}
          </form>

          {/* Quiet technical spec strip */}
          <div className="mt-12 grid grid-cols-2 gap-6 border-t border-zinc-800/80 pt-7 sm:grid-cols-4">
            {[
              ['Sumber Video', 'YouTube Instan & MP4 500MB'],
              ['Rasio Output', '9:16, 4:5, 4:3, 1:1, 16:9'],
              ['Mesin Subtitle', 'Sinkron .ASS & Export .SRT'],
              ['Rendering', 'FFmpeg H.264 + Voice Boost'],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="text-[11px] text-zinc-500">{k}</div>
                <div className="mt-1 text-[13px] font-medium text-zinc-200">{v}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* INTERACTIVE STUDIO PREVIEW */}
      <section id="preview" className="border-b border-zinc-800/80 py-16 sm:py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">Preview Interaktif</span>
              <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                Coba langsung tampilan & preset di CobaKlip Studio
              </h2>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
              {DEMO_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setActivePresetId(preset.id)}
                  className={`rounded-md px-3 py-1.5 font-medium transition ${
                    activePresetId === preset.id ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Realistic Studio Frame */}
          <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-[#0C0C0E] shadow-2xl">
            {/* Window Top Bar */}
            <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-950 px-4 py-2.5">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span className="ml-2 font-mono text-[11px] text-zinc-500">studio.cobaklip.id</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                <span className="hidden sm:inline">{activePreset.timecode}</span>
                <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-zinc-300">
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
                            ? 'border-zinc-700 bg-zinc-900 text-white'
                            : 'border-zinc-800/70 bg-zinc-950/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-1 text-xs font-medium">
                            {idx + 1}. {item.clipTitle}
                          </span>
                          <span className="font-mono text-[11px] text-zinc-300">{item.scores.total}</span>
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

                {/* Mini Score Breakdown */}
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
                          <div className="h-full rounded-full bg-zinc-200" style={{ width: `${val}%` }} />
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
                  {/* Simulated Footage Layer with real CSS Color Grading */}
                  <div
                    className="absolute inset-0 transition-all duration-300"
                    style={{ filter: COLOR_DEMO[demoColor].filter }}
                  >
                    {/* Soft ambient blurred studio background */}
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_30%,#27272a_0%,#111114_55%,#050507_100%)]" />
                    {activePreset.id === 'pov' ? (
                      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 border-y border-white/10 bg-[linear-gradient(135deg,#1f2430_0%,#14161d_48%,#26211e_100%)] aspect-video flex flex-col justify-between p-3">
                        <div className="flex items-center justify-between font-mono text-[8px] text-zinc-400">
                          <span>REC ● 1080p</span>
                          <span>01:14:28</span>
                        </div>
                        <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white/80">
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                          <div className="h-full w-2/3 bg-white/60" />
                        </div>
                      </div>
                    ) : (
                      <div className="absolute inset-0 bg-[linear-gradient(180deg,#1a1b20_0%,#111216_50%,#09090b_100%)] p-4 flex flex-col justify-between">
                        <div className="flex items-center justify-between font-mono text-[8px] text-zinc-500">
                          <span>CAM A • 9:16</span>
                          <span>{activePreset.duration}</span>
                        </div>
                        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/35 text-white/75">
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        </div>
                        <div />
                      </div>
                    )}
                  </div>

                  {/* Top POV Title */}
                  {activePreset.topTitle && (
                    <div className="pointer-events-none absolute inset-x-4 top-[13%] z-10 text-center">
                      <p
                        className="text-balance text-[13px] font-bold leading-snug text-white"
                        style={{
                          textShadow:
                            '0 2px 8px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                        }}
                      >
                        {activePreset.topTitle}
                      </p>
                    </div>
                  )}

                  {/* Creator @handle */}
                  <div
                    className={`pointer-events-none absolute z-10 font-mono text-[9px] text-white/70 ${
                      activePreset.id === 'pov' ? 'inset-x-0 bottom-[28%] text-center' : 'left-2.5 top-2.5'
                    }`}
                  >
                    {activePreset.handle}
                  </div>

                  {/* Subtitle Overlay */}
                  <div className="pointer-events-none absolute inset-x-3 bottom-[16%] z-10 text-center">
                    {activePreset.id === 'podcast' ? (
                      <div className="flex flex-col items-center leading-[1.08]">
                        {activePreset.subtitleLines.map((ln, idx) => (
                          <span
                            key={ln}
                            className={`text-[15px] font-black uppercase tracking-tight ${
                              idx === activePreset.activeIdx ? 'scale-105 text-white' : 'text-zinc-400/60'
                            }`}
                            style={{ textShadow: '0 3px 10px rgba(0,0,0,0.95)' }}
                          >
                            {ln}
                          </span>
                        ))}
                      </div>
                    ) : activePreset.id === 'hormozi' ? (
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
                    ) : (
                      <p
                        className="text-balance text-[12px] font-semibold leading-snug text-white"
                        style={{
                          textShadow:
                            '0 2px 6px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                        }}
                      >
                        {activePreset.subtitleLines[0]}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Live Controls & Publish Pack */}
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
                              ? 'border-white bg-zinc-900 text-white'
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
                      {[1, 1.08, 1.15, 1.25].map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setDemoSpeed(sp)}
                          className={`rounded-md border py-1.5 font-mono text-[11px] transition ${
                            demoSpeed === sp
                              ? 'border-white bg-zinc-900 text-white'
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
                      <span className="font-mono text-[10px] text-zinc-500">Otomatis</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{activePreset.caption}</p>
                  </div>
                </div>

                <div className="mt-5 flex items-center gap-2 border-t border-zinc-800/80 pt-4">
                  <Link
                    to={user ? '/dashboard' : '/daftar'}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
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
      <section className="border-b border-zinc-800/80 py-16">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="grid gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800 md:grid-cols-3">
            {WORKFLOW_STEPS.map((s) => (
              <div key={s.step} className="bg-[#0C0C0E] p-6">
                <span className="font-mono text-xs text-zinc-600">{s.step}</span>
                <h3 className="mt-3 text-[15px] font-medium text-white">{s.title}</h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BENTO CAPABILITIES */}
      <section id="kemampuan" className="border-b border-zinc-800/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="max-w-xl">
            <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">Fitur Lengkap</span>
            <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Semua alat yang dibutuhkan clipper harian dalam satu tempat
            </h2>
          </div>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            {/* Bento 1 */}
            <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#0D0D10] p-6">
              <div>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300">
                  <Search className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-white">Pencarian Transkrip Penuh → 1-Klik Klip</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Ketik kata apa saja dari video berdurasi berjam-jam, lompat langsung ke detiknya, lalu tekan <code className="text-zinc-200">+ Klip</code> untuk membuat potongan baru lengkap dengan subtitlenya.
                </p>
              </div>
              <div className="mt-5 space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950 p-3 font-mono text-[11px]">
                <div className="flex items-center justify-between text-zinc-400">
                  <span>01:14:22 · &ldquo;...seriusan ada ruang rahasia?&rdquo;</span>
                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-950">+ Klip</span>
                </div>
                <div className="flex items-center justify-between text-zinc-500">
                  <span>02:03:11 · &ldquo;...nah ini rahasia terbesarnya&rdquo;</span>
                  <span className="rounded border border-zinc-800 px-1.5 py-0.5 text-[10px]">+ Klip</span>
                </div>
              </div>
            </div>

            {/* Bento 2 */}
            <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#0D0D10] p-6">
              <div>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300">
                  <SlidersHorizontal className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-white">Kontrol Edit Pro yang Sinkron 100%</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Atur Color Grading, kecepatan 0.9x–1.25x, posisi & warna sorotan subtitle, Mirror/Flip, Voice Boost, hingga watermark <code className="text-zinc-200">@handle</code> pribadi yang terlihat persis sama saat dirender.
                </p>
              </div>
              <div className="mt-5 flex flex-wrap gap-1.5">
                {['Color Grading 5 Preset', 'Speed 0.9x–1.25x', 'Voice Boost', 'Mirror / Flip', '@Handle Kreator', 'Fade In/Out'].map(
                  (tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-[10.5px] text-zinc-300"
                    >
                      {tag}
                    </span>
                  )
                )}
              </div>
            </div>

            {/* Bento 3 */}
            <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#0D0D10] p-6">
              <div>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300">
                  <Film className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-white">Render Potongan Saja via FFmpeg</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Saat kamu klik Export MP4, CobaKlip hanya mengunduh rentang detik klip terpilih lalu merender H.264 + AAC yang sudah dinormalisasi volumenya. Cepat dan hemat kuota.
                </p>
              </div>
              <div className="mt-5 flex items-center justify-between rounded-lg border border-zinc-800/80 bg-zinc-950 px-3 py-2.5 font-mono text-[11px] text-zinc-400">
                <span>cobaklip-momen-terbaik.mp4</span>
                <span className="text-emerald-400">1080p • H.264</span>
              </div>
            </div>

            {/* Bento 4 */}
            <div className="flex flex-col justify-between rounded-xl border border-zinc-800 bg-[#0D0D10] p-6">
              <div>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300">
                  <FileText className="h-4 w-4" />
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-white">Export .SRT & Caption AI Otomatis</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  Ingin lanjut edit di CapCut atau Premiere? Unduh file <code className="text-zinc-200">.SRT</code> yang sudah sinkron dengan kecepatan klip, plus salin caption & hashtag TikTok/Reels buatan AI.
                </p>
              </div>
              <div className="mt-5 flex items-center gap-2 font-mono text-[11px]">
                <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300">
                  cobaklip-subtitle.srt
                </span>
                <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-zinc-300">
                  Salin Caption + Hashtag
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* USE CASES */}
      <section className="border-b border-zinc-800/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">Untuk Setiap Kreator</span>
              <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
                Preset yang menyesuaikan jenis kontenmu
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 border-b border-zinc-800/80 pb-4">
            {USE_CASES.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => setActiveUseCase(u.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-medium transition ${
                  activeUseCase === u.id
                    ? 'bg-white text-zinc-950'
                    : 'border border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>

          <div className="mt-6 grid gap-6 rounded-xl border border-zinc-800 bg-[#0D0D10] p-6 md:grid-cols-12">
            <div className="md:col-span-7">
              <h3 className="text-lg font-semibold text-white">{currentUseCase.headline}</h3>
              <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">{currentUseCase.desc}</p>
              <Link
                to={user ? '/dashboard' : '/daftar'}
                className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-white px-4 py-2 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
              >
                Coba preset ini
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-2.5 md:col-span-5">
              {currentUseCase.recommended.map(([k, v]) => (
                <div key={k} className="rounded-lg border border-zinc-800/90 bg-zinc-950 p-3">
                  <div className="text-[10px] text-zinc-500">{k}</div>
                  <div className="mt-1 text-xs font-medium text-zinc-200">{v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* PRICING */}
      <section id="harga" className="border-b border-zinc-800/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="mb-10 max-w-xl">
            <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">Harga transparan</h2>
            <p className="mt-2 text-sm text-zinc-400">
              Mulai gratis dengan 30 menit kredit. Gunakan kode <code className="text-zinc-200">COBA20</code> untuk diskon 20% lewat QRIS atau Virtual Account.
            </p>
          </div>
          <PricingCards />
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-b border-zinc-800/80 py-20">
        <div className="mx-auto max-w-5xl px-4 sm:px-6">
          <div className="grid gap-10 md:grid-cols-12">
            <div className="md:col-span-4">
              <h2 className="text-xl font-semibold tracking-tight text-white">Pertanyaan umum</h2>
              <p className="mt-2 text-xs leading-relaxed text-zinc-500">
                Hal yang paling sering ditanyakan sebelum mulai memotong klip di CobaKlip.
              </p>
            </div>
            <div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80 md:col-span-8">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q}>
                    <button
                      type="button"
                      onClick={() => setOpenFaq(isOpen ? null : idx)}
                      className="flex w-full items-center justify-between py-4 text-left text-sm font-medium text-zinc-200 hover:text-white"
                    >
                      <span className="pr-4">{item.q}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {isOpen && <p className="pb-4 text-sm leading-relaxed text-zinc-400">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="border-b border-zinc-800/80 py-16">
        <div className="mx-auto flex max-w-5xl flex-col items-start justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
          <div>
            <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Siap buat klip pertamamu di CobaKlip?
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-zinc-300" />
                30 menit kredit gratis
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-zinc-300" />
                Tanpa kartu kredit
              </span>
              <span className="inline-flex items-center gap-1">
                <Check className="h-3.5 w-3.5 text-zinc-300" />
                Bisa langsung akun demo
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to={user ? '/dashboard' : '/daftar'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white px-5 py-2.5 text-xs font-medium text-zinc-950 transition hover:bg-zinc-200"
            >
              {user ? 'Buka Dashboard' : 'Mulai Gratis'}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              to="/harga"
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-900"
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
            <BrandMark />
            <p className="mt-3 max-w-xs leading-relaxed text-zinc-500">
              Studio pemotong video panjang menjadi klip pendek siap unggah untuk TikTok, Reels, dan YouTube Shorts.
            </p>
            <p className="mt-4 font-mono text-[11px] text-zinc-600">© {new Date().getFullYear()} CobaKlip</p>
          </div>

          <div>
            <div className="mb-3 font-medium text-zinc-300">Produk</div>
            <ul className="space-y-2">
              <li>
                <a href="#preview" className="hover:text-zinc-200">
                  Preview Studio
                </a>
              </li>
              <li>
                <a href="#kemampuan" className="hover:text-zinc-200">
                  Fitur Pro
                </a>
              </li>
              <li>
                <Link to="/harga" className="hover:text-zinc-200">
                  Harga & Paket
                </Link>
              </li>
              <li>
                <a href="#faq" className="hover:text-zinc-200">
                  Pertanyaan Umum
                </a>
              </li>
            </ul>
          </div>

          <div>
            <div className="mb-3 font-medium text-zinc-300">Akun</div>
            <ul className="space-y-2">
              {user ? (
                <>
                  <li>
                    <Link to="/dashboard" className="hover:text-zinc-200">
                      Dashboard Proyek
                    </Link>
                  </li>
                  <li>
                    <Link to="/pengaturan" className="hover:text-zinc-200">
                      Pengaturan & AI Key
                    </Link>
                  </li>
                  <li>
                    <Link to="/billing" className="hover:text-zinc-200">
                      Tagihan & Invoice
                    </Link>
                  </li>
                </>
              ) : (
                <>
                  <li>
                    <Link to="/masuk" className="hover:text-zinc-200">
                      Masuk
                    </Link>
                  </li>
                  <li>
                    <Link to="/daftar" className="hover:text-zinc-200">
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
