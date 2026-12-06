export const PLANS = {
  gratis: {
    id: 'gratis',
    name: 'Gratis',
    badge: 'Mulai Coba',
    description: 'Cocok untuk mencoba alur clipping otomatis dan melihat hasil export nyata.',
    monthlyPrice: 0,
    yearlyPrice: 0,
    creditsMinutes: 30,
    maxProjects: 3,
    maxResolution: '720p',
    watermark: true,
    features: [
      '30 menit kredit proses video / bulan',
      'Maksimal 3 proyek aktif',
      'Auto-detect momen viral & skor AI',
      'Crop 9:16, 1:1, 4:5, dan 16:9',
      'Editor subtitle interaktif',
      'Export 720p (dengan watermark CobaKlip.id)',
    ],
  },
  kreator: {
    id: 'kreator',
    name: 'Kreator',
    badge: 'Hemat',
    description: 'Untuk kreator solo, clipper freelance, dan podcaster rutin setiap minggu.',
    monthlyPrice: 99000,
    yearlyPrice: 79000,
    creditsMinutes: 180,
    maxProjects: 30,
    maxResolution: '1080p HD',
    watermark: false,
    features: [
      '180 menit kredit proses video / bulan',
      'Hingga 30 proyek aktif',
      'Export 1080p Full HD tanpa watermark',
      'Semua gaya subtitle (Hormozi, Neon, Minimal)',
      'Mode Fit Blur Background otomatis',
      'Import link YouTube & upload hingga 500MB',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    badge: 'Paling Populer',
    popular: true,
    description: 'Pilihan terbaik untuk clipper profesional & channel berkembang pesat.',
    monthlyPrice: 249000,
    yearlyPrice: 199000,
    creditsMinutes: 600,
    maxProjects: 200,
    maxResolution: '1080p 60fps',
    watermark: false,
    features: [
      '600 menit kredit proses video / bulan',
      'Hingga 200 proyek aktif',
      'Export 1080p 60fps tanpa watermark',
      'Prioritas antrean render lebih cepat',
      'Analisis skor viral & rekomendasi hook',
      'Download MP4 + preset subtitle kustom',
    ],
  },
  agensi: {
    id: 'agensi',
    name: 'Agensi',
    badge: 'Skala Tim',
    description: 'Dirancang untuk agensi clipping, manajemen talent, dan rumah produksi.',
    monthlyPrice: 599000,
    yearlyPrice: 479000,
    creditsMinutes: 2000,
    maxProjects: 1000,
    maxResolution: '1080p / 4K Ready',
    watermark: false,
    features: [
      '2.000 menit kredit proses video / bulan',
      'Kapasitas multi-klien & proyek besar',
      'Tanpa watermark + hak komersial penuh',
      'Render prioritas tertinggi',
      'Invoice resmi pajak & riwayat terpusat',
      'Dukungan prioritas WhatsApp & email',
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
