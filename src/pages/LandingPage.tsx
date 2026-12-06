import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, Upload } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Project } from '../types';

/* ------------------------------------------------------------------ */
/* Data konten                                                         */
/* ------------------------------------------------------------------ */

const FRAMES = ['/showcase/podcast.jpg', '/showcase/facecam.jpg', '/showcase/gameplay.jpg'];

// Tiga momen yang "ditemukan" di timeline hero (posisi dalam persen panjang video)
const CUTS = [
  {
    left: 9,
    width: 9,
    color: '#FF4F9A',
    img: '/showcase/podcast.jpg',
    pos: '38% 50%',
    tc: '00:14:08',
    dur: '41 dtk',
    score: 94,
    title: 'Kenapa usaha sering boncos di bulan ketiga',
    words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG', 'ARUS KAS'],
  },
  {
    left: 47,
    width: 8,
    color: '#2BD9A0',
    img: '/showcase/facecam.jpg',
    pos: '62% 40%',
    tc: '01:12:40',
    dur: '33 dtk',
    score: 91,
    title: 'Reaksi pas lorong rahasia kebuka',
    words: ['GILA', 'INI', 'SERIUSAN', 'ADA', 'JALAN?'],
  },
  {
    left: 76,
    width: 10,
    color: '#FFD23F',
    img: '/showcase/gameplay.jpg',
    pos: '50% 50%',
    tc: '02:41:15',
    dur: '52 dtk',
    score: 88,
    title: 'Clutch 1 lawan 4 di menit terakhir',
    words: ['TINGGAL', 'SATU', 'NYAWA', 'DAN', 'MENANG'],
  },
];

const STEP_COLORS = ['#2E3BFF', '#FF4F9A', '#2BD9A0', '#FFD23F'];
const STEP_TEXT = ['#FFFFFF', '#14161C', '#14161C', '#14161C'];

const STEPS = [
  {
    title: 'Tempel link atau unggah video',
    desc: 'Link YouTube langsung dibaca tanpa mengunduh seluruh video, jadi livestream berjam-jam pun bisa. MP4 dari laptop maksimal 500 MB.',
  },
  {
    title: 'AI menandai momen terbaik',
    desc: 'Transkrip, grafik bagian yang paling sering diputar ulang, dan bab video dipakai untuk memilih potongan yang punya pembuka kuat.',
  },
  {
    title: 'Rapikan di Studio',
    desc: 'Geser titik awal dan akhir, pilih rasio 9:16 atau 1:1, susun facecam di atas gameplay, dan edit subtitle kata per kata.',
  },
  {
    title: 'Unduh MP4 siap unggah',
    desc: 'Render H.264 1080×1920 dengan subtitle tertanam, plus file .SRT dan caption + hashtag untuk TikTok, Reels, atau Shorts.',
  },
];

const LAYOUTS = [
  {
    id: 'podcast',
    label: 'Podcast',
    img: '/showcase/podcast.jpg',
    pos: '35% 50%',
    words: ['YANG', 'MENANG', 'BUKAN', 'YANG', 'TERCEPAT'],
    rows: [
      ['Kamera', 'Statis, fokus ke pembicara'],
      ['Jeda hening', 'Dibuang otomatis'],
      ['Subtitle', 'Bersih, dua baris'],
      ['Warna', 'Cinema'],
    ],
  },
  {
    id: 'gaming',
    label: 'Streaming game',
    img: '/showcase/gameplay.jpg',
    pos: '50% 50%',
    split: '/showcase/facecam.jpg',
    words: ['KETIK', '1', 'KALAU', 'IKUT', 'KAGET'],
    rows: [
      ['Tata letak', 'Facecam atas, game bawah'],
      ['Pembuka', 'Cuplikan klimaks 3 detik'],
      ['Subtitle', 'Karaoke per kata'],
      ['Warna', 'Vivid'],
    ],
  },
  {
    id: 'edukasi',
    label: 'Kelas & webinar',
    img: '/showcase/facecam.jpg',
    pos: '55% 45%',
    words: ['SIMPAN', 'DULU', 'POIN', 'KETIGA', 'INI'],
    rows: [
      ['Durasi', '30–60 detik per klip'],
      ['Progress bar', 'Aktif'],
      ['Branding', '@handle kamu di bawah'],
      ['Ekspor', 'MP4 + .SRT'],
    ],
  },
] as const;

