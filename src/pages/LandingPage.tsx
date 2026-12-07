import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, Upload } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { SiteFooter } from '../components/SiteFooter';
import { CropMarks } from '../components/CropMarks';
import { ScrollRuler } from '../components/ScrollRuler';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Project } from '../types';

/*
  Konsep: halaman depan berbentuk layar editor video (antislop R-31).
  - Judul duduk di jalur subtitle (T1), foto di jalur video (V1), gelombang di jalur audio (A1).
    Alasan: pengguna CobaKlip adalah orang yang mengedit video; mereka mengenali bahasa visual ini.
  - Warna: putih + tinta + kobalt #2E3BFF (bingkai potong, aksen) + merah playhead #FF2E5F.
    Merah hanya dipakai untuk playhead, seperti di editor sungguhan.
  - Label jalur (T1, V1, A1) dan timecode memakai font mono karena memang data waktu/jalur editor.
  - Huruf: Plus Jakarta Sans (dibuat untuk identitas Jakarta; bersih, profesional).
  - Gerak: hanya playhead di penggaris atas yang mengikuti gulir. Tidak ada animasi otomatis.
  - Foto: ilustrasi dari /public/showcase, diberi keterangan.
*/

const CUT = '#2E3BFF';
const FRAMES = ['/showcase/podcast.jpg', '/showcase/facecam.jpg', '/showcase/gameplay.jpg'];

const CLIPS = [
  {
    tc: '00:41',
    at: 13,
    width: 8.5,
    img: '/showcase/podcast.jpg',
    pos: '30% 50%',
    name: 'Podcast',
    note: 'Bingkai mengikuti pembicara, subtitle menyala per kata.',
    words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG'],
  },
  {
    tc: '01:58',
    at: 46,
    width: 7.5,
    img: '/showcase/facecam.jpg',
    pos: '58% 40%',
    name: 'Reaksi streamer',
    note: 'Wajah di tengah, judul tetap terlihat di atas.',
    words: ['GILA', 'INI', 'BENERAN', 'ADA'],
    title: 'Pintu rahasianya kebuka',
  },
  {
    tc: '02:44',
    at: 75,
    width: 10,
    img: '/showcase/gameplay.jpg',
    pos: '50% 50%',
    name: 'Gameplay + facecam',
    note: 'Facecam di atas, permainan di bawah.',
    words: ['TINGGAL', 'SATU', 'NYAWA'],
    cam: '/showcase/facecam.jpg',
  },
];

const STEPS = [
  { title: 'Tempel link atau unggah MP4', desc: 'Link YouTube dibaca tanpa mengunduh seluruh video. File dari laptop sampai 500 MB.', grow: 2 },
  { title: 'Momen ditandai', desc: 'Setiap potongan punya alasan kenapa dipilih. Geser titik awal dan akhir kalau kurang pas.', grow: 3 },
  { title: 'Atur tampilan', desc: 'Gaya cepat per jenis konten, lalu ubah bingkai, subtitle, atau judul seperlunya.', grow: 4 },
  { title: 'Ekspor MP4', desc: '1080×1920 dengan subtitle tertanam, file .SRT, dan caption siap tempel.', grow: 2.5 },
];

const FAQS = [
  {
    q: 'Apakah video YouTube yang panjang harus diunduh dulu?',
    a: 'Tidak. Judul, transkrip, dan bagian yang paling sering diputar ulang dibaca langsung dari YouTube. Hanya potongan yang kamu render yang diunduh.',
  },
  {
    q: 'Apa yang dihitung sebagai menit render?',
    a: 'Menit terpakai saat klip dirender jadi MP4, sesuai panjang klip. Klip 30 detik memakai 0,5 menit. Membuka proyek, menganalisa, dan mengedit gratis. Kuota diisi ulang tiap bulan.',
  },
  {
    q: 'Kalau link YouTube tidak bisa diambil?',
    a: 'Kadang YouTube membatasi akses dari server. Kalau itu terjadi, unggah file MP4-nya langsung. Semua fitur Studio tetap bisa dipakai.',
  },
  {
    q: 'Bisa pakai API key AI milik sendiri?',
    a: 'Bisa. Di Pengaturan kamu bisa memasukkan key Google Gemini (gratis dari AI Studio), Groq, atau OpenAI.',
  },
  {
    q: 'Bagaimana cara membayar paket berbayar?',
    a: 'Lewat Midtrans: QRIS, virtual account bank, atau kartu. Paket aktif begitu pembayaran terkonfirmasi, tanpa tagihan otomatis.',
  },
];

function TrackLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="hidden w-10 shrink-0 self-center font-mono text-[12px] font-semibold text-zinc-400 sm:block" aria-hidden="true">
      {children}
    </span>
  );
}

function Waveform({ count = 160 }: { count?: number }) {
  const bars = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < count; i++) out.push(0.15 + Math.abs(Math.sin(i * 0.37) * Math.cos(i * 0.11)) * 0.85);
    return out;
  }, [count]);
  return (
    <div className="flex h-12 flex-1 items-center gap-[2px] sm:h-14">
      {bars.map((v, i) => (
        <span key={i} className="flex-1 rounded-[1px] bg-zinc-300" style={{ height: `${v * 100}%` }} />
      ))}
    </div>
  );
}

function Subtitle({ words }: { words: readonly string[] }) {
  return (
    <div className="absolute inset-x-3 bottom-[17%] flex flex-wrap justify-center gap-x-1.5 text-center">
      {words.map((w, i) => (
        <span
          key={`${w}-${i}`}
          className="text-[clamp(11px,1.5vw,20px)] font-extrabold leading-tight"
          style={{ color: i === 1 ? '#FFE14D' : '#FFFFFF', textShadow: '0 2px 0 rgba(0,0,0,.55)' }}
        >
          {w}
        </span>
      ))}
    </div>
  );
}

function ResultClip({ c }: { c: (typeof CLIPS)[number] }) {
  return (
    <div className="relative aspect-[9/16] overflow-hidden rounded-[12px] bg-zinc-900">
      {'cam' in c && c.cam ? (
        <>
          <img src={c.cam} alt="" width={540} height={346} className="absolute inset-x-0 top-0 h-[36%] w-full object-cover" style={{ objectPosition: '55% 35%' }} />
          <img src={c.img} alt="" width={540} height={614} className="absolute inset-x-0 bottom-0 h-[64%] w-full object-cover" style={{ objectPosition: c.pos }} />
        </>
      ) : (
        <img src={c.img} alt="" width={540} height={960} className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: c.pos }} />
      )}
      {'title' in c && c.title && (
        <div className="absolute inset-x-3 top-[8%] rounded-md bg-white px-2 py-1.5 text-center text-[clamp(10px,1.2vw,16px)] font-bold leading-tight text-zinc-950">
          {c.title}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <Subtitle words={c.words} />
    </div>
  );
}

const h2 = 'text-[clamp(32px,4.4vw,56px)] font-extrabold leading-[1] tracking-[-0.04em]';

