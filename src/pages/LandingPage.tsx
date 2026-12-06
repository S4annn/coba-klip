import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, Upload } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { SiteFooter } from '../components/SiteFooter';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { CLIP_COLORS } from '../lib/clipColors';
import type { Project } from '../types';

/* ------------------------------------------------------------------ */
/* Konten                                                              */
/* ------------------------------------------------------------------ */

const FRAMES = ['/showcase/podcast.jpg', '/showcase/facecam.jpg', '/showcase/gameplay.jpg'];

const CUTS = [
  {
    left: 8,
    width: 9,
    img: '/showcase/podcast.jpg',
    pos: '38% 50%',
    tc: '00:14:08',
    dur: '41 dtk',
    title: 'Kenapa usaha sering boncos di bulan ketiga',
    words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG', 'ARUS KAS'],
  },
  {
    left: 45,
    width: 8,
    img: '/showcase/facecam.jpg',
    pos: '62% 40%',
    tc: '01:12:40',
    dur: '33 dtk',
    title: 'Reaksi pas lorong rahasia kebuka',
    words: ['GILA', 'INI', 'SERIUSAN', 'ADA', 'JALAN?'],
  },
  {
    left: 76,
    width: 10,
    img: '/showcase/gameplay.jpg',
    pos: '50% 50%',
    tc: '02:41:15',
    dur: '52 dtk',
    title: 'Clutch satu lawan empat di menit terakhir',
    words: ['TINGGAL', 'SATU', 'NYAWA', 'DAN', 'MENANG'],
  },
];

const STEPS = [
  {
    title: 'Tempel link atau unggah video',
    desc: 'Link YouTube dibaca tanpa mengunduh seluruh video, jadi siaran berjam-jam pun bisa. File MP4 dari laptop sampai 500 MB.',
  },
  {
    title: 'Momen terbaik ditandai',
    desc: 'Transkrip, bagian yang paling sering diputar ulang, dan bab video dipakai untuk memilih potongan dengan pembuka yang kuat.',
  },
  {
    title: 'Rapikan di Studio',
    desc: 'Geser titik awal dan akhir, pilih bingkai, susun facecam di atas gameplay, lalu edit subtitle kata per kata.',
  },
  {
    title: 'Unduh MP4',
    desc: 'Video 1080×1920 dengan subtitle tertanam, ditambah file .SRT dan caption siap tempel untuk TikTok, Reels, atau Shorts.',
  },
];

const FEATURES = [
  {
    title: 'Gaya cepat per jenis konten',
    desc: 'Podcast dua orang, streaming game, kelas, atau debat. Satu klik mengatur bingkai, subtitle, dan warna sekaligus.',
  },
  {
    title: 'Subtitle yang menyala per kata',
    desc: 'Kata yang sedang diucapkan disorot mengikuti suara. Teksnya bisa diedit, dirapikan AI, atau diterjemahkan.',
  },
  {
    title: 'Facecam di atas, game di bawah',
    desc: 'Tandai kotak webcam sekali, lalu terapkan ke semua klip dalam proyek yang sama.',
  },
];

const FAQS = [
  {
    q: 'Apakah video YouTube yang panjang harus diunduh dulu?',
    a: 'Tidak. CobaKlip membaca judul, transkrip, dan bagian yang paling sering diputar ulang langsung dari YouTube. Hanya potongan detik yang kamu render yang diunduh.',
  },
  {
    q: 'Apa yang dihitung sebagai menit render?',
    a: 'Menit terpakai saat klip dirender jadi MP4, sesuai panjang klip. Klip 30 detik memakai 0,5 menit. Membuka proyek, menganalisa, dan mengedit tidak memakai menit. Kuota diisi ulang tiap bulan.',
  },
  {
    q: 'Bisa pakai API key AI milik sendiri?',
    a: 'Bisa. Di Pengaturan kamu bisa memasukkan key Google Gemini (gratis dari AI Studio), Groq, atau OpenAI.',
  },
  {
    q: 'Kalau link YouTube tidak bisa diambil?',
    a: 'Kadang YouTube membatasi akses dari server. Kalau itu terjadi, unggah file MP4-nya langsung. Semua fitur Studio tetap sama.',
  },
  {
    q: 'Bagaimana cara membayar paket berbayar?',
    a: 'Lewat Midtrans: QRIS (GoPay, OVO, DANA, ShopeePay), virtual account bank, atau kartu. Paket aktif begitu pembayaran terkonfirmasi, tanpa tagihan otomatis.',
  },
];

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
/* Komponen                                                            */
/* ------------------------------------------------------------------ */

function VerticalClip({
  img,
  pos,
  words,
  tick,
  accent,
}: {
  img: string;
  pos: string;
  words: readonly string[];
  tick: number;
  accent: string;
}) {
  const active = tick % words.length;
  return (
    <div className="relative aspect-[9/16] overflow-hidden rounded-[12px] bg-night-3">
      <img src={img} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: pos }} />
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 to-transparent" />
      <div className="absolute inset-x-2.5 bottom-[20%] flex flex-wrap justify-center gap-x-1.5 text-center">
        {words.map((w, i) => (
          <span
            key={`${w}-${i}`}
            className="font-display text-[clamp(12px,1.45vw,19px)] font-extrabold leading-tight text-white transition-colors duration-150"
            style={{ color: i === active ? accent : undefined, textShadow: '0 2px 0 rgba(0,0,0,.6)' }}
          >
            {w}
          </span>
        ))}
      </div>
    </div>
  );
}