const FAQS = [
  {
    q: 'Apakah video YouTube yang panjang harus diunduh dulu?',
    a: 'Tidak. CobaKlip membaca judul, transkrip, dan grafik bagian yang paling sering diputar ulang langsung dari YouTube. Hanya potongan detik yang kamu render yang diunduh.',
  },
  {
    q: 'Apa yang dihitung sebagai kredit menit?',
    a: 'Kredit terpakai saat kamu merender klip menjadi MP4, sesuai panjang klip. Klip 30 detik memakai 0,5 menit. Membuka proyek, menganalisa, dan mengedit tidak memakai kredit. Kredit diisi ulang setiap bulan.',
  },
  {
    q: 'Bisa pakai API key AI milik sendiri?',
    a: 'Bisa. Di Pengaturan kamu dapat memasukkan key Google Gemini (gratis dari AI Studio), Groq, atau OpenAI. Key Groq dipakai untuk transkrip Whisper yang sinkron per kata.',
  },
  {
    q: 'Bisakah facecam ditaruh di atas dan gameplay di bawah?',
    a: 'Bisa. Pilih tata letak "Facecam + game" di Studio, tandai kotak webcam di video, lalu terapkan ke semua klip dalam satu proyek.',
  },
  {
    q: 'Bagaimana cara membayar paket berbayar?',
    a: 'Pembayaran diproses Midtrans: QRIS (GoPay, OVO, DANA, ShopeePay), virtual account bank, atau kartu. Paket aktif otomatis begitu pembayaran terkonfirmasi.',
  },
];

// Bentuk gelombang suara yang deterministik (tidak berubah setiap render)
function useWaveform(count: number) {
  return useMemo(() => {
    const out: number[] = [];
    let seed = 7;
    for (let i = 0; i < count; i++) {
      seed = (seed * 9301 + 49297) % 233280;
      const r = seed / 233280;
      const swell = 0.45 + 0.55 * Math.abs(Math.sin(i / 9));
      out.push(Math.max(0.12, Math.min(1, r * swell + 0.12)));
    }
    return out;
  }, [count]);
}

/* ------------------------------------------------------------------ */
/* Komponen kecil                                                      */
/* ------------------------------------------------------------------ */

