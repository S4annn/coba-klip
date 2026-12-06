export const PLANS = {
  gratis: {
    id: 'gratis',
    name: 'Gratis',
    badge: 'Mulai Coba',
    description: 'Untuk mencoba seluruh alur, dari link sampai MP4.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    creditsMinutes: 30,
    maxProjects: 3,
    maxResolution: '1080p',
    watermark: true,
    features: [
      '30 menit render per bulan',
      '3 proyek aktif',
      'Pemilihan momen otomatis',
      'Subtitle otomatis + editor kata per kata',
      'Semua rasio: 9:16, 1:1, 4:5, 16:9',
      'Ekspor 1080p dengan watermark kecil',
    ],
  },
  kreator: {
    id: 'kreator',
    name: 'Kreator',
    badge: 'Hemat',
    description: 'Untuk kreator solo dan clipper yang posting tiap minggu.',
    monthlyPrice: 99000,
    yearlyPrice: 79000,
    creditsMinutes: 180,
    maxProjects: 30,
    maxResolution: '1080p',
    watermark: false,
    features: [
      '180 menit render per bulan',
      '30 proyek aktif',
      'Ekspor 1080p tanpa watermark',
      'Semua gaya subtitle & preset',
      'Facecam + gameplay, cuplikan pembuka',
      'Unggah MP4 sampai 500 MB',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Paling Populer',
    popular: true,
    description: 'Untuk clipper yang mengunggah setiap hari.',
    monthlyPrice: 249000,
    yearlyPrice: 199000,
    creditsMinutes: 600,
    maxProjects: 200,
    maxResolution: '1080p',
    watermark: false,
    features: [
      '600 menit render per bulan',
      '200 proyek aktif',
      'Ekspor 1080p tanpa watermark',
      'Gabung beberapa klip jadi satu video',
      'Transkrip, caption & hashtag otomatis',
      'Semua fitur paket Kreator',
    ],
  },
  agensi: {
    id: 'agensi',
    name: 'Agensi',
    badge: 'Skala Tim',
    description: 'Untuk agensi clipping dan rumah produksi.',
    monthlyPrice: 599000,
    yearlyPrice: 479000,
    creditsMinutes: 2000,
    maxProjects: 1000,
    maxResolution: '1080p',
    watermark: false,
    features: [
      '2.000 menit render per bulan',
      '1.000 proyek aktif',
      'Ekspor 1080p tanpa watermark',
      'Boleh dipakai untuk klien komersial',
      'Invoice untuk setiap pembayaran',
      'Bantuan lewat email',
    ],
  },
};

// Kode promo publik. Repo ini publik, jadi kode rahasia JANGAN ditulis di sini —
// tambahkan lewat env PROMO_CODES, contoh: PROMO_CODES="LAUNCH50:50,TEMAN10:10"
const DEFAULT_PROMOS = {
  COBA20: { code: 'COBA20', discountPercent: 20, label: 'Diskon 20% Pengguna Baru CobaKlip' },
};

function loadEnvPromos() {
  const out = {};
  for (const part of String(process.env.PROMO_CODES || '').split(',')) {
    const [rawCode, rawPct] = part.split(':').map((x) => String(x || '').trim());
    const code = rawCode.toUpperCase();
    const pct = Number(rawPct);
    if (/^[A-Z0-9]{3,20}$/.test(code) && pct > 0 && pct <= 90) {
      out[code] = { code, discountPercent: pct, label: `Diskon ${pct}%` };
    }
  }
  return out;
}

export const PROMO_CODES = { ...DEFAULT_PROMOS, ...loadEnvPromos() };

export function getPlan(planId) {
  return PLANS[planId] || PLANS.gratis;
}