export function LandingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [heroUrl, setHeroUrl] = useState('');
  const [heroBusy, setHeroBusy] = useState(false);
  const [heroErr, setHeroErr] = useState('');

  const handleHeroSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = heroUrl.trim();
    setHeroErr('');
    if (!url) {
      setHeroErr('Tempel link video YouTube dulu, atau pilih unggah MP4.');
      return;
    }
    if (!user) {
      navigate(`/daftar?yt=${encodeURIComponent(url)}`);
      return;
    }
    setHeroBusy(true);
    try {
      const res = await api.post<{ project: Project }>('/api/projects/youtube', { url, clipFocus: 'auto', clipLength: 'auto' });
      navigate(`/studio/${res.project.id}`);
    } catch (err: any) {
      setHeroErr(err.message || 'Link YouTube tidak bisa dibaca. Periksa lagi tautannya.');
    } finally {
      setHeroBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FBFBFC] text-zinc-950">
      <Navbar />
      <ScrollRuler />

      <main>
        {/* ============================== HERO: LAYAR EDITOR ============================== */}
        <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 lg:pb-24 lg:pt-14">
          {/* T1: jalur subtitle berisi judul */}
          <div className="flex gap-2">
            <TrackLabel>T1</TrackLabel>
            <h1 className="flex flex-1 flex-wrap gap-2 text-[clamp(40px,7.2vw,96px)] font-extrabold leading-none tracking-[-0.045em]">
              <span className="rounded-[12px] bg-zinc-950 px-[0.32em] pb-[0.2em] pt-[0.14em] text-white">Potong</span>
              <span className="rounded-[12px] px-[0.32em] pb-[0.2em] pt-[0.14em] text-white" style={{ backgroundColor: CUT }}>
                video panjang
              </span>
              <span className="flex-1 whitespace-nowrap rounded-[12px] bg-[#E9EBF0] px-[0.32em] pb-[0.2em] pt-[0.14em]">jadi klip.</span>
            </h1>
          </div>

          {/* V1 + A1 dengan bingkai potong */}
          <div className="relative mt-4" aria-hidden="true">
            <div className="flex gap-2">
              <TrackLabel>V1</TrackLabel>
              <div className="grid h-[72px] flex-1 grid-cols-6 gap-[3px] overflow-hidden rounded-[10px] sm:h-[104px] sm:grid-cols-10">
                {Array.from({ length: 10 }).map((_, i) => (
                  <img
                    key={i}
                    src={FRAMES[i % 3]}
                    alt=""
                    width={160}
                    height={104}
                    className={`h-full w-full object-cover ${i >= 6 ? 'hidden sm:block' : ''}`}
                    style={{ objectPosition: `${(i * 41) % 100}% 50%` }}
                  />
                ))}
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              <TrackLabel>A1</TrackLabel>
              <Waveform />
            </div>

            {/* Bingkai potong di atas V1 + A1 */}
            <div className="pointer-events-none absolute -bottom-1.5 -top-1.5 left-0 right-0 sm:left-12">
              {CLIPS.map((c) => (
                <div
                  key={c.tc}
                  className="absolute inset-y-0 rounded-[10px] border-[3px]"
                  style={{ left: `${c.at}%`, width: `${c.width}%`, borderColor: CUT, backgroundColor: 'rgba(46,59,255,.14)' }}
                >
                  <span className="absolute left-0 top-[calc(100%+6px)] font-mono text-[12px] font-semibold" style={{ color: CUT }}>
                    {c.tc}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Penjelasan + form */}
          <div className="mt-14 grid gap-8 sm:pl-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
            <p className="max-w-[46ch] text-[18px] leading-relaxed text-zinc-600">
              Tempel link YouTube atau unggah MP4. CobaKlip menandai momen yang layak dipotong, memasang subtitle, dan
              menyiapkan video 9:16 untuk TikTok, Reels, dan Shorts.
            </p>
            <form onSubmit={handleHeroSubmit} noValidate>
              <label htmlFor="hero-url" className="mb-2 block text-[14px] font-semibold text-zinc-800">
                Link video YouTube
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  id="hero-url"
                  type="url"
                  inputMode="url"
                  value={heroUrl}
                  onChange={(e) => setHeroUrl(e.target.value)}
                  placeholder="https://youtu.be/…"
                  aria-invalid={Boolean(heroErr)}
                  aria-describedby={heroErr ? 'hero-err' : undefined}
                  className="min-h-12 min-w-0 flex-1 rounded-[10px] border-[1.5px] border-zinc-300 bg-white px-4 text-[16px] outline-none transition placeholder:text-zinc-400 focus:border-zinc-950"
                />
                <button
                  type="submit"
                  disabled={heroBusy}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-6 text-[16px] font-bold text-white transition hover:brightness-110 active:brightness-95 disabled:opacity-60"
                  style={{ backgroundColor: CUT }}
                >
                  {heroBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  {heroBusy ? 'Membaca video…' : 'Potong jadi klip'}
                </button>
              </div>
              {heroErr ? (
                <p id="hero-err" role="alert" className="mt-2.5 text-[14px] text-rose-700">
                  {heroErr}
                </p>
              ) : (
                <p className="mt-2.5 text-[14px] text-zinc-500">
                  Gratis 30 menit render per bulan.{' '}
                  <Link
                    to={user ? '/dashboard' : '/daftar'}
                    className="inline-flex items-center gap-1 font-semibold text-zinc-800 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-800"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    Unggah MP4
                  </Link>
                </p>
              )}
            </form>
          </div>
        </section>

        {/* ============================== HASIL POTONGAN ============================== */}
        <section id="contoh" className="border-t border-zinc-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
              <h2 className={`max-w-[14ch] ${h2}`}>Tiga tanda biru, tiga klip vertikal.</h2>
              <p className="max-w-[44ch] text-[16px] leading-relaxed text-zinc-600">
                Setiap potongan di timeline langsung punya versi 9:16, lengkap dengan bingkai dan subtitle yang sesuai
                jenis kontennya.
              </p>
            </div>
            <div className="mt-14 grid grid-cols-3 gap-5 sm:gap-8">
              {CLIPS.map((c, i) => (
                <figure key={c.tc} className={['', 'sm:mt-16', 'sm:mt-6'][i]}>
                  <div className="mb-3 flex items-center gap-2 font-mono text-[12px] font-semibold" style={{ color: CUT }}>
                    <span className="hidden h-[3px] w-6 rounded-full sm:inline-block" style={{ backgroundColor: CUT }} />
                    {c.tc}
                  </div>
                  <div className="relative">
                    <ResultClip c={c} />
                    <CropMarks color={CUT} size={14} weight={3} inset={-6} />
                  </div>
                  <figcaption className="mt-4">
                    <div className="text-[14px] font-bold sm:text-[16px]">{c.name}</div>
                    <p className="mt-1 hidden text-[14px] leading-snug text-zinc-500 sm:block">{c.note}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
            <p className="mt-10 text-[13px] text-zinc-500">Foto ilustrasi.</p>
          </div>
        </section>

        {/* ============================== CARA KERJA: SATU JALUR ============================== */}
        <section id="cara-kerja" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <h2 className={`max-w-[16ch] ${h2}`}>Dari link sampai MP4, dalam satu jalur.</h2>
          <ol className="mt-12 flex flex-col gap-2 lg:flex-row">
            {STEPS.map((s, i) => {
              const dark = i === 0 || i === 3;
              return (
                <li
                  key={s.title}
                  className={`rounded-[12px] p-5 lg:min-h-[220px] ${i === 0 ? 'bg-zinc-950' : i === 3 ? '' : 'bg-[#E9EBF0]'} ${dark ? 'text-white' : ''}`}
                  style={{ flexGrow: s.grow, flexBasis: 0, backgroundColor: i === 3 ? CUT : undefined }}
                >
                  <span className={`font-mono text-[12px] font-semibold ${dark ? 'text-white/75' : 'text-zinc-600'}`}>Langkah {i + 1}</span>
                  <h3 className="mt-3 text-[19px] font-bold leading-snug tracking-[-0.02em]">{s.title}</h3>
                  <p className={`mt-2 text-[15px] leading-relaxed ${dark ? 'text-white/85' : 'text-zinc-600'}`}>{s.desc}</p>
                </li>
              );
            })}
          </ol>
        </section>

        {/* ============================== STUDIO ============================== */}
        <section id="studio" className="border-y border-zinc-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
              <h2 className={`max-w-[14ch] ${h2}`}>Semua pengaturan di satu layar.</h2>
              <p className="max-w-[44ch] text-[16px] leading-relaxed text-zinc-600">
                Daftar klip di kiri, pratinjau 9:16 di tengah, pengaturan di kanan. Yang kamu ubah langsung terlihat
                sebelum dirender.
              </p>
            </div>
            <div className="relative mt-12">
              <img
                src="/showcase/studio.jpg"
                alt="Studio CobaKlip: daftar klip di kiri, pratinjau video vertikal di tengah, pengaturan tampilan di kanan"
                width={2160}
                height={1290}
                loading="lazy"
                className="block w-full rounded-[12px] border border-zinc-200"
              />
              <CropMarks color={CUT} size={24} weight={3} inset={-10} />
            </div>
          </div>
        </section>

        {/* ============================== HARGA ============================== */}
        <section id="harga" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <h2 className={`max-w-[14ch] ${h2}`}>Bayar sesuai menit yang kamu render.</h2>
            <p className="max-w-[44ch] text-[15px] leading-relaxed text-zinc-600">
              Semua fitur Studio ada di setiap paket. Bedanya hanya jumlah menit, jumlah proyek, dan watermark.
            </p>
          </div>
          <PricingCards />
        </section>

        {/* ============================== FAQ ============================== */}
        <section id="faq" className="border-t border-zinc-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:py-28">
            <h2 className="text-[clamp(28px,3.4vw,44px)] font-extrabold leading-[1.05] tracking-[-0.035em]">Pertanyaan yang sering masuk</h2>
            <div className="divide-y divide-zinc-200 border-y border-zinc-200">
              {FAQS.map((f, i) => (
                <details key={f.q} className="group" open={i === 0}>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-bold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <Plus className="h-5 w-5 shrink-0 text-zinc-500 transition-transform group-open:rotate-45" aria-hidden="true" />
                  </summary>
                  <p className="max-w-[62ch] pb-6 text-[15px] leading-relaxed text-zinc-600">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ============================== PENUTUP: KLIP TERAKHIR DI JALUR ============================== */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <div className="flex-[3] rounded-[14px] bg-zinc-950 p-7 text-white sm:p-10">
              <h2 className="max-w-[18ch] text-[clamp(28px,3.6vw,46px)] font-extrabold leading-[1] tracking-[-0.04em]">
                Coba potong satu video hari ini.
              </h2>
            </div>
            <Link
              to={user ? '/dashboard' : '/daftar'}
              className="flex min-h-16 flex-1 items-center justify-center rounded-[14px] px-6 py-6 text-[18px] font-bold text-white transition hover:brightness-110"
              style={{ backgroundColor: CUT }}
            >
              {user ? 'Buka proyek saya' : 'Buat akun gratis'}
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