function VerticalClip({
  img,
  pos,
  words,
  tick,
  split,
  className = '',
  style,
}: {
  img: string;
  pos: string;
  words: readonly string[];
  tick: number;
  split?: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const active = tick % words.length;
  return (
    <div
      className={`relative aspect-[9/16] overflow-hidden rounded-[14px] bg-zinc-900 ${className}`}
      style={style}
    >
      {split ? (
        <>
          <img src={split} alt="" className="absolute inset-x-0 top-0 h-[38%] w-full object-cover" style={{ objectPosition: '70% 35%' }} />
          <img src={img} alt="" className="absolute inset-x-0 bottom-0 h-[62%] w-full object-cover" style={{ objectPosition: pos }} />
          <div className="absolute inset-x-0 top-[38%] h-[3px] bg-zinc-950" />
        </>
      ) : (
        <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: pos }} />
      )}
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="absolute inset-x-3 bottom-[22%] flex flex-wrap justify-center gap-x-1.5 text-center">
        {words.map((w, i) => (
          <span
            key={`${w}-${i}`}
            className={`font-display text-[clamp(13px,1.5vw,19px)] font-extrabold leading-tight tracking-[-0.01em] transition-colors duration-150 ${
              i === active ? 'text-[#E8FF47]' : 'text-white'
            }`}
            style={{ textShadow: '0 2px 0 rgba(0,0,0,.55)' }}
          >
            {w}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Halaman                                                             */
/* ------------------------------------------------------------------ */

export function LandingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [heroUrl, setHeroUrl] = useState('');
  const [clipFocus, setClipFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroErr, setHeroErr] = useState('');
  const [tick, setTick] = useState(0);
  const [layoutId, setLayoutId] = useState<(typeof LAYOUTS)[number]['id']>('gaming');
  const wave = useWaveform(160);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 620);
    return () => window.clearInterval(id);
  }, []);

  const layout = LAYOUTS.find((l) => l.id === layoutId) || LAYOUTS[0];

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
        clipLength: 'auto',
      });
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setHeroErr(err.message || 'Link YouTube tidak bisa dibaca. Periksa lagi tautannya.');
    } finally {
      setHeroBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-paper text-ink">
      <Navbar />

      {/* ============================== HERO ============================== */}
      <section className="relative overflow-hidden bg-sun">
        <div className="mx-auto max-w-6xl px-4 pt-14 sm:px-6 lg:pt-20">
          <h1
            className="max-w-[15ch] font-display text-[clamp(44px,8.2vw,108px)] font-extrabold leading-[0.9] tracking-[-0.045em]"
            style={{ fontStretch: '78%' }}
          >
            Video panjang masuk. Klip vertikal keluar.
          </h1>

          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-end">
            <p className="max-w-[46ch] text-[17px] leading-relaxed text-ink/75">
              Tempel link YouTube atau unggah MP4. CobaKlip mencari momen yang layak dipotong, memasang subtitle,
              lalu mengekspor MP4 9:16 untuk TikTok, Reels, dan Shorts.
            </p>

            <form onSubmit={handleHeroSubmit} className="w-full">
              <label htmlFor="hero-url" className="sr-only">
                Link video YouTube
              </label>
              <div className="flex flex-col gap-2 rounded-[18px] border-[2.5px] border-ink bg-white p-2 shadow-[5px_5px_0_#14161C] sm:flex-row">
                <input
                  id="hero-url"
                  type="url"
                  inputMode="url"
                  value={heroUrl}
                  onChange={(e) => setHeroUrl(e.target.value)}
                  placeholder="https://youtube.com/watch?v=…"
                  className="min-w-0 flex-1 rounded-xl bg-transparent px-3.5 py-3 text-[15px] text-ink outline-none placeholder:text-zinc-400"
                />
                <button
                  type="submit"
                  disabled={heroBusy}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-cut px-5 py-3 text-[15px] font-bold text-white transition hover:bg-orange-700 disabled:opacity-60"
                >
                  {heroBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Cari momen
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-ink/70">
                <div role="radiogroup" aria-label="Jenis momen" className="flex flex-wrap gap-1">
                  {(
                    [
                      ['auto', 'Semua'],
                      ['funny', 'Lucu'],
                      ['informative', 'Informatif'],
                      ['debate', 'Opini'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={clipFocus === id}
                      onClick={() => setClipFocus(id)}
                      className={`rounded-full px-3 py-1 font-medium transition ${
                        clipFocus === id ? 'bg-ink text-white' : 'text-ink/70 hover:bg-ink/10'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Link
                  to={user ? '/dashboard' : '/daftar'}
                  className="inline-flex items-center gap-1.5 font-medium text-ink underline decoration-ink/30 underline-offset-4"
                >
                  <Upload className="h-3.5 w-3.5" />
                  atau unggah MP4
                </Link>
              </div>
              {heroErr && (
                <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-700">
                  {heroErr}
                </p>
              )}
            </form>
          </div>
        </div>

        {/* Timeline: elemen khas halaman ini */}
        <div className="mx-auto mt-14 max-w-6xl px-4 sm:px-6" aria-hidden="true">
          <div className="rounded-[22px] border-[2.5px] border-ink bg-ink p-3 pb-11 text-white shadow-[6px_6px_0_#2E3BFF] sm:p-4 sm:pb-12">
            <div className="mb-3 flex items-center justify-between px-1 font-mono text-[11px] text-zinc-400">
              <span>podcast-episode-47.mp4</span>
              <span>02:58:12</span>
            </div>

            <div className="relative">
              {/* Filmstrip */}
              <div className="grid h-[64px] grid-cols-8 gap-[3px] overflow-hidden rounded-[10px] sm:h-[88px] sm:grid-cols-12">
                {Array.from({ length: 12 }).map((_, i) => (
                  <img
                    key={i}
                    src={FRAMES[i % FRAMES.length]}
                    alt=""
                    className={`h-full w-full object-cover opacity-55 ${i >= 8 ? 'hidden sm:block' : ''}`}
                    style={{ objectPosition: `${(i * 37) % 100}% 50%` }}
                  />
                ))}
              </div>

              {/* Gelombang suara */}
              <div className="mt-2 flex h-[38px] items-center gap-[2px]">
                {wave.map((v, i) => (
                  <span key={i} className="flex-1 rounded-full bg-zinc-600" style={{ height: `${v * 100}%` }} />
                ))}
              </div>

              {/* Playhead */}
              <div className="anim-playhead pointer-events-none absolute -top-1 bottom-0 w-px bg-white/70">
                <span className="absolute -left-[4px] -top-1 h-2 w-[9px] rounded-sm bg-white" />
              </div>

              {/* Bingkai potong */}
              {CUTS.map((c, i) => (
                <div
                  key={c.tc}
                  className="anim-cut absolute -top-1.5 bottom-[-6px] rounded-[9px] border-[3px]"
                  style={
                    {
                      left: `${c.left}%`,
                      width: `${c.width}%`,
                      borderColor: c.color,
                      backgroundColor: `${c.color}33`,
                      animationDelay: `${250 + i * 220}ms`,
                      '--from': `${-60 - i * 40}%`,
                    } as React.CSSProperties
                  }
                >
                  <span className="absolute -left-[3px] top-1/2 h-5 w-[5px] -translate-y-1/2 rounded-full bg-white" />
                  <span className="absolute -right-[3px] top-1/2 h-5 w-[5px] -translate-y-1/2 rounded-full bg-white" />
                  <span className="absolute left-0 top-[calc(100%+8px)] whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink" style={{ backgroundColor: c.color }}>
                    {c.tc}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Hasil klip */}
          <div className="relative grid grid-cols-3 gap-3 px-[4%] pt-6 sm:gap-6 sm:px-[10%] lg:px-[16%]">
            {CUTS.map((c, i) => (
              <figure key={c.tc} className="anim-rise" style={{ animationDelay: `${1100 + i * 140}ms` }}>
                <div
                  className="rounded-[18px] border-[2.5px] border-ink p-1.5 shadow-[5px_5px_0_#14161C]"
                  style={{ backgroundColor: c.color, transform: `rotate(${[-2.5, 1.5, -1][i]}deg)` }}
                >
                  <VerticalClip img={c.img} pos={c.pos} words={c.words} tick={tick + i * 2} />
                </div>
                <figcaption className="mt-3 hidden sm:block">
                  <div className="text-[14px] font-semibold leading-snug text-ink">{c.title}</div>
                  <div className="mt-1 text-[13px] text-ink/65">
                    {c.dur}, skor momen {c.score}
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>

        <p className="mx-auto mt-12 max-w-6xl px-4 pb-20 text-[14px] font-medium text-ink/75 sm:px-6">
          Gratis 30 menit render setiap bulan. Tanpa kartu kredit.
        </p>
      </section>

      {/* ============================== CARA KERJA ============================== */}
      <section id="cara-kerja" className="border-y-[2.5px] border-ink bg-white">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <h2
            className="max-w-[18ch] font-display text-[clamp(32px,4.6vw,56px)] font-bold leading-[0.98]"
            style={{ fontStretch: '82%' }}
          >
            Dari tautan sampai file MP4, empat langkah.
          </h2>

          <ol className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li
                key={s.title}
                className="flex flex-col rounded-[22px] border-[2.5px] border-ink p-6"
                style={{ backgroundColor: STEP_COLORS[i], color: STEP_TEXT[i] }}
              >
                <span className="font-display text-[64px] font-extrabold leading-none tracking-[-0.06em]" style={{ fontStretch: '75%' }}>
                  {i + 1}
                </span>
                <h3 className="mt-8 font-display text-[21px] font-bold leading-snug">{s.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed opacity-80">{s.desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ============================== STUDIO ============================== */}
      <section id="studio" className="studio-dark bg-cut text-white">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-center lg:py-28">
          <div className="mx-auto w-full max-w-[300px]">
            <VerticalClip
              key={layout.id}
              img={layout.img}
              pos={layout.pos}
              words={layout.words}
              tick={tick}
              split={'split' in layout ? layout.split : undefined}
              className="border-[2.5px] border-ink shadow-[8px_8px_0_#FF4F9A]"
            />
          </div>

          <div>
            <h2
              className="max-w-[16ch] font-display text-[clamp(32px,4.6vw,56px)] font-bold leading-[0.98]"
              style={{ fontStretch: '82%' }}
            >
              Satu klik untuk gaya yang cocok dengan kontenmu.
            </h2>
            <p className="mt-5 max-w-[52ch] text-[16px] leading-relaxed text-white/80">
              Setiap jenis video punya kebutuhan berbeda. Pilih preset, lalu ubah detailnya di Studio: rasio, posisi
              kamera, gaya subtitle, warna, kecepatan, sampai cuplikan pembuka.
            </p>

            <div role="tablist" aria-label="Preset gaya" className="mt-8 flex flex-wrap gap-2">
              {LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  role="tab"
                  aria-selected={layoutId === l.id}
                  onClick={() => setLayoutId(l.id)}
                  className={`rounded-full px-4 py-2 text-[14px] font-medium transition ${
                    layoutId === l.id ? 'bg-sun text-ink' : 'bg-white/12 text-white hover:bg-white/20'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>

            <dl className="mt-8 divide-y divide-white/20 border-y border-white/20">
              {layout.rows.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-6 py-3.5 text-[15px]">
                  <dt className="text-white/70">{k}</dt>
                  <dd className="text-right font-medium text-white">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* ============================== HARGA ============================== */}
      <section id="harga" className="border-b-[2.5px] border-ink bg-lilac">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <h2
              className="max-w-[14ch] font-display text-[clamp(32px,4.6vw,56px)] font-bold leading-[0.98]"
              style={{ fontStretch: '82%' }}
            >
              Bayar sesuai menit yang kamu render.
            </h2>
            <p className="max-w-[44ch] text-[15px] leading-relaxed text-ink/80">
              Mulai gratis dengan 30 menit per bulan. Pengguna baru dapat potongan 20% dengan kode{' '}
              <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[13px] font-semibold text-ink">COBA20</code>.
            </p>
          </div>
          <PricingCards />
        </div>
      </section>

      {/* ============================== FAQ ============================== */}
      <section id="faq" className="bg-mint">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:py-28">
          <h2 className="font-display text-[clamp(28px,3.6vw,44px)] font-bold leading-[1]" style={{ fontStretch: '82%' }}>
            Pertanyaan yang sering masuk
          </h2>
          <div className="divide-y-[2px] divide-ink/80 border-y-[2.5px] border-ink">
            {FAQS.map((f, i) => (
              <details key={f.q} className="group" open={i === 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Plus className="h-6 w-6 shrink-0 text-ink transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[62ch] pb-6 text-[15px] leading-relaxed text-ink/80">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ============================== CTA ============================== */}
      <section className="bg-mint px-4 pb-16 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 rounded-[28px] border-[2.5px] border-ink bg-pink px-6 py-12 text-ink shadow-[8px_8px_0_#14161C] sm:px-10 lg:flex-row lg:items-center lg:py-16">
          <h2
            className="max-w-[18ch] font-display text-[clamp(30px,4.4vw,54px)] font-bold leading-[0.98]"
            style={{ fontStretch: '80%' }}
          >
            Arsip video panjangmu sudah berisi puluhan klip.
          </h2>
          <Link
            to={user ? '/dashboard' : '/daftar'}
            className="shrink-0 rounded-xl border-[2.5px] border-ink bg-sun px-6 py-3.5 text-[15px] font-bold text-ink shadow-[4px_4px_0_#14161C] transition hover:translate-x-[2px] hover:translate-y-[2px] hover:shadow-[2px_2px_0_#14161C]"
          >
            {user ? 'Buka proyek saya' : 'Buat akun gratis'}
          </Link>
        </div>
      </section>

      <footer className="border-t-[2.5px] border-ink bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-12 sm:px-6 md:flex-row md:justify-between">
          <div className="max-w-xs">
            <BrandMark tone="dark" />
            <p className="mt-3 text-[14px] leading-relaxed text-zinc-400">
              Pemotong klip vertikal untuk kreator Indonesia. Dibuat di Yogyakarta.
            </p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-14 gap-y-2 text-[14px] text-zinc-300">
            <a href="#cara-kerja" className="hover:text-sun">
              Cara kerja
            </a>
            <Link to="/masuk" className="hover:text-sun">
              Masuk
            </Link>
            <a href="#studio" className="hover:text-sun">
              Studio
            </a>
            <Link to="/daftar" className="hover:text-sun">
              Daftar
            </Link>
            <Link to="/harga" className="hover:text-sun">
              Harga
            </Link>
            <a href="#faq" className="hover:text-sun">
              FAQ
            </a>
          </nav>
        </div>
        <div className="mx-auto max-w-6xl px-4 pb-10 text-[13px] text-zinc-400 sm:px-6">
          © {new Date().getFullYear()} CobaKlip
        </div>
      </footer>
    </div>
  );
}
