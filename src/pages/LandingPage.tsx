import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2, Plus, Upload } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { SiteFooter } from '../components/SiteFooter';
import { CropMarks } from '../components/CropMarks';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { Project } from '../types';

/*
  Keputusan desain (antislop R-31):
  - Warna: putih dingin + tinta + satu aksen kobalt (#2E3BFF) untuk tombol utama & tanda potong.
  - Motif: tanda potong (crop marks), karena produknya memotong bingkai lebar jadi vertikal.
  - Huruf: Bricolage Grotesque untuk judul (karakter kreator), Figtree untuk isi (mudah dibaca).
  - Gerak: MOTION 1, hanya hover. Tidak ada animasi otomatis.
  - Foto klip: foto ilustrasi di /public/showcase, diberi keterangan "contoh" (tidak diklaim sebagai hasil pengguna).
*/

const CUT = '#2E3BFF';

const LAYOUTS = [
  {
    img: '/showcase/podcast.jpg',
    pos: '30% 50%',
    name: 'Podcast dua orang',
    desc: 'Pembicara kiri di atas, kanan di bawah. Subtitle di tengah.',
    words: ['YANG', 'BIKIN', 'BETAH', 'ITU', 'PEMBUKANYA'],
    split: true,
  },
  {
    img: '/showcase/gameplay.jpg',
    pos: '50% 50%',
    name: 'Streaming game',
    desc: 'Facecam di atas, gameplay di bawah, cuplikan klimaks di detik awal.',
    words: ['TINGGAL', 'SATU', 'NYAWA'],
    cam: '/showcase/facecam.jpg',
  },
  {
    img: '/showcase/facecam.jpg',
    pos: '60% 40%',
    name: 'Satu pembicara',
    desc: 'Bingkai mengikuti wajah, judul tetap di atas video.',
    words: ['SIMPAN', 'POIN', 'KETIGA', 'INI'],
    title: 'Tips ngonten tiap hari',
  },
];

