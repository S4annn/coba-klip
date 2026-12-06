// Lapisan keamanan ringan tanpa dependensi tambahan:
// rate limit per IP, header keamanan, dan daftar origin CORS.

const buckets = new Map();

/**
 * Rate limiter in-memory (cukup untuk 1 instance server / VPS).
 * @param {{ windowMs: number, max: number, key?: string }} opts
 */
export function rateLimit({ windowMs, max, key = 'default' }) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const id = `${key}:${ip}`;
    const now = Date.now();
    let b = buckets.get(id);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(id, b);
    }
    b.count += 1;
    if (b.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((b.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: `Terlalu banyak permintaan. Coba lagi dalam ${retryAfterSec} detik.`,
        retryAfterSec,
      });
    }
    next();
  };
}

// Bersihkan bucket kedaluwarsa agar memori tidak terus tumbuh
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref?.();

export function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}

/**
 * CORS: hanya origin yang terdaftar di CORS_ORIGINS (dipisah koma) + origin
 * yang sama dengan host. Tanpa konfigurasi, permintaan lintas-origin ditolak.
 */
export function corsOptions() {
  const allowed = String(process.env.CORS_ORIGINS || process.env.APP_URL || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return {
    credentials: true,
    origin(origin, cb) {
      if (!origin) return cb(null, true); // same-origin / curl / server-to-server
      if (allowed.includes(origin.replace(/\/+$/, ''))) return cb(null, true);
      if (process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return cb(null, true);
      }
      return cb(null, false);
    },
  };
}

/** Konversi angka aman: NaN/Infinity -> fallback */
export function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Antrean render global sederhana agar FFmpeg tidak membuat server kehabisan RAM. */
export function createJobQueue(concurrency = 1) {
  let active = 0;
  const waiting = [];
  const pump = () => {
    while (active < concurrency && waiting.length) {
      const { fn, resolve, reject } = waiting.shift();
      active += 1;
      Promise.resolve()
        .then(fn)
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          pump();
        });
    }
  };
  return {
    run(fn) {
      return new Promise((resolve, reject) => {
        waiting.push({ fn, resolve, reject });
        pump();
      });
    },
    get pending() {
      return waiting.length;
    },
    get active() {
      return active;
    },
  };
}
