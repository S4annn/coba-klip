import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, Upload } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { SiteFooter } from '../components/SiteFooter';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Project } from '../types';

/*
  Konsep "alas potong" (antislop R-31):
  - Latar: alas potong hijau dengan grid 1 cm / 5 cm dan garis 45 derajat. Alasan: CobaKlip "menggunting"
    video, jadi meja kerja kreator adalah metafora utamanya (bukan pola dekorasi).
  - Bahan: kertas putih, selotip, foto cetak. Bayangan tipis hanya untuk menandai benda di atas alas.
  - Warna: hijau alas, putih kertas, tinta, dan biru kobalt dari logo untuk tombol utama.
  - Huruf: Plus Jakarta Sans (isi & judul); Kalam (tulisan tangan) khusus untuk catatan kecil di meja.
  - Gerak: hanya hover (kertas sedikit terangkat). Tidak ada animasi otomatis.
  - Foto: ilustrasi di /public/showcase, diberi keterangan.
*/

const CUT = '#D23A21';

const STRIPS = [
  { img: '/showcase/podcast.jpg', pos: '28% 50%', rot: -5, label: 'podcast', words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG'] },
  { img: '/showcase/facecam.jpg', pos: '58% 40%', rot: 3, label: 'reaksi', words: ['GILA', 'INI', 'BENERAN'] },
  { img: '/showcase/gameplay.jpg', pos: '50% 50%', rot: -2, label: 'game + facecam', words: ['TINGGAL', 'SATU', 'NYAWA'], cam: '/showcase/facecam.jpg' },
];

const STEPS = [
  { title: 'Tempel link atau unggah MP4', desc: 'Link YouTube dibaca tanpa mengunduh seluruh video. File dari laptop sampai 500 MB.', rot: -1.5 },
  { title: 'Momen ditandai', desc: 'Setiap potongan punya alasan kenapa dipilih. Geser titik awal dan akhir kalau kurang pas.', rot: 1 },
  { title: 'Atur tampilan', desc: 'Gaya cepat per jenis konten, lalu ubah bingkai, subtitle, atau judul seperlunya.', rot: -0.8 },
  { title: 'Ekspor MP4', desc: '1080×1920 dengan subtitle tertanam, file .SRT, dan caption siap tempel.', rot: 1.6 },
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

/* ---------------- Bahan-bahan di meja ---------------- */

function Tape({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" className={`tape absolute h-7 w-28 ${className}`} style={style} />;
}

/** Penggaris sentimeter di tepi atas alas */
function RulerEdge() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 hidden h-6 overflow-hidden sm:block">
      <div className="flex h-full" style={{ width: 'max(100%, 2400px)' }}>
        {Array.from({ length: 60 }).map((_, i) => (
          <div key={i} className="relative w-10 shrink-0 border-l border-white/40">
            {i % 5 === 0 && <span className="absolute left-1 top-0.5 font-mono text-[10px] text-white/70">{i}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Catatan tulisan tangan dengan panah melengkung */
function Note({ children, className = '', arrow = 'down-left' }: { children: React.ReactNode; className?: string; arrow?: 'down-left' | 'down-right' | 'left' }) {
  const paths = {
    'down-left': 'M60 6 C 40 10, 20 22, 12 44 M12 44 L 6 34 M12 44 L 22 40',
    'down-right': 'M6 6 C 26 10, 46 22, 54 44 M54 44 L 60 34 M54 44 L 44 40',
    left: 'M62 20 C 44 8, 24 10, 8 22 M8 22 L 18 26 M8 22 L 14 12',
  };
  return (
    <div aria-hidden="true" className={`pointer-events-none absolute flex items-start gap-1 text-white ${className}`}>
      <span className="font-hand text-[22px] leading-tight">{children}</span>
      <svg width="66" height="50" viewBox="0 0 66 50" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="shrink-0">
        <path d={paths[arrow]} />
      </svg>
    </div>
  );
}

function Subtitle({ words }: { words: readonly string[] }) {
  return (
    <div className="absolute inset-x-2 bottom-[16%] flex flex-wrap justify-center gap-x-1 text-center">
      {words.map((w, i) => (
        <span
          key={`${w}-${i}`}
          className="text-[clamp(10px,1.2vw,16px)] font-extrabold leading-tight"
          style={{ color: i === 1 ? '#FFE14D' : '#FFFFFF', textShadow: '0 2px 0 rgba(0,0,0,.55)' }}
        >
          {w}
        </span>
      ))}
    </div>
  );
}

function Strip({ s, className = '' }: { s: (typeof STRIPS)[number]; className?: string }) {
  return (
    <figure
      className={`lift rot-sm-0 relative bg-white p-[6px] paper-shadow ${className}`}
      style={{ transform: `rotate(${s.rot}deg)`, ['--rot' as string]: `${s.rot}deg` }}
    >
      <div className="relative aspect-[9/16] overflow-hidden bg-zinc-900">
        {'cam' in s && s.cam ? (
          <>
            <img src={s.cam} alt="" width={300} height={190} className="absolute inset-x-0 top-0 h-[36%] w-full object-cover" style={{ objectPosition: '55% 35%' }} />
            <img src={s.img} alt="" width={300} height={340} className="absolute inset-x-0 bottom-0 h-[64%] w-full object-cover" style={{ objectPosition: s.pos }} />
          </>
        ) : (
          <img src={s.img} alt="" width={300} height={533} className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: s.pos }} />
        )}
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
        <Subtitle words={s.words} />
      </div>
      <figcaption className="font-hand px-1 pt-1.5 text-center text-[16px] leading-none text-zinc-700">{s.label}</figcaption>
    </figure>
  );
}

/* ---------------- Halaman ---------------- */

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
    <div className="mat min-h-screen text-zinc-950">
      <Navbar />

      <main className="mat-diagonal">
        {/* ============================== HERO ============================== */}
        <section className="relative overflow-hidden">
          <RulerEdge />
          <div className="mx-auto grid max-w-6xl gap-14 px-4 pb-10 pt-12 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-10 lg:pb-16 lg:pt-20">
            {/* Lembar kertas berisi judul + form */}
            <div className="relative self-start bg-sheet p-7 paper-shadow sm:p-10 lg:-rotate-[1.2deg]">
              <Tape className="-top-3.5 left-1/2 -translate-x-1/2 rotate-[2deg]" />
              <h1 className="max-w-[13ch] text-[clamp(40px,5.6vw,74px)] font-extrabold leading-[0.98] tracking-[-0.045em]">
                Gunting video panjangmu jadi klip.
              </h1>
              <p className="mt-5 max-w-[44ch] text-[17px] leading-relaxed text-zinc-600">
                Tempel link YouTube atau unggah MP4. CobaKlip menandai bagian terbaik, memasang subtitle, lalu
                menyiapkan potongan vertikal untuk TikTok, Reels, dan Shorts.
              </p>

              <form onSubmit={handleHeroSubmit} className="mt-7" noValidate>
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
                    className="min-h-12 min-w-0 flex-1 rounded-[8px] border-[1.5px] border-zinc-400 bg-white px-4 text-[16px] outline-none transition placeholder:text-zinc-400 focus:border-zinc-950"
                  />
                  <button
                    type="submit"
                    disabled={heroBusy}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[8px] px-6 text-[16px] font-bold text-white transition hover:brightness-110 active:brightness-95 disabled:opacity-60"
                    style={{ backgroundColor: CUT }}
                  >
                    {heroBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {heroBusy ? 'Membaca video…' : 'Gunting sekarang'}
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
                      className="inline-flex items-center gap-1 font-semibold text-zinc-800 underline decoration-zinc-400 underline-offset-4 hover:decoration-zinc-800"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Unggah MP4
                    </Link>
                  </p>
                )}
              </form>
            </div>

            {/* Foto cetak + potongan */}
            <div className="relative" aria-label="Ilustrasi: foto video lebar digunting menjadi tiga potongan vertikal" role="img">
              <div className="relative bg-white p-2 paper-shadow sm:p-2.5 lg:mt-4 lg:rotate-[1.6deg]">
                <Tape className="-left-6 -top-2 -rotate-[28deg]" />
                <Tape className="-bottom-2 -right-6 -rotate-[24deg]" />
                <div className="relative aspect-[16/9] overflow-hidden">
                  <img src="/showcase/podcast.jpg" alt="" width={1280} height={720} fetchPriority="high" className="h-full w-full object-cover" />
                  {/* garis gunting */}
                  <span className="absolute inset-y-0 left-[18%] border-l-[3px] border-dashed border-white" />
                  <span className="absolute inset-y-0 left-[49%] border-l-[3px] border-dashed border-white" />
                  <span className="absolute left-[18%] top-[-2px] -translate-x-1/2 text-[22px] leading-none text-white drop-shadow" aria-hidden="true">✂</span>
                </div>
              </div>
              <Note className="-top-12 left-[8%] hidden lg:flex" arrow="down-right">
                potong di sini
              </Note>

              <div className="mt-8 grid grid-cols-3 gap-3 sm:gap-6 lg:mt-10 lg:px-6">
                {STRIPS.map((s, i) => (
                  <Strip key={s.label} s={s} className={['', 'lg:mt-8', 'lg:-mt-2'][i]} />
                ))}
              </div>
              <p className="mt-6 text-right text-[12px] text-white/75">Foto ilustrasi.</p>
            </div>
          </div>
        </section>

        {/* ============================== CARA KERJA: POTONGAN KERTAS ============================== */}
        <section id="cara-kerja" className="relative">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
            <h2 className="max-w-[16ch] text-[clamp(32px,4.4vw,56px)] font-extrabold leading-[1] tracking-[-0.04em] text-white">
              Dari link sampai MP4.
            </h2>
            <ol className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
              {STEPS.map((s, i) => (
                <li
                  key={s.title}
                  className="lift rot-sm-0 relative bg-sheet p-6 pt-8 paper-shadow"
                  style={{ transform: `rotate(${s.rot}deg)`, ['--rot' as string]: `${s.rot}deg` }}
                >
                  <Tape className="-top-3 left-6 h-6 w-20 -rotate-[4deg]" />
                  <span className="font-hand text-[34px] font-bold leading-none" style={{ color: CUT }}>
                    {i + 1}.
                  </span>
                  <h3 className="mt-3 text-[18px] font-bold leading-snug tracking-[-0.02em]">{s.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">{s.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ============================== STUDIO: FOTO CETAK DENGAN ANOTASI ============================== */}
        <section id="studio" className="relative">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-end">
              <h2 className="max-w-[14ch] text-[clamp(32px,4.4vw,56px)] font-extrabold leading-[1] tracking-[-0.04em] text-white">
                Semua pengaturan di satu layar.
              </h2>
              <p className="max-w-[44ch] text-[16px] leading-relaxed text-white/85">
                Daftar klip di kiri, pratinjau 9:16 di tengah, pengaturan di kanan. Yang kamu ubah langsung terlihat
                sebelum dirender.
              </p>
            </div>
            <div className="relative mt-20">
              <Note className="-top-14 left-[3%] hidden md:flex" arrow="down-right">
                daftar klip
              </Note>
              <Note className="-top-14 left-[40%] hidden md:flex" arrow="down-right">
                pratinjau 9:16
              </Note>
              <Note className="-top-14 right-[8%] hidden md:flex" arrow="down-left">
                pengaturan
              </Note>
              <div className="relative bg-white p-2 paper-shadow sm:p-3 lg:-rotate-[0.6deg]">
                <Tape className="-top-3 left-[12%] rotate-[3deg]" />
                <Tape className="-top-3 right-[12%] -rotate-[3deg]" />
                <img
                  src="/showcase/studio.jpg"
                  alt="Studio CobaKlip: daftar klip di kiri, pratinjau video vertikal di tengah, pengaturan tampilan di kanan"
                  width={2160}
                  height={1290}
                  loading="lazy"
                  className="block w-full"
                />
              </div>
            </div>
          </div>
        </section>

        {/* ============================== HARGA: LEMBAR BERSIH ============================== */}
        <section id="harga" className="px-3 py-10 sm:px-6 lg:py-16">
          <div className="relative mx-auto max-w-6xl bg-sheet px-4 py-14 paper-shadow sm:px-10 lg:py-20">
            <Tape className="-top-3 left-10 -rotate-[3deg]" />
            <Tape className="-top-3 right-10 rotate-[3deg]" />
            <div className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <h2 className="max-w-[14ch] text-[clamp(32px,4.4vw,56px)] font-extrabold leading-[1] tracking-[-0.04em]">
                Bayar sesuai menit yang kamu render.
              </h2>
              <p className="max-w-[44ch] text-[15px] leading-relaxed text-zinc-600">
                Semua fitur Studio ada di setiap paket. Bedanya hanya jumlah menit, jumlah proyek, dan watermark.
              </p>
            </div>
            <PricingCards />
          </div>
        </section>

        {/* ============================== FAQ ============================== */}
        <section id="faq" className="px-3 py-10 sm:px-6 lg:py-16">
          <div className="relative mx-auto grid max-w-6xl gap-10 bg-sheet px-4 py-14 paper-shadow sm:px-10 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:rotate-[0.4deg] lg:py-20">
            <Tape className="-top-3 left-1/2 -translate-x-1/2 rotate-[1deg]" />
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

        {/* ============================== PENUTUP ============================== */}
        <section className="px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto flex max-w-6xl flex-col items-start gap-8 lg:flex-row lg:items-center lg:justify-between">
            <h2 className="max-w-[16ch] text-[clamp(32px,4.6vw,60px)] font-extrabold leading-[0.98] tracking-[-0.045em] text-white">
              Siapkan guntingnya. Klip pertamamu menunggu.
            </h2>
            <div className="relative bg-sheet p-6 paper-shadow lg:rotate-[2deg]">
              <Tape className="-top-3 left-1/2 h-6 w-20 -translate-x-1/2" />
              <Link
                to={user ? '/dashboard' : '/daftar'}
                className="inline-flex min-h-14 items-center rounded-[8px] px-8 text-[18px] font-bold text-white transition hover:brightness-110"
                style={{ backgroundColor: CUT }}
              >
                {user ? 'Buka proyek saya' : 'Buat akun gratis'}
              </Link>
              <p className="font-hand mt-3 text-center text-[17px] text-zinc-600">gratis, tanpa kartu kredit</p>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