const display: React.CSSProperties = { fontStretch: '76%' };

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
  const wave = useWaveform(150);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 620);
    return () => window.clearInterval(id);
  }, []);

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
      const res = await api.post<{ project: Project }>('/api/projects/youtube', { url, clipFocus, clipLength: 'auto' });
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setHeroErr(err.message || 'Link YouTube tidak bisa dibaca. Periksa lagi tautannya.');
    } finally {
      setHeroBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-night text-white">
      <Navbar />

      {/* ============================== HERO ============================== */}
      <section className="overflow-hidden">
        <div className="mx-auto max-w-6xl px-4 pt-14 sm:px-6 lg:pt-20">
          <h1
            className="max-w-[13ch] font-display text-[clamp(46px,8.6vw,116px)] font-extrabold leading-[0.88] tracking-[-0.045em]"
            style={display}
          >
            Video panjang masuk. Klip vertikal keluar.
          </h1>

          <div className="mt-9 grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-end">
            <p className="max-w-[44ch] text-[17px] leading-relaxed text-zinc-400">
              Tempel link YouTube atau unggah MP4. CobaKlip menandai momen yang layak dipotong, memasang subtitle, lalu
              mengekspor MP4 9:16 untuk TikTok, Reels, dan Shorts.
            </p>

            <form onSubmit={handleHeroSubmit}>
              <label htmlFor="hero-url" className="sr-only">
                Link video YouTube
              </label>
              <div className="flex flex-col gap-2 rounded-[16px] bg-white p-1.5 sm:flex-row">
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
                  className="inline-flex items-center justify-center gap-2 rounded-[11px] bg-cut px-5 py-3 text-[15px] font-semibold text-white transition hover:bg-orange-500 disabled:opacity-60"
                >
                  {heroBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                  Cari momen
                </button>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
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
                        clipFocus === id ? 'bg-white text-ink' : 'text-zinc-400 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <Link
                  to={user ? '/dashboard' : '/daftar'}
                  className="inline-flex items-center gap-1.5 font-medium text-zinc-300 underline decoration-white/25 underline-offset-4 hover:text-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  atau unggah MP4
                </Link>
              </div>
              {heroErr && (
                <p role="alert" className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-[13px] text-rose-200">
                  {heroErr}
                </p>
              )}
            </form>
          </div>
        </div>

        {/* Timeline — elemen khas halaman */}
        <div className="mx-auto mt-16 max-w-6xl px-4 sm:px-6" aria-hidden="true">
          <div className="rounded-[20px] border border-white/8 bg-night-2 p-3 pb-11 sm:p-4 sm:pb-12">
            <div className="mb-3 flex items-center justify-between px-1 text-[12px] text-zinc-500">
              <span>podcast-episode-47.mp4</span>
              <span className="font-mono">02:58:12</span>
            </div>
            <div className="relative">
              <div className="grid h-[60px] grid-cols-8 gap-[3px] overflow-hidden rounded-[9px] sm:h-[84px] sm:grid-cols-12">
                {Array.from({ length: 12 }).map((_, i) => (
                  <img
                    key={i}
                    src={FRAMES[i % FRAMES.length]}
                    alt=""
                    className={`h-full w-full object-cover opacity-45 ${i >= 8 ? 'hidden sm:block' : ''}`}
                    style={{ objectPosition: `${(i * 37) % 100}% 50%` }}
                  />
                ))}
              </div>
              <div className="mt-2 flex h-[36px] items-center gap-[2px]">
                {wave.map((v, i) => (
                  <span key={i} className="flex-1 rounded-full bg-white/18" style={{ height: `${v * 100}%` }} />
                ))}
              </div>
              <div className="anim-playhead pointer-events-none absolute -top-1 bottom-0 w-px bg-white/60">
                <span className="absolute -left-[4px] -top-1 h-2 w-[9px] rounded-sm bg-white" />
              </div>
              {CUTS.map((c, i) => (
                <div
                  key={c.tc}
                  className="anim-cut absolute -top-1.5 bottom-[-6px] rounded-[8px] border-[2.5px]"
                  style={
                    {
                      left: `${c.left}%`,
                      width: `${c.width}%`,
                      borderColor: CLIP_COLORS[i].hex,
                      backgroundColor: `${CLIP_COLORS[i].hex}2E`,
                      animationDelay: `${250 + i * 220}ms`,
                      '--from': `${-60 - i * 40}%`,
                    } as React.CSSProperties
                  }
                >
                  <span
                    className="absolute left-0 top-[calc(100%+8px)] whitespace-nowrap rounded-md px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink"
                    style={{ backgroundColor: CLIP_COLORS[i].hex }}
                  >
                    {c.tc}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 px-[3%] pt-8 sm:gap-6 sm:px-[10%] lg:px-[15%]">
            {CUTS.map((c, i) => (
              <figure key={c.tc} className="anim-rise" style={{ animationDelay: `${1100 + i * 140}ms` }}>
                <div className="rounded-[16px] p-[5px]" style={{ backgroundColor: CLIP_COLORS[i].hex }}>
                  <VerticalClip img={c.img} pos={c.pos} words={c.words} tick={tick + i * 2} accent={CLIP_COLORS[i].hex} />
                </div>
                <figcaption className="mt-3 hidden sm:block">
                  <div className="text-[14px] font-semibold leading-snug text-white">{c.title}</div>
                  <div className="mt-1 text-[13px] text-zinc-500">
                    <span className="font-mono">{c.tc}</span>, {c.dur}
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>

        <p className="mx-auto mt-12 max-w-6xl px-4 pb-24 text-[14px] text-zinc-500 sm:px-6">
          Dari tiga jam podcast, tiga potongan ditandai dan langsung jadi klip vertikal. Gratis 30 menit render setiap
          bulan, tanpa kartu kredit.
        </p>
      </section>

      {/* ============================== STUDIO ============================== */}
      <section id="studio" className="border-t border-white/8">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] lg:items-end">
            <h2 className="max-w-[14ch] font-display text-[clamp(34px,5vw,64px)] font-bold leading-[0.95]" style={display}>
              Satu layar untuk memotong, merapikan, dan mengekspor.
            </h2>
            <p className="max-w-[46ch] text-[16px] leading-relaxed text-zinc-400">
              Daftar klip di kiri, pratinjau 9:16 di tengah, pengaturan di kanan. Semua yang kamu ubah langsung terlihat
              sebelum dirender.
            </p>
          </div>

          <div className="mt-12 overflow-hidden rounded-[18px] border border-white/10 bg-night-2">
            <img
              src="/showcase/studio.jpg"
              alt="Tampilan Studio CobaKlip: daftar klip, pratinjau video vertikal dengan subtitle, dan panel pengaturan"
              className="block w-full"
              loading="lazy"
            />
          </div>

          <div className="mt-12 grid gap-10 sm:grid-cols-3">
            {FEATURES.map((f, i) => (
              <div key={f.title}>
                <span className="block h-1 w-10 rounded-full" style={{ backgroundColor: CLIP_COLORS[i].hex }} />
                <h3 className="mt-4 font-display text-[20px] font-bold leading-snug">{f.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-zinc-400">{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ============================== CARA KERJA ============================== */}
      <section id="cara-kerja" className="bg-night-2">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <h2 className="max-w-[16ch] font-display text-[clamp(34px,5vw,64px)] font-bold leading-[0.95]" style={display}>
            Dari tautan sampai file MP4.
          </h2>
          <ol className="mt-14 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="border-t border-white/12 pt-5">
                <span className="font-display text-[44px] font-extrabold leading-none text-zinc-600" style={display}>
                  {i + 1}
                </span>
                <h3 className="mt-5 font-display text-[20px] font-bold leading-snug">{s.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-zinc-400">{s.desc}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ============================== HARGA ============================== */}
      <section id="harga" className="bg-paper text-ink">
        <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6 lg:py-32">
          <div className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <h2 className="max-w-[14ch] font-display text-[clamp(34px,5vw,64px)] font-bold leading-[0.95]" style={display}>
              Bayar sesuai menit yang kamu render.
            </h2>
            <p className="max-w-[44ch] text-[15px] leading-relaxed text-zinc-600">
              Mulai gratis dengan 30 menit per bulan. Semua fitur editor ada di setiap paket, tanpa tagihan otomatis.
            </p>
          </div>
          <PricingCards />
        </div>
      </section>

      {/* ============================== FAQ ============================== */}
      <section id="faq">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-24 sm:px-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:py-32">
          <h2 className="font-display text-[clamp(30px,3.8vw,48px)] font-bold leading-[1]" style={display}>
            Pertanyaan yang sering masuk
          </h2>
          <div className="divide-y divide-white/10 border-y border-white/10">
            {FAQS.map((f, i) => (
              <details key={f.q} className="group" open={i === 0}>
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <Plus className="h-5 w-5 shrink-0 text-zinc-500 transition-transform group-open:rotate-45" />
                </summary>
                <p className="max-w-[62ch] pb-6 text-[15px] leading-relaxed text-zinc-400">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* ============================== CTA ============================== */}
      <section className="px-4 pb-24 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 rounded-[24px] bg-cut px-6 py-12 sm:px-10 lg:flex-row lg:items-center lg:py-16">
          <h2 className="max-w-[17ch] font-display text-[clamp(30px,4.4vw,56px)] font-bold leading-[0.95]" style={display}>
            Arsip video panjangmu sudah berisi puluhan klip.
          </h2>
          <Link
            to={user ? '/dashboard' : '/daftar'}
            className="shrink-0 rounded-xl bg-white px-6 py-3.5 text-[15px] font-semibold text-ink transition hover:bg-zinc-100"
          >
            {user ? 'Buka proyek saya' : 'Buat akun gratis'}
          </Link>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