const STEPS = [
  {
    title: 'Tempel link atau unggah MP4',
    desc: 'Link YouTube dibaca tanpa mengunduh seluruh video, jadi siaran berjam-jam pun bisa. File dari laptop sampai 500 MB.',
  },
  {
    title: 'Cek momen yang ditandai',
    desc: 'Setiap potongan punya alasan kenapa dipilih. Geser titik awal dan akhir kalau kurang pas.',
  },
  {
    title: 'Atur tampilan',
    desc: 'Pilih gaya cepat sesuai jenis konten, lalu ubah bingkai, subtitle, atau judul seperlunya.',
  },
  {
    title: 'Ekspor dan unggah',
    desc: 'MP4 1080×1920 dengan subtitle tertanam, file .SRT, dan caption siap tempel.',
  },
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

const display: React.CSSProperties = { fontStretch: '78%' };

function Subtitle({ words, active }: { words: readonly string[]; active: number }) {
  return (
    <div className="absolute inset-x-3 bottom-[18%] flex flex-wrap justify-center gap-x-1.5 text-center">
      {words.map((w, i) => (
        <span
          key={`${w}-${i}`}
          className="font-display text-[clamp(12px,1.35vw,18px)] font-extrabold leading-tight"
          style={{ color: i === active ? '#FFE14D' : '#FFFFFF', textShadow: '0 2px 0 rgba(0,0,0,.55)' }}
        >
          {w}
        </span>
      ))}
    </div>
  );
}

function LayoutClip({ l }: { l: (typeof LAYOUTS)[number] }) {
  return (
    <div className="relative aspect-[9/16] overflow-hidden rounded-[10px] bg-zinc-900">
      {'split' in l && l.split ? (
        <>
          <img src={l.img} alt="" width={540} height={480} className="absolute inset-x-0 top-0 h-1/2 w-full object-cover" style={{ objectPosition: '22% 50%' }} />
          <img src={l.img} alt="" width={540} height={480} className="absolute inset-x-0 bottom-0 h-1/2 w-full object-cover" style={{ objectPosition: '80% 50%' }} />
        </>
      ) : 'cam' in l && l.cam ? (
        <>
          <img src={l.cam} alt="" width={540} height={360} className="absolute inset-x-0 top-0 h-[36%] w-full object-cover" style={{ objectPosition: '55% 35%' }} />
          <img src={l.img} alt="" width={540} height={600} className="absolute inset-x-0 bottom-0 h-[64%] w-full object-cover" style={{ objectPosition: l.pos }} />
        </>
      ) : (
        <img src={l.img} alt="" width={540} height={960} className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: l.pos }} />
      )}
      {'title' in l && l.title && (
        <div className="absolute inset-x-3 top-[9%] rounded-md bg-white px-2 py-1.5 text-center font-display text-[clamp(11px,1.1vw,15px)] font-bold leading-tight text-zinc-950">
          {l.title}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <Subtitle words={l.words} active={1} />
    </div>
  );
}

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
    <div className="min-h-screen bg-paper text-zinc-950">
      <Navbar />

      <main>
        {/* ============================== HERO ============================== */}
        <section className="mx-auto max-w-6xl px-4 pb-20 pt-12 sm:px-6 lg:pb-28 lg:pt-20">
          <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-16">
            <div>
              <h1
                className="max-w-[11ch] font-display text-[clamp(46px,7.4vw,100px)] font-extrabold leading-[0.9] tracking-[-0.045em]"
                style={display}
              >
                Satu video panjang, puluhan klip.
              </h1>
              <p className="mt-6 max-w-[42ch] text-[18px] leading-relaxed text-zinc-600">
                Tempel link YouTube atau unggah MP4. CobaKlip menandai momen yang layak dipotong, memasang subtitle, dan
                menyiapkan video vertikal untuk TikTok, Reels, dan Shorts.
              </p>

              <form onSubmit={handleHeroSubmit} className="mt-8 max-w-[520px]" noValidate>
                <label htmlFor="hero-url" className="mb-2 block text-[14px] font-medium text-zinc-800">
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
                    className="min-h-12 min-w-0 flex-1 rounded-[10px] border border-zinc-300 bg-white px-4 text-[16px] outline-none transition placeholder:text-zinc-400 focus:border-zinc-950"
                  />
                  <button
                    type="submit"
                    disabled={heroBusy}
                    className="inline-flex min-h-12 items-center justify-center gap-2 rounded-[10px] px-6 text-[16px] font-semibold text-white transition hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
                    style={{ backgroundColor: CUT }}
                  >
                    {heroBusy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    {heroBusy ? 'Membaca video…' : 'Cari momen'}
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
                      className="inline-flex items-center gap-1 font-medium text-zinc-800 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-800"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Unggah MP4
                    </Link>
                  </p>
                )}
              </form>
            </div>

            {/* Visual: bingkai lebar 16:9 dengan area potong 9:16, lalu hasilnya */}
            <figure className="relative" aria-label="Ilustrasi: bingkai video lebar dipotong menjadi klip vertikal">
              <div className="relative overflow-hidden rounded-[14px] bg-zinc-900">
                <img
                  src="/showcase/podcast.jpg"
                  alt="Contoh video podcast format lebar"
                  width={1280}
                  height={720}
                  fetchPriority="high"
                  className="block aspect-[16/9] w-full object-cover"
                />
                {/* Area di luar potongan diredupkan */}
                <div className="absolute inset-y-0 left-0 w-[19%] bg-white/55" />
                <div className="absolute inset-y-0 left-[50.6%] right-0 bg-white/55" />
                <div className="absolute inset-y-0 left-[19%] w-[31.6%]">
                  <CropMarks color={CUT} size={22} weight={4} inset={0} />
                </div>
                <span className="absolute left-[19%] top-3 ml-2 rounded px-1.5 py-0.5 font-mono text-[12px] font-semibold text-white" style={{ backgroundColor: CUT }}>
                  14:08
                </span>
              </div>

              <div className="relative -mt-[30%] ml-auto mr-[4%] w-[34%] rounded-[14px] bg-white p-1.5 shadow-[0_24px_48px_-24px_rgba(20,22,28,.45)]">
                <div className="relative aspect-[9/16] overflow-hidden rounded-[10px] bg-zinc-900">
                  <img
                    src="/showcase/podcast.jpg"
                    alt="Hasil potongan vertikal dengan subtitle"
                    width={540}
                    height={960}
                    className="absolute inset-0 h-full w-full object-cover"
                    style={{ objectPosition: '30% 50%' }}
                  />
                  <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
                  <Subtitle words={['BANYAK', 'YANG', 'SALAH', 'HITUNG']} active={2} />
                </div>
              </div>
              <figcaption className="mt-3 text-[13px] text-zinc-500">Foto ilustrasi.</figcaption>
            </figure>
          </div>
        </section>

        {/* ============================== CONTOH TATA LETAK ============================== */}
        <section id="studio" className="border-t border-zinc-200 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
            <div className="grid gap-12 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)] lg:items-center">
              <div>
                <h2 className="max-w-[13ch] font-display text-[clamp(32px,4.4vw,56px)] font-bold leading-[0.95] tracking-[-0.035em]" style={display}>
                  Bingkai yang pas untuk tiap jenis video.
                </h2>
                <p className="mt-5 max-w-[40ch] text-[16px] leading-relaxed text-zinc-600">
                  Podcast, siaran game, atau kelas online butuh potongan yang berbeda. Pilih gaya cepatnya, lalu ubah
                  detailnya di Studio.
                </p>
              </div>
              <div className="grid grid-cols-3 gap-5 sm:gap-6">
                {LAYOUTS.map((l, i) => (
                  <figure key={l.name} className={i === 1 ? 'sm:-translate-y-8' : ''}>
                    <div className="relative">
                      <LayoutClip l={l} />
                      <CropMarks color="#14161C" size={12} weight={2.5} inset={-6} />
                    </div>
                    <figcaption className="mt-4">
                      <div className="text-[14px] font-semibold sm:text-[15px]">{l.name}</div>
                      <p className="mt-1 hidden text-[14px] leading-snug text-zinc-500 sm:block">{l.desc}</p>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
            <p className="mt-10 text-[13px] text-zinc-500">Contoh tata letak dengan foto ilustrasi.</p>
          </div>
        </section>

        {/* ============================== STUDIO ============================== */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <h2 className="max-w-[18ch] font-display text-[clamp(32px,4.4vw,56px)] font-bold leading-[0.95] tracking-[-0.035em]" style={display}>
            Semua pengaturan di satu layar Studio.
          </h2>
          <div className="relative mt-10">
            <img
              src="/showcase/studio.jpg"
              alt="Studio CobaKlip: daftar klip di kiri, pratinjau video vertikal di tengah, pengaturan tampilan di kanan"
              width={2160}
              height={1290}
              loading="lazy"
              className="block w-full rounded-[12px] border border-zinc-200"
            />
            <CropMarks color={CUT} size={22} weight={3} inset={-10} />
          </div>
          <dl className="mt-10 grid gap-x-10 gap-y-6 text-[15px] sm:grid-cols-3">
            <div>
              <dt className="font-semibold">Daftar klip</dt>
              <dd className="mt-1 text-zinc-600">Diurutkan dari skor tertinggi, lengkap dengan alasan kenapa dipilih.</dd>
            </div>
            <div>
              <dt className="font-semibold">Pratinjau 9:16</dt>
              <dd className="mt-1 text-zinc-600">Subtitle, judul, dan bingkai terlihat persis seperti hasil MP4.</dd>
            </div>
            <div>
              <dt className="font-semibold">Panel tampilan</dt>
              <dd className="mt-1 text-zinc-600">Dikelompokkan dari yang paling sering dipakai, sisanya bisa dilipat.</dd>
            </div>
          </dl>
        </section>

        {/* ============================== CARA KERJA ============================== */}
        <section id="cara-kerja" className="border-y border-zinc-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:py-28">
            <h2 className="max-w-[12ch] font-display text-[clamp(32px,4.4vw,56px)] font-bold leading-[0.95] tracking-[-0.035em]" style={display}>
              Dari link sampai MP4.
            </h2>
            <ol className="divide-y divide-zinc-200 border-y border-zinc-200">
              {STEPS.map((s, i) => (
                <li key={s.title} className="grid grid-cols-[48px_minmax(0,1fr)] gap-4 py-6">
                  <span className="font-display text-[28px] font-bold leading-none text-zinc-500" style={display}>
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-[18px] font-semibold">{s.title}</h3>
                    <p className="mt-1.5 max-w-[58ch] text-[15px] leading-relaxed text-zinc-600">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* ============================== HARGA ============================== */}
        <section id="harga" className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
          <div className="mb-10 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <h2 className="max-w-[14ch] font-display text-[clamp(32px,4.4vw,56px)] font-bold leading-[0.95] tracking-[-0.035em]" style={display}>
              Bayar sesuai menit yang kamu render.
            </h2>
            <p className="max-w-[44ch] text-[15px] leading-relaxed text-zinc-600">
              Semua fitur Studio ada di setiap paket. Bedanya hanya jumlah menit, jumlah proyek, dan watermark.
            </p>
          </div>
          <PricingCards />
        </section>

        {/* ============================== FAQ ============================== */}
        <section id="faq" className="border-t border-zinc-200 bg-white">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-20 sm:px-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)] lg:py-28">
            <h2 className="font-display text-[clamp(28px,3.4vw,44px)] font-bold leading-[1] tracking-[-0.03em]" style={display}>
              Pertanyaan yang sering masuk
            </h2>
            <div className="divide-y divide-zinc-200 border-y border-zinc-200">
              {FAQS.map((f, i) => (
                <details key={f.q} className="group" open={i === 0}>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 py-5 text-[17px] font-semibold [&::-webkit-details-marker]:hidden">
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
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-24">
          <div className="relative flex flex-col items-start justify-between gap-6 px-2 py-6 sm:flex-row sm:items-center sm:px-8 sm:py-10">
            <CropMarks color={CUT} size={26} weight={4} inset={0} />
            <h2 className="max-w-[20ch] font-display text-[clamp(26px,3.4vw,42px)] font-bold leading-[1] tracking-[-0.03em]" style={display}>
              Coba potong satu video hari ini.
            </h2>
            <Link
              to={user ? '/dashboard' : '/daftar'}
              className="inline-flex min-h-12 shrink-0 items-center rounded-[10px] px-6 text-[16px] font-semibold text-white transition hover:brightness-110"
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
