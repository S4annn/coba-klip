import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  IS_VERCEL,
  DB_MODE,
  ROOT_DIR,
  UPLOADS_DIR,
  THUMBS_DIR,
  RENDERS_DIR,
  SUBS_DIR,
  ensureDbReady,
  dbGet,
  dbAll,
  dbRun,
  hashPassword,
  verifyPassword,
  generateId,
  generateOtpCode,
  createSession,
  getUserBySessionToken,
} from './db.js';
import { PLANS, PROMO_CODES, getPlan } from './plans.js';
import { sendOtpEmail, getEmailConfigStatus } from './mailer.js';
import {
  extractYoutubeId,
  inspectYoutubeInstant,
  downloadYoutubeSlice,
  downloadYoutubeAudioSlice,
  transcribeWithGroqWhisper,
  transcribeWithGeminiAudio,
  transcribeYoutubeClipWithGemini,
  buildYoutubeClipsPlan,
  sliceTranscriptForClip,
  polishSubtitlesWithAI,
  translateSubtitlesWithAI,
  generateSocialCaptionWithAI,
  buildSrtContent,
  callLLMJson,
  probeVideo,
  generateThumbnail,
  analyzeVideoForClips,
  detectActiveSpeakerKeyframes,
  detectYoutubeSpeakerKeyframesWithGemini,
  renderClipVideo,
  compileClipsVideo,
} from './media.js';

import crypto from 'node:crypto';
import archiver from 'archiver';
import { rateLimit, securityHeaders, corsOptions, num, createJobQueue } from './security.js';
import { midtransEnabled, createSnapTransaction, verifyMidtransSignature, mapMidtransStatus } from './payments.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
// Jumlah render paralel: ikut RENDER_CONCURRENCY, atau otomatis dari jumlah inti CPU dan RAM.
const AUTO_RENDER_CONCURRENCY = Math.max(
  1,
  Math.min(3, Math.floor(os.cpus().length / 2), Math.floor(os.totalmem() / (1.5 * 1024 ** 3)))
);
const renderQueue = createJobQueue(Math.max(1, Number(process.env.RENDER_CONCURRENCY) || AUTO_RENDER_CONCURRENCY));
const rendersInFlight = new Set();
/** Status render yang sedang berjalan: { stage, pct, startedAt, queuedAt } per clipId (hanya di memori). */
const renderProgress = new Map();
/** Urutan klip yang menunggu giliran render, untuk menampilkan posisi antrean. */
const renderWaitOrder = [];

function setRenderStage(clipId, stage, pct = null) {
  const cur = renderProgress.get(clipId) || { queuedAt: Date.now() };
  renderProgress.set(clipId, {
    ...cur,
    stage,
    pct: pct === null ? (cur.stage === stage ? cur.pct ?? null : null) : Math.max(0, Math.min(100, Math.round(pct))),
    startedAt: cur.startedAt || (stage !== 'queued' ? Date.now() : undefined),
  });
}

function renderProgressFor(clipId) {
  const p = renderProgress.get(clipId);
  if (!p) return null;
  const pos = renderWaitOrder.indexOf(clipId);
  return {
    stage: p.stage,
    pct: p.pct ?? null,
    queuePosition: pos >= 0 ? pos + 1 : 0,
    elapsedSec: p.startedAt ? Math.round((Date.now() - p.startedAt) / 1000) : 0,
  };
}

// ======================= ANALISA DI LATAR BELAKANG =======================
// Analisa video (baca YouTube, transkrip, pilih momen) bisa lebih dari 60 detik. Proxy Vercel memutus
// permintaan setelah ~60 dtk (504), jadi analisa dijalankan di latar belakang dan klien memantau statusnya.
const analysisQueue = createJobQueue(Math.max(1, Number(process.env.ANALYSIS_CONCURRENCY) || 2));
/** Status analisa per proyek (memori): { kind, stage, startedAt, engine, aiError } */
const projectJobs = new Map();

const ANALYSIS_STAGE_LABEL = {
  queued: 'Menunggu giliran',
  reading: 'Membaca video',
  transcribing: 'Mendengarkan audio',
  choosing: 'Memilih momen terbaik',
  saving: 'Menyimpan klip',
};

function projectJobFor(projectId) {
  const j = projectJobs.get(projectId);
  if (!j) return null;
  return {
    kind: j.kind,
    stage: j.stage,
    label: ANALYSIS_STAGE_LABEL[j.stage] || 'Menganalisa',
    elapsedSec: Math.round((Date.now() - j.startedAt) / 1000),
    engine: j.engine || null,
    aiError: j.aiError || null,
  };
}

function friendlyAnalysisError(raw) {
  const msg = String(raw || '');
  if (/dibatasi YouTube|Sign in to confirm|not a bot|403|429/i.test(msg)) {
    return 'YouTube menolak permintaan server untuk video ini. Coba lagi beberapa menit lagi, atau unggah file MP4-nya.';
  }
  if (/private|tidak tersedia|unavailable|removed|dihapus/i.test(msg)) {
    return 'Video tidak bisa dibuka (privat, dihapus, atau dibatasi wilayah). Periksa link-nya.';
  }
  if (/Invalid data found|moov atom|could not find codec/i.test(msg)) {
    return 'File video rusak atau formatnya tidak didukung. Coba ekspor ulang sebagai MP4 (H.264).';
  }
  return msg && msg.length <= 160 ? msg : 'Analisa gagal karena kesalahan di server. Coba lagi sebentar lagi.';
}

/**
 * Jalankan analisa proyek di latar belakang.
 * fn(setStage) mengembalikan { engine, aiError } opsional.
 * keepReadyOnFail: untuk analisa ulang, proyek tetap 'ready' (klip lama masih bisa dipakai) dan error disimpan.
 */
function runProjectJob(projectId, kind, fn, { keepReadyOnFail = false, onFail = null } = {}) {
  const job = { kind, stage: 'queued', startedAt: Date.now() };
  projectJobs.set(projectId, job);
  const setStage = (stage) => {
    job.stage = stage;
  };
  analysisQueue
    .run(async () => {
      setStage('reading');
      return fn(setStage);
    })
    .then(async (note) => {
      job.stage = 'done';
      job.engine = note?.engine || null;
      job.aiError = note?.aiError || null;
      await dbRun("UPDATE projects SET status = 'ready', error_message = NULL WHERE id = ?", [projectId]);
    })
    .catch(async (err) => {
      console.error('[CobaKlip Analisa] gagal', projectId, err?.message);
      const friendly = friendlyAnalysisError(err?.message);
      job.stage = 'failed';
      job.aiError = friendly;
      try {
        if (onFail) await onFail(err);
        await dbRun('UPDATE projects SET status = ?, error_message = ? WHERE id = ?', [
          keepReadyOnFail ? 'ready' : 'failed',
          friendly.slice(0, 300),
          projectId,
        ]);
      } catch {
        // abaikan
      }
    })
    .finally(() => {
      // Simpan ringkasan sebentar supaya klien sempat membacanya
      setTimeout(() => {
        if (projectJobs.get(projectId) === job) projectJobs.delete(projectId);
      }, 10 * 60 * 1000).unref?.();
    });
}

/** Ubah pesan teknis FFmpeg / yt-dlp menjadi penjelasan yang bisa ditindaklanjuti pengguna. */
function friendlyRenderError(raw) {
  const msg = String(raw || '');
  if (/dibatasi YouTube|Sign in to confirm|not a bot|HTTP Error 403|429/i.test(msg)) {
    return 'YouTube sedang menolak permintaan server untuk video ini. Coba lagi beberapa menit lagi, atau unggah file MP4-nya.';
  }
  if (/melewati batas waktu|timed out|timeout/i.test(msg)) {
    return 'Render terlalu lama untuk server saat ini. Coba lagi, atau pendekkan durasi klip.';
  }
  if (/No space left/i.test(msg)) return 'Penyimpanan server penuh. Hubungi pengelola situs.';
  if (/Cannot allocate memory|Killed|SIGKILL|out of memory/i.test(msg)) {
    return 'Server kehabisan memori saat merender. Coba lagi sebentar lagi, atau pilih bingkai yang lebih sederhana.';
  }
  if (/moov atom|Invalid data found|could not find codec|Error opening input/i.test(msg)) {
    return 'File video sumber rusak atau formatnya tidak didukung. Unggah ulang file MP4-nya.';
  }
  if (/tidak tersedia|not found|ENOENT/i.test(msg)) {
    return 'Video sumber sudah tidak ada di server. Unggah ulang atau buat proyek baru dari link-nya.';
  }
  return msg.length > 160 ? 'Render gagal karena kesalahan di server. Coba lagi; kalau masih gagal, hubungi kami.' : msg || 'Render gagal.';
}

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors(corsOptions()));
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

// Batasi percobaan login / OTP per IP (mencegah brute force & spam email)
const authLimiter = rateLimit({ key: 'auth', windowMs: 15 * 60 * 1000, max: 40 });
const otpSendLimiter = rateLimit({ key: 'otp-send', windowMs: 60 * 60 * 1000, max: 12 });
app.use('/api/auth', (req, res, next) => (req.method === 'POST' ? authLimiter(req, res, next) : next()));
app.use(
  ['/api/auth/register/request-otp', '/api/auth/register/resend-otp', '/api/auth/login/request-otp', '/api/auth/forgot-password/request-otp'],
  otpSendLimiter
);
// Batasi pekerjaan berat (AI / unduh YouTube) per IP
const importLimiter = rateLimit({ key: 'import', windowMs: 60 * 60 * 1000, max: 30 });
app.use(
  ['/api/projects/youtube', '/api/projects/upload', '/api/uploads/start'],
  (req, res, next) => (req.method === 'POST' ? importLimiter(req, res, next) : next())
);

// Pastikan schema DB siap sebelum route API dijalankan (termasuk cold start serverless)
app.use('/api', async (_req, _res, next) => {
  await ensureDbReady();
  next();
});

// Media static serving dengan dukungan Range Request (HTTP 206) untuk scrubbing video
// Hanya file media yang boleh disajikan dari folder storage (cegah HTML/JS ter-upload dieksekusi browser)
const MEDIA_EXT_RE = /\.(mp4|mov|webm|mkv|m4v|avi|jpg|jpeg|png|webp|zip)$/i;
function mediaOnly(req, res, next) {
  if (!MEDIA_EXT_RE.test(req.path)) return res.status(404).end();
  res.setHeader('Cache-Control', 'private, max-age=3600');
  next();
}
app.use('/media/uploads', mediaOnly, express.static(UPLOADS_DIR, { dotfiles: 'ignore', index: false }));
app.use('/media/thumbnails', mediaOnly, express.static(THUMBS_DIR, { dotfiles: 'ignore', index: false }));
app.use(
  '/media/renders',
  mediaOnly,
  (req, res, next) => {
    if (req.query?.download) {
      const fn = String(req.query.download).replace(/[^a-zA-Z0-9._-]/g, '') || 'cobaklip.mp4';
      res.setHeader('Content-Disposition', `attachment; filename="${fn}"`);
    }
    next();
  },
  express.static(RENDERS_DIR, { dotfiles: 'ignore', index: false })
);

// Multer storage untuk upload video lokal (hingga 500MB di lokal)
const ALLOWED_VIDEO_EXT = ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi'];
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    // Ekstensi dipaksa dari allowlist — jangan pernah percaya nama file dari user
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_VIDEO_EXT.includes(rawExt) ? rawExt : '.mp4';
    cb(null, `${generateId('vid_')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_VIDEO_EXT.includes(ext) && (file.mimetype.startsWith('video/') || file.mimetype === 'application/octet-stream')) {
      cb(null, true);
    } else {
      cb(new Error('Format file harus berupa video (MP4, MOV, WebM, atau MKV).'));
    }
  },
});

function getSessionToken(req) {
  const cookieToken = req.cookies?.kk_session;
  if (cookieToken) return cookieToken;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return null;
}

function setSessionCookie(res, token) {
  const req = res.req;
  const origin = req?.headers?.origin || '';
  const host = req?.headers?.host || '';
  const isHttps = Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' || IS_VERCEL);
  const isCrossOrigin = Boolean(origin && host && !origin.includes(host));
  res.cookie('kk_session', token, {
    httpOnly: true,
    sameSite: isCrossOrigin && isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 14,
  });
}

function readAiCookie(req) {
  try {
    const raw = req.cookies?.ck_ai_cfg;
    if (!raw) return null;
    const decoded = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (decoded && typeof decoded.key === 'string') {
      return { key: decoded.key.trim(), provider: decoded.provider === 'openai' ? 'openai' : 'gemini' };
    }
  } catch {
    // ignore malformed cookie
  }
  return null;
}

function setAiCookie(res, apiKey, provider) {
  const req = res.req;
  const isHttps = Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https' || IS_VERCEL);
  if (!apiKey) {
    res.clearCookie('ck_ai_cfg', { path: '/' });
    return;
  }
  const encoded = Buffer.from(JSON.stringify({ key: apiKey, provider }), 'utf8').toString('base64url');
  res.cookie('ck_ai_cfg', encoded, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 30,
  });
}

async function requireAuth(req, res, next) {
  const token = getSessionToken(req);
  const user = await getUserBySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
  }
  // Jika running di Vercel /tmp dan container baru tidak punya key di DB, pulihkan dari HttpOnly cookie!
  if (!user.ai_api_key) {
    const cookieAi = readAiCookie(req);
    if (cookieAi?.key) {
      user.ai_api_key = cookieAi.key;
      user.ai_provider = cookieAi.provider;
    }
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

async function formatUserResponse(user) {
  const planDetails = getPlan(user.plan);
  const projectCount = Number((await dbGet('SELECT COUNT(*) AS cnt FROM projects WHERE user_id = ?', [user.id]))?.cnt || 0);
  const clipCount = Number((await dbGet('SELECT COUNT(*) AS cnt FROM clips WHERE user_id = ?', [user.id]))?.cnt || 0);
  const renderedCount = Number(
    (await dbGet("SELECT COUNT(*) AS cnt FROM clips WHERE user_id = ? AND status = 'rendered'", [user.id]))?.cnt || 0
  );

  const { ai_api_key, groq_api_key, yt_cookies, brand_kits_json, ...safeUser } = user;
  const effectiveGroq =
    groq_api_key || (String(ai_api_key || '').startsWith('gsk_') ? ai_api_key : '') || process.env.GROQ_API_KEY || '';
  let brandKits = [];
  try {
    brandKits = JSON.parse(brand_kits_json || '[]');
    if (!Array.isArray(brandKits)) brandKits = [];
  } catch {
    brandKits = [];
  }

  return {
    ...safeUser,
    has_ai_key: Boolean(ai_api_key || process.env.GEMINI_API_KEY),
    ai_key_masked: ai_api_key ? `${ai_api_key.slice(0, 6)}••••${ai_api_key.slice(-4)}` : '',
    has_groq_key: Boolean(effectiveGroq),
    groq_key_masked: groq_api_key ? `${groq_api_key.slice(0, 6)}••••${groq_api_key.slice(-4)}` : '',
    has_yt_cookies: Boolean(String(yt_cookies || '').trim().length > 20),
    brand_kits: brandKits,
    credits_remaining: Math.max(0, Math.round((user.credits_minutes - user.credits_used) * 10) / 10),
    planDetails,
    stats: {
      projectCount,
      clipCount,
      renderedCount,
    },
  };
}

function parseClipRow(row) {
  let subtitles = [];
  let editConfig = {};
  let scoreBreakdown = {};
  try {
    subtitles = JSON.parse(row.subtitles_json || '[]');
  } catch {
    subtitles = [];
  }
  try {
    editConfig = JSON.parse(row.edit_config_json || '{}');
  } catch {
    editConfig = {};
  }
  try {
    scoreBreakdown = JSON.parse(row.score_breakdown_json || '{}');
  } catch {
    scoreBreakdown = {};
  }
  return {
    ...row,
    subtitles,
    edit_config: {
      colorPreset: editConfig.colorPreset || 'crisp',
      speed: Number(editConfig.speed) || 1,
      subScale: Number(editConfig.subScale) || 1,
      subPosition: editConfig.subPosition || 'bottom',
      subOffsetSec: Number(editConfig.subOffsetSec) || 0,
      highlightColor: editConfig.highlightColor || 'yellow',
      karaokeMode: Boolean(editConfig.karaokeMode),
      autoEmoji: Boolean(editConfig.autoEmoji),
      titlePosition: editConfig.titlePosition || 'auto',
      titleTiming: editConfig.titleTiming || (editConfig.titlePosition === 'hidden' ? 'hidden' : 'full'),
      cameraStyle: editConfig.cameraStyle || (row.enable_zoom ? 'punch_zoom' : 'static'),
      ...(Number.isFinite(Number(editConfig.focalX)) ? { focalX: Math.max(0, Math.min(100, Number(editConfig.focalX))) } : {}),
      cameraKeyframes: Array.isArray(editConfig.cameraKeyframes) ? editConfig.cameraKeyframes : [],
      facecamBox: editConfig.facecamBox || { x: 0.72, y: 0.66, w: 0.26, h: 0.30, camRatio: 0.38 },
      hookTeaser: editConfig.hookTeaser || { enabled: false, startSec: 12, durationSec: 3.5, label: 'CUPLIKAN' },
      removeSilence: Boolean(editConfig.removeSilence),
      vignette: Boolean(editConfig.vignette),
      progressBar: Boolean(editConfig.progressBar),
      letterbox: Boolean(editConfig.letterbox),
      creatorHandle: editConfig.creatorHandle || '',
      metaAuthor: editConfig.metaAuthor || '',
      metaCopyright: editConfig.metaCopyright || '',
      mirror: Boolean(editConfig.mirror),
      fadeInOut: editConfig.fadeInOut !== false,
      voiceBoost: editConfig.voiceBoost !== false,
      subsEdited: editConfig.subsEdited === true,
      subsStale: editConfig.subsStale === true,
      cutRanges: Array.isArray(editConfig.cutRanges)
        ? editConfig.cutRanges
            .map((r) => ({ start: Number(r?.start) || 0, end: Number(r?.end) || 0 }))
            .filter((r) => r.end > r.start + 0.05)
            .slice(0, 60)
        : [],
    },
    score_breakdown: {
      hook: Number(scoreBreakdown.hook) || row.viral_score || 85,
      retention: Number(scoreBreakdown.retention) || Math.max(70, (row.viral_score || 85) - 2),
      shareability: Number(scoreBreakdown.shareability) || Math.max(70, (row.viral_score || 85) - 1),
    },
    social_caption: row.social_caption || '',
    output_url: row.output_filename ? `/media/renders/${row.output_filename}` : null,
  };
}

function formatProjectRow(row, includeTranscript = false) {
  const thumbUrl = row.thumbnail_filename
    ? row.thumbnail_filename.startsWith('http')
      ? row.thumbnail_filename
      : `/media/thumbnails/${row.thumbnail_filename}`
    : null;
  const youtubeId = row.source_type === 'youtube' ? extractYoutubeId(row.source_url) : null;
  let transcript = [];
  if (includeTranscript) {
    try {
      transcript = JSON.parse(row.transcript_json || '[]');
    } catch {
      transcript = [];
    }
  }
  let analysis = null;
  try {
    const parsed = JSON.parse(row.analysis_json || '{}');
    if (parsed && (parsed.creator_name || parsed.content_type || parsed.video_summary || parsed.clip_strategy)) {
      analysis = parsed;
    }
  } catch {
    analysis = null;
  }
  const { transcript_json, analysis_json, ...rest } = row;
  return {
    ...rest,
    channel_name: row.channel_name || analysis?.creator_name || '',
    analysis,
    youtube_id: youtubeId,
    video_url: row.video_filename ? `/media/uploads/${row.video_filename}` : null,
    thumbnail_url: thumbUrl,
    ...(includeTranscript ? { transcript } : {}),
  };
}

async function insertClipsForProject(projectId, userId, clipDrafts) {
  const created = [];
  for (const c of clipDrafts) {
    const id = generateId('clp_');
    await dbRun(
      `INSERT INTO clips (
        id, project_id, user_id, title, hook_text, category, start_sec, end_sec,
        aspect_ratio, crop_mode, subtitle_style, enable_zoom, edit_config_json,
        social_caption, score_breakdown_json, subtitles_json, viral_score, viral_reason, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`,
      [
        id,
        projectId,
        userId,
        c.title,
        c.hook_text || '',
        c.category || 'Sorotan',
        c.start_sec,
        c.end_sec,
        c.aspect_ratio || '9:16',
        c.crop_mode || 'fit',
        c.subtitle_style || 'pov',
        c.enable_zoom ? 1 : 0,
        JSON.stringify(c.edit_config || {}),
        c.social_caption || '',
        JSON.stringify(c.score_breakdown || {}),
        JSON.stringify(c.subtitles || []),
        c.viral_score || 85,
        c.viral_reason || '',
      ]
    );
    const inserted = await dbGet('SELECT * FROM clips WHERE id = ?', [id]);
    created.push(parseClipRow(inserted));
  }
  return created;
}

// ======================= HEALTH & PLANS =======================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'CobaKlip API',
    runtime: IS_VERCEL ? 'vercel-serverless' : 'node-server',
    dbMode: DB_MODE,
    persistentDb: DB_MODE !== 'tmp-sqlite',
    payments: midtransEnabled() ? 'midtrans' : 'disabled',
    email: getEmailConfigStatus(),
    nativeRender: !IS_VERCEL,
    time: new Date().toISOString(),
  });
});

app.get('/api/plans', (_req, res) => {
  res.json({ plans: Object.values(PLANS) });
});

// ======================= AUTH ROUTES =======================

app.get('/api/auth/email-status', (_req, res) => {
  res.json(getEmailConfigStatus());
});

app.post('/api/auth/register/request-otp', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: 'Nama lengkap 2–80 karakter.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (password.length < 8 || password.length > 200) {
    return res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
  }

  const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    return res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
  }

  const recent = await dbGet(
    `SELECT resend_available_at FROM pending_verifications
     WHERE email = ? AND purpose = 'register'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (recent) {
    const waitMs = new Date(recent.resend_available_at).getTime() - Date.now();
    if (waitMs > 0) {
      const waitSec = Math.ceil(waitMs / 1000);
      return res.status(429).json({
        error: `Kode sudah dikirim. Tunggu ${waitSec} detik sebelum meminta kode baru.`,
        retryAfterSec: waitSec,
      });
    }
  }

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const resendAt = new Date(Date.now() + 60 * 1000).toISOString();

  try {
    const mailResult = await sendOtpEmail({
      to: email,
      code,
      purpose: 'register',
      name,
      expiresMinutes: 10,
    });

    await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'", [email]);
    await dbRun(
      `INSERT INTO pending_verifications (id, email, purpose, name, password_hash, code_hash, attempts, expires_at, resend_available_at)
       VALUES (?, ?, 'register', ?, ?, ?, 0, ?, ?)`,
      [generateId('otp_'), email, name, hashPassword(password), hashPassword(code), expiresAt, resendAt]
    );

    res.json({
      ok: true,
      email,
      expiresInSec: 600,
      cooldownSec: 60,
      deliveryMode: mailResult.deliveryMode,
      previewUrl: mailResult.previewUrl,
    });
  } catch (err) {
    console.error('[CobaKlip Mailer Error]', err);
    res.status(502).json({
      error: `Gagal mengirim email verifikasi (${err.message}). Periksa konfigurasi RESEND_API_KEY / SMTP.`,
    });
  }
});

app.post('/api/auth/register/resend-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const pending = await dbGet(
    `SELECT * FROM pending_verifications
     WHERE email = ? AND purpose = 'register'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (!pending) {
    return res.status(404).json({ error: 'Sesi pendaftaran tidak ditemukan. Silakan isi formulir kembali.' });
  }

  const waitMs = new Date(pending.resend_available_at).getTime() - Date.now();
  if (waitMs > 0) {
    const waitSec = Math.ceil(waitMs / 1000);
    return res.status(429).json({
      error: `Tunggu ${waitSec} detik lagi untuk mengirim ulang kode.`,
      retryAfterSec: waitSec,
    });
  }

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const resendAt = new Date(Date.now() + 60 * 1000).toISOString();

  try {
    const mailResult = await sendOtpEmail({
      to: email,
      code,
      purpose: 'register',
      name: pending.name,
      expiresMinutes: 10,
    });

    await dbRun(
      `UPDATE pending_verifications
       SET code_hash = ?, attempts = 0, expires_at = ?, resend_available_at = ?
       WHERE id = ?`,
      [hashPassword(code), expiresAt, resendAt, pending.id]
    );

    res.json({
      ok: true,
      email,
      expiresInSec: 600,
      cooldownSec: 60,
      deliveryMode: mailResult.deliveryMode,
      previewUrl: mailResult.previewUrl,
    });
  } catch (err) {
    console.error('[CobaKlip Mailer Resend Error]', err);
    res.status(502).json({ error: `Gagal mengirim ulang email: ${err.message}` });
  }
});

app.post('/api/auth/register/verify-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '').trim();

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi dengan benar.' });
  }

  const pending = await dbGet(
    `SELECT * FROM pending_verifications
     WHERE email = ? AND purpose = 'register'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (!pending) {
    return res.status(404).json({ error: 'Kode verifikasi tidak ditemukan. Silakan daftar ulang.' });
  }

  if (new Date(pending.expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: 'Kode verifikasi sudah kedaluwarsa. Klik "Kirim ulang kode".' });
  }

  if (pending.attempts >= 5) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan salah. Klik "Kirim ulang kode" untuk kode baru.' });
  }

  if (!verifyPassword(code, pending.code_hash)) {
    const nextAttempts = pending.attempts + 1;
    await dbRun('UPDATE pending_verifications SET attempts = ? WHERE id = ?', [nextAttempts, pending.id]);
    const left = Math.max(0, 5 - nextAttempts);
    return res.status(400).json({
      error: left > 0 ? `Kode verifikasi salah. Sisa percobaan: ${left}.` : 'Kode salah 5 kali. Silakan kirim ulang kode baru.',
    });
  }

  const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'", [email]);
    return res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
  }

  const palette = ['#27272A', '#3F3F46', '#18181B'];
  const avatarColor = palette[Math.floor(Math.random() * palette.length)];
  const userId = generateId('usr_');

  await dbRun(
    `INSERT INTO users (id, name, email, email_verified, password_hash, plan, billing_cycle, credits_minutes, credits_used, avatar_color)
     VALUES (?, ?, ?, 1, ?, 'gratis', 'monthly', 30, 0, ?)`,
    [userId, pending.name, email, pending.password_hash, avatarColor]
  );

  await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'", [email]);

  const { token } = await createSession(userId);
  setSessionCookie(res, token);

  const user = await getUserBySessionToken(token);
  res.status(201).json({ user: await formatUserResponse(user) });
});

app.post('/api/auth/register', (_req, res) => {
  return res.status(400).json({
    error: 'Pendaftaran wajib melewati verifikasi kode OTP email terlebih dahulu.',
  });
});

app.post('/api/auth/forgot-password/request-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
  }

  const userRow = await dbGet('SELECT id, name FROM users WHERE email = ?', [email]);
  if (!userRow) {
    return res.status(404).json({ error: 'Email tersebut belum terdaftar di CobaKlip.' });
  }

  const recent = await dbGet(
    `SELECT resend_available_at FROM pending_verifications
     WHERE email = ? AND purpose = 'reset_password'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (recent) {
    const waitMs = new Date(recent.resend_available_at).getTime() - Date.now();
    if (waitMs > 0) {
      const waitSec = Math.ceil(waitMs / 1000);
      return res.status(429).json({
        error: `Tunggu ${waitSec} detik sebelum meminta kode reset baru.`,
        retryAfterSec: waitSec,
      });
    }
  }

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const resendAt = new Date(Date.now() + 60 * 1000).toISOString();

  try {
    const mailResult = await sendOtpEmail({
      to: email,
      code,
      purpose: 'reset_password',
      name: userRow.name,
      expiresMinutes: 10,
    });

    await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'reset_password'", [email]);
    await dbRun(
      `INSERT INTO pending_verifications (id, email, purpose, name, password_hash, code_hash, attempts, expires_at, resend_available_at)
       VALUES (?, ?, 'reset_password', ?, '', ?, 0, ?, ?)`,
      [generateId('otp_'), email, userRow.name, hashPassword(code), expiresAt, resendAt]
    );

    res.json({
      ok: true,
      email,
      expiresInSec: 600,
      cooldownSec: 60,
      deliveryMode: mailResult.deliveryMode,
      previewUrl: mailResult.previewUrl,
    });
  } catch (err) {
    console.error('[CobaKlip Reset Mail Error]', err);
    res.status(502).json({ error: `Gagal mengirim kode reset: ${err.message}` });
  }
});

app.post('/api/auth/forgot-password/reset', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi.' });
  }
  if (newPassword.length < 8 || newPassword.length > 200) {
    return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
  }

  const pending = await dbGet(
    `SELECT * FROM pending_verifications
     WHERE email = ? AND purpose = 'reset_password'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (!pending) {
    return res.status(404).json({ error: 'Permintaan reset tidak ditemukan. Minta kode baru.' });
  }
  if (new Date(pending.expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: 'Kode reset sudah kedaluwarsa. Minta kode baru.' });
  }
  if (pending.attempts >= 5) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan salah. Minta kode reset baru.' });
  }
  if (!verifyPassword(code, pending.code_hash)) {
    await dbRun('UPDATE pending_verifications SET attempts = attempts + 1 WHERE id = ?', [pending.id]);
    return res.status(400).json({ error: 'Kode verifikasi salah.' });
  }

  const userRow = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
  if (!userRow) {
    return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  }

  await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(newPassword), userRow.id]);
  await dbRun('DELETE FROM sessions WHERE user_id = ?', [userRow.id]);
  await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'reset_password'", [email]);

  res.json({ ok: true, message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru.' });
});

app.post('/api/auth/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const row = await dbGet('SELECT * FROM users WHERE email = ?', [email]);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  }

  const { token } = await createSession(row.id);
  setSessionCookie(res, token);

  const user = await getUserBySessionToken(token);
  res.json({ user: await formatUserResponse(user) });
});

app.post('/api/auth/login/request-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
  }

  const userRow = await dbGet('SELECT id, name FROM users WHERE email = ?', [email]);
  if (!userRow) {
    return res.status(404).json({ error: 'Email tersebut belum terdaftar. Silakan buat akun terlebih dahulu.' });
  }

  const recent = await dbGet(
    `SELECT resend_available_at FROM pending_verifications
     WHERE email = ? AND purpose = 'login'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (recent) {
    const waitMs = new Date(recent.resend_available_at).getTime() - Date.now();
    if (waitMs > 0) {
      const waitSec = Math.ceil(waitMs / 1000);
      return res.status(429).json({
        error: `Tunggu ${waitSec} detik sebelum meminta kode masuk baru.`,
        retryAfterSec: waitSec,
      });
    }
  }

  const code = generateOtpCode();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const resendAt = new Date(Date.now() + 60 * 1000).toISOString();

  try {
    const mailResult = await sendOtpEmail({
      to: email,
      code,
      purpose: 'login',
      name: userRow.name,
      expiresMinutes: 10,
    });

    await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'login'", [email]);
    await dbRun(
      `INSERT INTO pending_verifications (id, email, purpose, name, password_hash, code_hash, attempts, expires_at, resend_available_at)
       VALUES (?, ?, 'login', ?, '', ?, 0, ?, ?)`,
      [generateId('otp_'), email, userRow.name, hashPassword(code), expiresAt, resendAt]
    );

    res.json({
      ok: true,
      email,
      expiresInSec: 600,
      cooldownSec: 60,
      deliveryMode: mailResult.deliveryMode,
      previewUrl: mailResult.previewUrl,
    });
  } catch (err) {
    console.error('[CobaKlip Login OTP Error]', err);
    res.status(502).json({ error: `Gagal mengirim kode masuk: ${err.message}` });
  }
});

app.post('/api/auth/login/verify-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '').trim();

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi.' });
  }

  const pending = await dbGet(
    `SELECT * FROM pending_verifications
     WHERE email = ? AND purpose = 'login'
     ORDER BY created_at DESC LIMIT 1`,
    [email]
  );

  if (!pending) {
    return res.status(404).json({ error: 'Kode masuk tidak ditemukan. Minta kode verifikasi baru.' });
  }
  if (new Date(pending.expires_at).getTime() < Date.now()) {
    return res.status(410).json({ error: 'Kode masuk sudah kedaluwarsa. Klik "Kirim ulang kode".' });
  }
  if (pending.attempts >= 5) {
    return res.status(429).json({ error: 'Terlalu banyak percobaan salah. Minta kode masuk baru.' });
  }
  if (!verifyPassword(code, pending.code_hash)) {
    const nextAttempts = pending.attempts + 1;
    await dbRun('UPDATE pending_verifications SET attempts = ? WHERE id = ?', [nextAttempts, pending.id]);
    const left = Math.max(0, 5 - nextAttempts);
    return res.status(400).json({
      error: left > 0 ? `Kode verifikasi salah. Sisa percobaan: ${left}.` : 'Kode salah 5 kali. Minta kode baru.',
    });
  }

  const row = await dbGet('SELECT * FROM users WHERE email = ?', [email]);
  if (!row) {
    return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  }

  await dbRun("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'login'", [email]);
  const { token } = await createSession(row.id);
  setSessionCookie(res, token);
  const user = await getUserBySessionToken(token);
  res.json({ user: await formatUserResponse(user) });
});

app.post('/api/auth/logout', async (req, res) => {
  const token = getSessionToken(req);
  if (token) {
    await dbRun('DELETE FROM sessions WHERE token = ?', [token]);
  }
  res.clearCookie('kk_session', { path: '/' });
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, async (req, res) => {
  await dbRun('DELETE FROM sessions WHERE user_id = ?', [req.user.id]);
  res.clearCookie('kk_session', { path: '/' });
  res.json({ ok: true, message: 'Semua sesi perangkat telah dikeluarkan.' });
});

app.get('/api/account/sessions', requireAuth, async (req, res) => {
  const count = Number((await dbGet('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?', [req.user.id]))?.cnt || 1);
  res.json({ activeSessions: count });
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({ user: await formatUserResponse(req.user) });
});

// ======================= ACCOUNT SETTINGS =======================

app.patch('/api/account/profile', requireAuth, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const rawColor = String(req.body?.avatar_color || req.user.avatar_color).trim();
  const avatarColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : req.user.avatar_color;

  if (name.length < 2 || name.length > 80) {
    return res.status(400).json({ error: 'Nama 2–80 karakter.' });
  }

  await dbRun('UPDATE users SET name = ?, avatar_color = ? WHERE id = ?', [name, avatarColor, req.user.id]);
  const updated = await getUserBySessionToken(req.sessionToken);
  res.json({ user: await formatUserResponse(updated) });
});

app.patch('/api/account/password', requireAuth, async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');

  if (newPassword.length < 8 || newPassword.length > 200) {
    return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
  }

  const row = await dbGet('SELECT password_hash FROM users WHERE id = ?', [req.user.id]);
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
  }

  await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(newPassword), req.user.id]);
  // Keluarkan sesi lain (perangkat lain) setelah ganti sandi
  await dbRun('DELETE FROM sessions WHERE user_id = ? AND token != ?', [req.user.id, req.sessionToken]);
  res.json({ ok: true, message: 'Kata sandi berhasil diperbarui. Sesi di perangkat lain telah dikeluarkan.' });
});

app.patch('/api/account/ai', requireAuth, async (req, res) => {
  const validProviders = ['gemini', 'openai', 'groq', 'openrouter'];
  const provider = validProviders.includes(req.body?.ai_provider) ? req.body.ai_provider : 'gemini';
  const apiKey = req.body?.ai_api_key !== undefined ? String(req.body.ai_api_key || '').trim() : req.user.ai_api_key || '';
  const groqKey =
    req.body?.groq_api_key !== undefined ? String(req.body.groq_api_key || '').trim() : req.user.groq_api_key || '';
  const ytCookies =
    req.body?.yt_cookies !== undefined ? String(req.body.yt_cookies || '').trim().slice(0, 200000) : req.user.yt_cookies || '';

  await dbRun(
    'UPDATE users SET ai_provider = ?, ai_api_key = ?, groq_api_key = ?, yt_cookies = ? WHERE id = ?',
    [provider, apiKey, groqKey, ytCookies, req.user.id]
  );
  setAiCookie(res, apiKey, provider);
  const updated = await getUserBySessionToken(req.sessionToken);
  if (updated) {
    updated.ai_api_key = apiKey;
    updated.ai_provider = provider;
    updated.groq_api_key = groqKey;
    updated.yt_cookies = ytCookies;
  }
  res.json({
    user: await formatUserResponse(updated),
    message: 'Pengaturan AI, Whisper, & YouTube Cookies berhasil disimpan.',
  });
});

app.put('/api/account/brand-kits', requireAuth, async (req, res) => {
  const kits = Array.isArray(req.body?.brand_kits) ? req.body.brand_kits.slice(0, 12) : [];
  await dbRun('UPDATE users SET brand_kits_json = ? WHERE id = ?', [JSON.stringify(kits), req.user.id]);
  const updated = await getUserBySessionToken(req.sessionToken);
  res.json({ user: await formatUserResponse(updated) });
});

app.post('/api/account/ai/test', requireAuth, async (req, res) => {
  const overrideKey = String(req.body?.ai_api_key || '').trim();
  const key = overrideKey || req.user.ai_api_key || process.env.GEMINI_API_KEY || '';
  const provider = req.body?.ai_provider || req.user.ai_provider || 'gemini';
  if (!key) {
    return res.status(400).json({ error: 'Belum ada API Key. Masukkan key terlebih dahulu.' });
  }
  try {
    const result = await callLLMJson({
      apiKey: key,
      provider,
      prompt: 'Balas JSON valid: {"ok": true, "msg": "siap"}',
      timeoutMs: 15000,
    });
    res.json({ ok: true, modelUsed: result.modelUsed, message: `Terhubung ke ${result.modelUsed}!` });
  } catch (err) {
    res.status(400).json({ error: `Koneksi AI gagal: ${err.message}` });
  }
});

// ======================= BILLING & CHECKOUT =======================

app.post('/api/billing/validate-promo', requireAuth, (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const promo = PROMO_CODES[code];
  if (!promo) {
    return res.status(404).json({ error: 'Kode promo tidak valid atau sudah kadaluarsa.' });
  }
  res.json({ promo });
});

function planPeriodEnd(cycle, from = new Date()) {
  const d = new Date(from);
  if (cycle === 'yearly') d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

async function activatePaidInvoice(invoice) {
  const plan = PLANS[invoice.plan_id];
  if (!plan) return;
  await dbRun(
    `UPDATE users
     SET plan = ?, billing_cycle = ?, credits_minutes = ?, credits_used = 0,
         plan_expires_at = ?, credits_reset_at = ?
     WHERE id = ?`,
    [
      plan.id,
      invoice.billing_cycle,
      plan.creditsMinutes,
      planPeriodEnd(invoice.billing_cycle),
      planPeriodEnd('monthly'),
      invoice.user_id,
    ]
  );
}

app.get('/api/billing/config', (_req, res) => {
  res.json({
    paymentsEnabled: midtransEnabled(),
    provider: midtransEnabled() ? 'midtrans' : null,
    sandbox: process.env.MIDTRANS_IS_PRODUCTION !== '1',
  });
});

app.post('/api/billing/checkout', requireAuth, async (req, res) => {
  const planId = String(req.body?.planId || '');
  const billingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const promoCodeInput = String(req.body?.promoCode || '').trim().toUpperCase();

  const plan = PLANS[planId];
  if (!plan) {
    return res.status(400).json({ error: 'Paket langganan tidak ditemukan.' });
  }

  // Turun ke paket gratis tidak butuh pembayaran
  if (plan.monthlyPrice === 0) {
    await dbRun(
      `UPDATE users SET plan = 'gratis', billing_cycle = 'monthly', credits_minutes = ?, plan_expires_at = NULL WHERE id = ?`,
      [plan.creditsMinutes, req.user.id]
    );
    const updatedUser = await getUserBySessionToken(req.sessionToken);
    return res.json({ invoice: null, user: await formatUserResponse(updatedUser) });
  }

  if (!midtransEnabled()) {
    return res.status(503).json({
      error: 'Pembayaran online belum dibuka. Paket berbayar akan tersedia segera. Sementara itu gunakan paket Gratis.',
    });
  }

  const baseMonthly = billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const subtotal = billingCycle === 'yearly' ? baseMonthly * 12 : baseMonthly;

  let discount = 0;
  let appliedPromo = null;
  if (promoCodeInput && PROMO_CODES[promoCodeInput] && subtotal > 0) {
    appliedPromo = PROMO_CODES[promoCodeInput].code;
    discount = Math.round((subtotal * PROMO_CODES[promoCodeInput].discountPercent) / 100);
  }
  const total = Math.max(1000, subtotal - discount);

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const invoiceNumber = `CK-${stamp}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const invoiceId = generateId('inv_');

  const appUrl = String(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  let snap;
  try {
    snap = await createSnapTransaction({
      orderId: invoiceNumber,
      grossAmount: total,
      itemName: `CobaKlip ${plan.name} (${billingCycle === 'yearly' ? '12 bulan' : '1 bulan'})`,
      customer: { name: req.user.name, email: req.user.email },
      finishUrl: `${appUrl}/billing?order=${invoiceNumber}`,
    });
  } catch (err) {
    return res.status(502).json({ error: err.message });
  }

  await dbRun(
    `INSERT INTO invoices (
      id, invoice_number, user_id, plan_id, plan_name, billing_cycle,
      subtotal_idr, discount_idr, promo_code, total_idr, payment_method, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Midtrans', 'pending')`,
    [invoiceId, invoiceNumber, req.user.id, plan.id, plan.name, billingCycle, subtotal, discount, appliedPromo, total]
  );

  const invoice = await dbGet('SELECT * FROM invoices WHERE id = ?', [invoiceId]);
  res.status(201).json({ invoice, redirect_url: snap.redirect_url, snap_token: snap.token });
});

// Webhook notifikasi Midtrans (set di Dashboard Midtrans → Settings → Payment → Notification URL)
app.post('/api/billing/midtrans/notify', async (req, res) => {
  const n = req.body || {};
  if (!verifyMidtransSignature(n)) {
    return res.status(403).json({ error: 'Signature tidak valid.' });
  }
  const invoice = await dbGet('SELECT * FROM invoices WHERE invoice_number = ?', [String(n.order_id)]);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });

  if (Math.round(Number(n.gross_amount)) !== Number(invoice.total_idr)) {
    console.error('[CobaKlip Billing] Nominal tidak cocok', n.order_id, n.gross_amount, invoice.total_idr);
    return res.status(400).json({ error: 'Nominal tidak cocok.' });
  }

  const nextStatus = mapMidtransStatus(n);
  const method = n.payment_type ? `Midtrans · ${String(n.payment_type).replace(/_/g, ' ')}` : invoice.payment_method;
  if (invoice.status !== 'paid') {
    await dbRun('UPDATE invoices SET status = ?, payment_method = ? WHERE id = ?', [nextStatus, method, invoice.id]);
    if (nextStatus === 'paid') await activatePaidInvoice(invoice);
  } else if (nextStatus === 'refunded') {
    await dbRun('UPDATE invoices SET status = ? WHERE id = ?', ['refunded', invoice.id]);
  }
  res.json({ ok: true });
});

app.get('/api/billing/invoices/:number', requireAuth, async (req, res) => {
  const invoice = await dbGet('SELECT * FROM invoices WHERE invoice_number = ? AND user_id = ?', [
    req.params.number,
    req.user.id,
  ]);
  if (!invoice) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
  res.json({ invoice, user: await formatUserResponse(req.user) });
});

app.get('/api/billing/invoices', requireAuth, async (req, res) => {
  const invoices = await dbAll('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC', [req.user.id]);
  res.json({ invoices });
});

// ======================= PROJECTS =======================

app.get('/api/projects', requireAuth, async (req, res) => {
  const rows = await dbAll(
    `SELECT p.*,
      (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
      (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'rendered') AS rendered_count
     FROM projects p
     WHERE p.user_id = ?
     ORDER BY p.created_at DESC`,
    [req.user.id]
  );

  res.json({ projects: rows.map((r) => formatProjectRow(r, false)) });
});

async function checkProjectLimit(user) {
  const plan = getPlan(user.plan);
  const count = Number((await dbGet('SELECT COUNT(*) AS cnt FROM projects WHERE user_id = ?', [user.id]))?.cnt || 0);
  if (count >= plan.maxProjects) {
    return `Batas proyek paket ${plan.name} (${plan.maxProjects} proyek) sudah tercapai. Hapus proyek lama atau upgrade paket.`;
  }
  return null;
}

/** Analisa video unggahan: metadata, thumbnail, transkrip (Groq/Gemini bila ada), lalu pilih momen. */
async function analyzeUploadedProject({ user, projectId, videoPath, title, clipLength, setStage }) {
  const thumbFilename = `${projectId}.jpg`;
  const thumbPath = path.join(THUMBS_DIR, thumbFilename);
  const meta = await probeVideo(videoPath);
  try {
    await generateThumbnail(videoPath, thumbPath, Math.min(2, meta.durationSec / 4));
  } catch {
    // lanjut tanpa thumbnail jika gagal
  }
  await dbRun(
    'UPDATE projects SET thumbnail_filename = ?, duration_sec = ?, width = ?, height = ?, file_size_bytes = ? WHERE id = ?',
    [fs.existsSync(thumbPath) ? thumbFilename : null, meta.durationSec, meta.width, meta.height, meta.fileSizeBytes, projectId]
  );

  const effectiveGroq =
    user.groq_api_key ||
    (String(user.ai_api_key || '').startsWith('gsk_') ? user.ai_api_key : '') ||
    process.env.GROQ_API_KEY ||
    '';
  const effectiveGemini =
    (user.ai_api_key && !String(user.ai_api_key).startsWith('gsk_') && !String(user.ai_api_key).startsWith('sk-')
      ? user.ai_api_key
      : '') ||
    process.env.GEMINI_API_KEY ||
    '';
  let drafts = [];
  let engine = 'Lokal';
  let aiError = null;

  if ((effectiveGroq && meta.durationSec <= 2100) || (effectiveGemini && meta.durationSec <= 900)) {
    try {
      setStage('transcribing');
      const sttRes = effectiveGroq
        ? await transcribeWithGroqWhisper({ inputPath: videoPath, groqApiKey: effectiveGroq, language: 'auto' })
        : await transcribeWithGeminiAudio({ inputPath: videoPath, apiKey: effectiveGemini, durationSec: meta.durationSec });
      if (sttRes.lines.length >= 2) {
        setStage('choosing');
        const planRes = await buildYoutubeClipsPlan({
          videoTitle: title,
          durationSec: meta.durationSec,
          transcript: sttRes.lines,
          clipFocus: 'auto',
          clipLength,
          aiApiKey: user.ai_api_key || effectiveGroq || process.env.GEMINI_API_KEY || '',
          aiProvider: user.ai_provider || 'gemini',
        });
        drafts = planRes.clips || [];
        engine = planRes.engine || engine;
        aiError = planRes.aiError || null;
        await dbRun('UPDATE projects SET transcript_json = ?, analysis_json = ? WHERE id = ?', [
          JSON.stringify(sttRes.lines.slice(0, 4000)),
          JSON.stringify(planRes.analysis || {}),
          projectId,
        ]);
      }
    } catch (whErr) {
      console.warn('[CobaKlip Upload STT skipped]:', whErr.message);
    }
  }

  if (drafts.length === 0) {
    setStage('choosing');
    drafts = await analyzeVideoForClips(videoPath, meta.durationSec, clipLength);
  }
  setStage('saving');
  await insertClipsForProject(projectId, user.id, drafts);
  return { engine, aiError };
}

/** Buat baris proyek unggahan (status 'processing') lalu jalankan analisa di latar belakang. */
async function startUploadProject({ user, videoFilename, title, clipLength }) {
  const projectId = generateId('prj_');
  const videoPath = path.join(UPLOADS_DIR, videoFilename);
  const size = fs.existsSync(videoPath) ? fs.statSync(videoPath).size : 0;
  await dbRun(
    `INSERT INTO projects (
      id, user_id, title, source_type, video_filename, thumbnail_filename,
      duration_sec, width, height, file_size_bytes, status
    ) VALUES (?, ?, ?, 'upload', ?, NULL, 0, 0, 0, ?, 'processing')`,
    [projectId, user.id, title, videoFilename, size]
  );
  runProjectJob(
    projectId,
    'upload',
    (setStage) => analyzeUploadedProject({ user, projectId, videoPath, title, clipLength, setStage }),
    {
      onFail: async () => {
        // File rusak/tidak terbaca tidak perlu disimpan
        try { if (fs.existsSync(videoPath)) fs.unlinkSync(videoPath); } catch { /* ignore */ }
      },
    }
  );
  return dbGet('SELECT * FROM projects WHERE id = ?', [projectId]);
}

const CLIP_LENGTHS = ['auto', 'short', 'medium', 'long', 'xl'];

app.post('/api/projects/upload', requireAuth, async (req, res) => {
  if (IS_VERCEL) {
    return res.status(400).json({
      error: 'Unggah langsung belum didukung di hosting ini. Gunakan unggah bertahap dari halaman Dashboard.',
    });
  }

  const limitErr = await checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });

  upload.single('video')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Gagal mengunggah video.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Pilih file video terlebih dahulu.' });
    }
    const title =
      String(req.body?.title || '').trim() ||
      path.basename(req.file.originalname, path.extname(req.file.originalname)) ||
      'Proyek Video Baru';
    const clipLength = CLIP_LENGTHS.includes(req.body?.clipLength) ? req.body.clipLength : 'auto';
    try {
      const project = await startUploadProject({ user: req.user, videoFilename: req.file.filename, title, clipLength });
      res.status(202).json({ project: formatProjectRow({ ...project, clip_count: 0, rendered_count: 0 }), job: projectJobFor(project.id) });
    } catch (procErr) {
      res.status(500).json({ error: `Gagal memproses video: ${procErr.message}` });
    }
  });
});

// ======================= UNGGAH BERTAHAP (lewat proxy Vercel, batas 4,5 MB per permintaan) =======================
const UPLOAD_CHUNK_BYTES = 3 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
/** uploadId -> { userId, tempPath, size, received, nextIndex, ext, title, clipLength, updatedAt } */
const chunkUploads = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, u] of chunkUploads) {
    if (now - u.updatedAt > 60 * 60 * 1000) {
      try { if (fs.existsSync(u.tempPath)) fs.unlinkSync(u.tempPath); } catch { /* ignore */ }
      chunkUploads.delete(id);
    }
  }
}, 10 * 60 * 1000).unref?.();

app.post('/api/uploads/start', requireAuth, async (req, res) => {
  if (IS_VERCEL) return res.status(501).json({ error: 'Unggah video butuh server dengan penyimpanan.' });
  const limitErr = await checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });
  const fileName = String(req.body?.fileName || '').slice(0, 200);
  const size = Math.floor(num(req.body?.size, 0));
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_VIDEO_EXT.includes(ext)) {
    return res.status(400).json({ error: `Format tidak didukung. Gunakan ${ALLOWED_VIDEO_EXT.join(', ')}.` });
  }
  if (size <= 0) return res.status(400).json({ error: 'File kosong.' });
  if (size > MAX_UPLOAD_BYTES) return res.status(400).json({ error: 'Ukuran file maksimal 500 MB.' });
  // Satu pengguna maksimal 2 unggahan bersamaan
  const mine = [...chunkUploads.values()].filter((u) => u.userId === req.user.id);
  if (mine.length >= 2) return res.status(429).json({ error: 'Selesaikan unggahan sebelumnya dulu.' });

  const uploadId = generateId('upl_');
  const tempPath = path.join(UPLOADS_DIR, `${uploadId}.part`);
  fs.writeFileSync(tempPath, Buffer.alloc(0));
  chunkUploads.set(uploadId, {
    userId: req.user.id,
    tempPath,
    size,
    received: 0,
    nextIndex: 0,
    ext,
    title: String(req.body?.title || '').trim().slice(0, 200) || path.basename(fileName, ext) || 'Proyek Video Baru',
    clipLength: CLIP_LENGTHS.includes(req.body?.clipLength) ? req.body.clipLength : 'auto',
    updatedAt: Date.now(),
  });
  res.json({ uploadId, chunkSize: UPLOAD_CHUNK_BYTES });
});

app.put(
  '/api/uploads/:uploadId/chunk',
  requireAuth,
  express.raw({ type: () => true, limit: UPLOAD_CHUNK_BYTES + 64 * 1024 }),
  async (req, res) => {
    const u = chunkUploads.get(req.params.uploadId);
    if (!u || u.userId !== req.user.id) return res.status(404).json({ error: 'Sesi unggah tidak ditemukan. Ulangi unggah.' });
    const index = Math.floor(num(req.query?.index, -1));
    const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    if (index === u.nextIndex - 1) {
      // Potongan yang sama dikirim ulang (mis. jaringan putus setelah server menerima): abaikan
      return res.json({ received: u.received });
    }
    if (index !== u.nextIndex) return res.status(409).json({ error: 'Urutan potongan tidak sesuai.', expected: u.nextIndex });
    if (buf.length === 0) return res.status(400).json({ error: 'Potongan kosong.' });
    if (u.received + buf.length > u.size) return res.status(400).json({ error: 'Ukuran file tidak sesuai.' });
    fs.appendFileSync(u.tempPath, buf);
    u.received += buf.length;
    u.nextIndex += 1;
    u.updatedAt = Date.now();
    res.json({ received: u.received });
  }
);

app.post('/api/uploads/:uploadId/finish', requireAuth, async (req, res) => {
  const u = chunkUploads.get(req.params.uploadId);
  if (!u || u.userId !== req.user.id) return res.status(404).json({ error: 'Sesi unggah tidak ditemukan. Ulangi unggah.' });
  if (u.received !== u.size) {
    return res.status(400).json({ error: `Unggahan belum lengkap (${u.received} dari ${u.size} byte).` });
  }
  chunkUploads.delete(req.params.uploadId);
  const videoFilename = `vid_${crypto.randomBytes(8).toString('hex')}${u.ext}`;
  fs.renameSync(u.tempPath, path.join(UPLOADS_DIR, videoFilename));
  try {
    const project = await startUploadProject({ user: req.user, videoFilename, title: u.title, clipLength: u.clipLength });
    res.status(202).json({ project: formatProjectRow({ ...project, clip_count: 0, rendered_count: 0 }), job: projectJobFor(project.id) });
  } catch (err) {
    res.status(500).json({ error: `Gagal memproses video: ${err.message}` });
  }
});

app.delete('/api/uploads/:uploadId', requireAuth, (req, res) => {
  const u = chunkUploads.get(req.params.uploadId);
  if (u && u.userId === req.user.id) {
    try { if (fs.existsSync(u.tempPath)) fs.unlinkSync(u.tempPath); } catch { /* ignore */ }
    chunkUploads.delete(req.params.uploadId);
  }
  res.json({ ok: true });
});

app.post('/api/projects/youtube', requireAuth, async (req, res) => {
  const limitErr = await checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });

  const url = String(req.body?.url || '').trim();
  const customTitle = String(req.body?.title || '').trim().slice(0, 200);
  const clipFocus = ['auto', 'funny', 'informative', 'debate'].includes(req.body?.clipFocus)
    ? req.body.clipFocus
    : 'auto';
  const clipLength = CLIP_LENGTHS.includes(req.body?.clipLength) ? req.body.clipLength : 'auto';
  const customPrompt = String(req.body?.customPrompt || '').trim();
  const scanStartSec = Math.max(0, Number(req.body?.scanStartSec) || 0);
  const scanEndSec = Math.max(0, Number(req.body?.scanEndSec) || 0);

  if (!url) {
    return res.status(400).json({ error: 'Tempel link YouTube terlebih dahulu.' });
  }
  const videoId = extractYoutubeId(url);
  if (!videoId) {
    return res.status(400).json({ error: 'Link YouTube tidak dikenali. Contoh: https://youtu.be/xxxxxxxxxxx' });
  }

  // Buat proyek segera, analisa berjalan di latar belakang (hindari batas waktu proxy 60 dtk)
  const projectId = generateId('prj_');
  const canonical = `https://www.youtube.com/watch?v=${videoId}`;
  await dbRun(
    `INSERT INTO projects (
      id, user_id, title, source_type, source_url, video_filename, thumbnail_filename,
      duration_sec, width, height, file_size_bytes, channel_name, status
    ) VALUES (?, ?, ?, 'youtube', ?, '', ?, 0, 1280, 720, 0, '', 'processing')`,
    [projectId, req.user.id, customTitle || 'Video YouTube', canonical, `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`]
  );
  const user = req.user;

  runProjectJob(projectId, 'youtube', async (setStage) => {
    setStage('reading');
    const info = await inspectYoutubeInstant(url);
    const title = customTitle || info.title || 'Import YouTube';
    await dbRun('UPDATE projects SET title = ?, duration_sec = ?, channel_name = ?, thumbnail_filename = ? WHERE id = ?', [
      title,
      info.durationSec || 0,
      info.channelName || '',
      info.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      projectId,
    ]);

    setStage('choosing');
    const planResult = await buildYoutubeClipsPlan({
      videoUrl: info.canonicalUrl,
      videoTitle: title,
      channelName: info.channelName || '',
      description: info.description || '',
      tags: info.tags || [],
      ytCategory: info.ytCategory || '',
      durationSec: info.durationSec,
      chapters: info.chapters,
      heatmap: info.heatmap,
      transcript: info.transcript,
      clipFocus,
      clipLength,
      customPrompt,
      scanStartSec,
      scanEndSec,
      aiApiKey: user.ai_api_key || process.env.GEMINI_API_KEY || '',
      aiProvider: user.ai_provider || 'gemini',
    });

    setStage('saving');
    const finalDuration = Math.max(info.durationSec, planResult.detectedDurationSec || 0);
    await dbRun(
      `UPDATE projects SET source_url = ?, duration_sec = ?, width = ?, height = ?, channel_name = ?,
         analysis_json = ?, transcript_json = ? WHERE id = ?`,
      [
        info.canonicalUrl,
        finalDuration,
        info.width,
        info.height,
        info.channelName || planResult.analysis?.creator_name || '',
        JSON.stringify(planResult.analysis || {}),
        JSON.stringify((info.transcript || []).slice(0, 4000)),
        projectId,
      ]
    );
    await insertClipsForProject(projectId, user.id, planResult.clips);
    return { engine: planResult.engine, aiError: planResult.aiError || null };
  });

  const project = await dbGet('SELECT * FROM projects WHERE id = ?', [projectId]);
  res.status(202).json({
    project: formatProjectRow({ ...project, clip_count: 0, rendered_count: 0 }),
    job: projectJobFor(projectId),
  });
});

app.get('/api/rendered-videos', requireAuth, async (req, res) => {
  const clipRows = await dbAll(
    `SELECT c.id, c.project_id, c.title, c.aspect_ratio, c.crop_mode, c.start_sec, c.end_sec,
            c.output_filename, c.created_at, p.title AS project_title, p.thumbnail_filename
     FROM clips c
     JOIN projects p ON p.id = c.project_id
     WHERE c.user_id = ? AND c.status = 'rendered' AND c.output_filename IS NOT NULL AND c.output_filename != ''
     ORDER BY c.created_at DESC`,
    [req.user.id]
  );

  const videos = [];
  for (const r of clipRows) {
    const fp = path.join(RENDERS_DIR, r.output_filename);
    let fileSize = 0;
    let existsOnDisk = false;
    try {
      const st = fs.statSync(fp);
      fileSize = st.size;
      existsOnDisk = st.size > 0;
    } catch {
      existsOnDisk = false;
    }
    if (!existsOnDisk) continue;
    videos.push({
      id: r.id,
      kind: 'clip',
      project_id: r.project_id,
      project_title: r.project_title,
      title: r.title,
      aspect_ratio: r.aspect_ratio,
      duration_sec: Math.max(1, Math.round((Number(r.end_sec) - Number(r.start_sec)) * 10) / 10),
      file_size_bytes: fileSize,
      output_url: `/media/renders/${r.output_filename}`,
      download_url: `/api/clips/${r.id}/download`,
      thumbnail_url: r.thumbnail_filename
        ? r.thumbnail_filename.startsWith('http')
          ? r.thumbnail_filename
          : `/media/thumbnails/${r.thumbnail_filename}`
        : null,
      created_at: r.created_at,
    });
  }

  const compRows = await dbAll(
    `SELECT cv.id, cv.project_id, cv.title, cv.filename, cv.clip_count, cv.created_at,
            p.title AS project_title, p.thumbnail_filename
     FROM compiled_videos cv
     JOIN projects p ON p.id = cv.project_id
     WHERE cv.user_id = ?
     ORDER BY cv.created_at DESC`,
    [req.user.id]
  );

  for (const cv of compRows) {
    const fp = path.join(RENDERS_DIR, cv.filename);
    let fileSize = 0;
    try {
      const st = fs.statSync(fp);
      fileSize = st.size;
    } catch {
      continue;
    }
    if (!fileSize) continue;
    videos.push({
      id: cv.id,
      kind: 'compilation',
      project_id: cv.project_id,
      project_title: cv.project_title,
      title: cv.title,
      aspect_ratio: '9:16',
      clip_count: cv.clip_count,
      duration_sec: 0,
      file_size_bytes: fileSize,
      output_url: `/media/renders/${cv.filename}`,
      download_url: `/media/renders/${cv.filename}?download=${encodeURIComponent(`cobaklip-kompilasi-${cv.id}.mp4`)}`,
      thumbnail_url: cv.thumbnail_filename
        ? cv.thumbnail_filename.startsWith('http')
          ? cv.thumbnail_filename
          : `/media/thumbnails/${cv.thumbnail_filename}`
        : null,
      created_at: cv.created_at,
    });
  }

  videos.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  res.json({ videos });
});

app.delete('/api/compiled-videos/:id', requireAuth, async (req, res) => {
  const row = await dbGet('SELECT * FROM compiled_videos WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!row) return res.status(404).json({ error: 'Video kompilasi tidak ditemukan.' });
  const fp = path.join(RENDERS_DIR, row.filename);
  if (fs.existsSync(fp)) {
    try {
      fs.unlinkSync(fp);
    } catch {
      // ignore
    }
  }
  await dbRun('DELETE FROM compiled_videos WHERE id = ?', [row.id]);
  res.json({ ok: true });
});

app.get('/api/projects/:id', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const rows = await dbAll('SELECT * FROM clips WHERE project_id = ? ORDER BY start_sec ASC, created_at ASC', [
    project.id,
  ]);
  const clips = rows.map(parseClipRow);

  res.json({ project: formatProjectRow(project, true), clips, job: projectJobFor(project.id) });
});

app.patch('/api/projects/:id', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });

  const dur = Number(req.body?.duration_sec);
  if (Number.isFinite(dur) && dur >= 10 && dur <= 43200) {
    await dbRun('UPDATE projects SET duration_sec = ? WHERE id = ?', [Math.round(dur * 10) / 10, project.id]);
  }
  const updated = await dbGet('SELECT * FROM projects WHERE id = ?', [project.id]);
  res.json({ project: formatProjectRow(updated, true) });
});

app.post('/api/projects/:id/fetch-transcript', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project || project.source_type !== 'youtube' || !project.source_url) {
    return res.status(400).json({ error: 'Transkrip otomatis hanya tersedia untuk proyek YouTube.' });
  }
  try {
    const info = await inspectYoutubeInstant(project.source_url);
    const trimmed = (info.transcript || []).slice(0, 4000);
    await dbRun('UPDATE projects SET transcript_json = ? WHERE id = ?', [JSON.stringify(trimmed), project.id]);
    res.json({ transcript: trimmed });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Gagal mengambil transkrip.' });
  }
});

app.delete('/api/projects/:id', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const clips = await dbAll('SELECT id, output_filename FROM clips WHERE project_id = ?', [project.id]);
  for (const c of clips) {
    if (c.output_filename) {
      const rp = path.join(RENDERS_DIR, c.output_filename);
      if (fs.existsSync(rp)) fs.unlinkSync(rp);
    }
    const sp = path.join(SUBS_DIR, `${c.id}.ass`);
    if (fs.existsSync(sp)) fs.unlinkSync(sp);
  }

  const compiled = await dbAll('SELECT filename FROM compiled_videos WHERE project_id = ?', [project.id]);
  for (const cv of compiled) {
    const cp = path.join(RENDERS_DIR, cv.filename);
    if (fs.existsSync(cp)) fs.unlinkSync(cp);
  }

  if (project.video_filename) {
    const vp = path.join(UPLOADS_DIR, project.video_filename);
    if (fs.existsSync(vp)) fs.unlinkSync(vp);
  }
  if (project.thumbnail_filename && !project.thumbnail_filename.startsWith('http')) {
    const tp = path.join(THUMBS_DIR, project.thumbnail_filename);
    if (fs.existsSync(tp)) fs.unlinkSync(tp);
  }

  await dbRun('DELETE FROM projects WHERE id = ?', [project.id]);
  res.json({ ok: true });
});

// ======================= CLIPS & RENDERING =======================

app.post('/api/projects/:id/clips', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const startSec = Math.max(0, Math.min(Math.max(0, project.duration_sec - 2), num(req.body?.start_sec, 0)));
  const defaultEnd = Math.min(project.duration_sec, startSec + 30);
  const endSec = Math.min(project.duration_sec, Math.max(startSec + 2, num(req.body?.end_sec, defaultEnd)));

  let autoSubs = [];
  try {
    const fullTranscript = JSON.parse(project.transcript_json || '[]');
    if (fullTranscript.length > 0) {
      autoSubs = sliceTranscriptForClip(fullTranscript, startSec, endSec);
    }
  } catch {
    autoSubs = [];
  }

  const created = await insertClipsForProject(project.id, req.user.id, [
    {
      title: String(req.body?.title || 'Klip Manual Baru').trim(),
      hook_text: String(req.body?.hook_text || '').trim(),
      category: String(req.body?.category || 'Manual'),
      start_sec: Math.round(startSec * 10) / 10,
      end_sec: Math.round(endSec * 10) / 10,
      aspect_ratio: req.body?.aspect_ratio || '9:16',
      crop_mode: req.body?.crop_mode || 'fit',
      subtitle_style: req.body?.subtitle_style || 'pov',
      enable_zoom: 0,
      subtitles: autoSubs,
      viral_score: 86,
      viral_reason: autoSubs.length > 0 ? 'Dibuat dari transkrip, subtitle otomatis terisi.' : 'Klip kustom siap diatur.',
    },
  ]);

  res.status(201).json({ clip: created[0] });
});

app.post('/api/projects/:id/reanalyze', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }
  const clipFocus = ['auto', 'funny', 'informative', 'debate'].includes(req.body?.clipFocus)
    ? req.body.clipFocus
    : 'auto';
  const clipLength = ['auto', 'short', 'medium', 'long', 'xl'].includes(req.body?.clipLength)
    ? req.body.clipLength
    : 'auto';
  const customPrompt = String(req.body?.customPrompt || '').trim();
  const scanStartSec = Math.max(0, Number(req.body?.scanStartSec) || 0);
  const scanEndSec = Math.max(0, Number(req.body?.scanEndSec) || 0);
  const replaceExisting = Boolean(req.body?.replaceExisting);
  if (project.status === 'processing' || projectJobs.get(project.id)?.stage && !['done', 'failed'].includes(projectJobs.get(project.id).stage)) {
    return res.status(409).json({ error: 'Analisa sebelumnya masih berjalan. Tunggu sebentar.' });
  }
  const reqUser = req.user;
  await dbRun("UPDATE projects SET status = 'processing', error_message = NULL WHERE id = ?", [project.id]);

  runProjectJob(project.id, 'reanalyze', async (setStage) => {
  let drafts = [];
  let engine = 'Lokal';
  let aiError = null;
  let analysis = null;
  if (project.video_filename && !IS_VERCEL) {
    const videoPath = path.join(UPLOADS_DIR, project.video_filename);
    let existingTranscript = [];
    try {
      existingTranscript = JSON.parse(project.transcript_json || '[]');
    } catch {
      existingTranscript = [];
    }
    if (existingTranscript.length >= 3) {
      const planResult = await buildYoutubeClipsPlan({
        videoTitle: project.title,
        durationSec: project.duration_sec,
        transcript: existingTranscript,
        clipFocus,
        clipLength,
        customPrompt,
        scanStartSec,
        scanEndSec,
        aiApiKey: reqUser.ai_api_key || process.env.GEMINI_API_KEY || '',
        aiProvider: reqUser.ai_provider || 'gemini',
      });
      drafts = planResult.clips;
      engine = planResult.engine;
      aiError = planResult.aiError || null;
      analysis = planResult.analysis || null;
    } else {
      drafts = await analyzeVideoForClips(videoPath, project.duration_sec, clipLength);
    }
  } else if (project.source_type === 'youtube' && project.source_url) {
    const info = await inspectYoutubeInstant(project.source_url);
    const planResult = await buildYoutubeClipsPlan({
      videoUrl: project.source_url,
      videoTitle: project.title,
      channelName: info.channelName || project.channel_name || '',
      description: info.description || '',
      tags: info.tags || [],
      ytCategory: info.ytCategory || '',
      durationSec: info.durationSec,
      chapters: info.chapters,
      heatmap: info.heatmap,
      transcript: info.transcript,
      clipFocus,
      clipLength,
      customPrompt,
      scanStartSec,
      scanEndSec,
      aiApiKey: reqUser.ai_api_key || process.env.GEMINI_API_KEY || '',
      aiProvider: reqUser.ai_provider || 'gemini',
    });
    drafts = planResult.clips;
    engine = planResult.engine;
    aiError = planResult.aiError || null;
    analysis = planResult.analysis || null;

    const finalDuration = Math.max(info.durationSec || 0, planResult.detectedDurationSec || 0, project.duration_sec || 60);

    await dbRun(
      'UPDATE projects SET duration_sec = ?, channel_name = ?, analysis_json = ?, transcript_json = ? WHERE id = ?',
      [
        finalDuration,
        info.channelName || analysis?.creator_name || project.channel_name || '',
        JSON.stringify(analysis || {}),
        info.transcript?.length ? JSON.stringify(info.transcript.slice(0, 4000)) : project.transcript_json || '[]',
        project.id,
      ]
    );
  } else {
    const planResult = await buildYoutubeClipsPlan({
      videoTitle: project.title,
      durationSec: project.duration_sec,
      clipFocus,
      clipLength,
      customPrompt,
    });
    drafts = planResult.clips;
    analysis = planResult.analysis || null;
  }

  if (drafts.length === 0) throw new Error('Tidak ada momen yang ditemukan. Coba ubah fokus atau rentang menit.');
  if (replaceExisting) {
    await dbRun("DELETE FROM clips WHERE project_id = ? AND status NOT IN ('rendered', 'rendering')", [project.id]);
  }

  setStage('saving');
  await insertClipsForProject(project.id, reqUser.id, drafts);
  return { engine, aiError };
  }, { keepReadyOnFail: true });

  res.status(202).json({ queued: true, job: projectJobFor(project.id) });
});

app.patch('/api/clips/:clipId', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }

  const project = await dbGet('SELECT duration_sec FROM projects WHERE id = ?', [clip.project_id]);
  const maxDur = project?.duration_sec || 3600;

  const title = req.body?.title !== undefined ? String(req.body.title).trim().slice(0, 200) : clip.title;
  const hookText = req.body?.hook_text !== undefined ? String(req.body.hook_text) : clip.hook_text;
  const category = req.body?.category !== undefined ? String(req.body.category).trim() : clip.category || 'Sorotan';
  const enableZoom = req.body?.enable_zoom !== undefined ? (req.body.enable_zoom ? 1 : 0) : clip.enable_zoom ?? 0;
  const socialCaption =
    req.body?.social_caption !== undefined ? String(req.body.social_caption) : clip.social_caption || '';
  const editConfigJson =
    req.body?.edit_config && typeof req.body.edit_config === 'object'
      ? JSON.stringify(req.body.edit_config)
      : clip.edit_config_json || '{}';
  const startSec =
    req.body?.start_sec !== undefined
      ? Math.max(0, Math.min(maxDur - 1, num(req.body.start_sec, clip.start_sec)))
      : clip.start_sec;
  const endSec =
    req.body?.end_sec !== undefined
      ? Math.max(startSec + 1, Math.min(maxDur, num(req.body.end_sec, clip.end_sec)))
      : Math.max(startSec + 1, clip.end_sec);
  const aspectRatio = ['9:16', '1:1', '4:5', '4:3', '16:9'].includes(req.body?.aspect_ratio)
    ? req.body.aspect_ratio
    : clip.aspect_ratio;
  const cropMode = ['center', 'left', 'right', 'fit', 'split', 'gaming_split'].includes(req.body?.crop_mode)
    ? req.body.crop_mode
    : clip.crop_mode;
  const subtitleStyle = ['podcast', 'podcast_clean', 'pov', 'hormozi', 'neon', 'minimal', 'none'].includes(
    req.body?.subtitle_style
  )
    ? req.body.subtitle_style
    : clip.subtitle_style;
  const subtitlesJson = Array.isArray(req.body?.subtitles)
    ? JSON.stringify(req.body.subtitles)
    : clip.subtitles_json;

  await dbRun(
    `UPDATE clips
     SET title = ?, hook_text = ?, category = ?, enable_zoom = ?, edit_config_json = ?,
         social_caption = ?, start_sec = ?, end_sec = ?, aspect_ratio = ?, crop_mode = ?,
         subtitle_style = ?, subtitles_json = ?
     WHERE id = ?`,
    [
      title || clip.title,
      hookText,
      category || 'Sorotan',
      enableZoom,
      editConfigJson,
      socialCaption,
      Math.round(startSec * 10) / 10,
      Math.round(endSec * 10) / 10,
      aspectRatio,
      cropMode,
      subtitleStyle,
      subtitlesJson,
      clip.id,
    ]
  );

  const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
  res.json({ clip: parseClipRow(updated) });
});

app.post('/api/clips/:clipId/duplicate', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const parsed = parseClipRow(clip);
  const created = await insertClipsForProject(clip.project_id, req.user.id, [
    {
      ...parsed,
      title: `${parsed.title} (Salinan)`,
    },
  ]);
  res.status(201).json({ clip: created[0] });
});

app.post('/api/clips/:clipId/generate-caption', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const project = await dbGet('SELECT title FROM projects WHERE id = ?', [clip.project_id]);
  const parsed = parseClipRow(clip);
  const caption = await generateSocialCaptionWithAI({
    videoTitle: project?.title || '',
    clipTitle: parsed.title,
    subtitles: parsed.subtitles,
    apiKey: req.user.ai_api_key || process.env.GEMINI_API_KEY || '',
    provider: req.user.ai_provider || 'gemini',
  });
  await dbRun('UPDATE clips SET social_caption = ? WHERE id = ?', [caption, clip.id]);
  const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
  res.json({ clip: parseClipRow(updated) });
});

/** Geser waktu subtitle mengikuti bagian yang dibuang pengguna, supaya .SRT cocok dengan MP4 hasil render. */
function subtitlesAfterCuts(subtitles, cutRanges) {
  const cuts = (Array.isArray(cutRanges) ? cutRanges : []).slice().sort((a, b) => a.start - b.start);
  if (cuts.length === 0) return subtitles;
  const map = (t) => {
    let removed = 0;
    for (const r of cuts) {
      if (t <= r.start) break;
      if (t < r.end) return r.start - removed;
      removed += r.end - r.start;
    }
    return t - removed;
  };
  return subtitles
    .map((sl) => ({ ...sl, start: map(Number(sl.start) || 0), end: map(Number(sl.end) || 0) }))
    .filter((sl) => sl.end > sl.start + 0.08);
}

/** Isi .SRT sesuai MP4: null bila klip memakai fitur yang waktunya hanya diketahui saat render (hapus jeda / cuplikan). */
function srtForClip(parsed) {
  const cfg = parsed.edit_config || {};
  if (cfg.removeSilence || cfg.hookTeaser?.enabled) return null;
  const subs = subtitlesAfterCuts(parsed.subtitles || [], cfg.cutRanges);
  if (subs.length === 0) return null;
  return buildSrtContent(subs, cfg.speed || 1, cfg.subOffsetSec || 0);
}

app.get('/api/clips/:clipId/srt', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const parsed = parseClipRow(clip);
  const cfgS = parsed.edit_config || {};
  const srt =
    srtForClip(parsed) ??
    buildSrtContent(subtitlesAfterCuts(parsed.subtitles, cfgS.cutRanges), cfgS.speed || 1, cfgS.subOffsetSec || 0);
  const safeName = parsed.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'klip';
  res.setHeader('Content-Disposition', `attachment; filename="cobaklip-${safeName}.srt"`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(srt);
});

app.delete('/api/clips/:clipId', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }
  if (clip.output_filename) {
    const rp = path.join(RENDERS_DIR, clip.output_filename);
    if (fs.existsSync(rp)) fs.unlinkSync(rp);
  }
  const sp = path.join(SUBS_DIR, `${clip.id}.ass`);
  if (fs.existsSync(sp)) fs.unlinkSync(sp);

  await dbRun('DELETE FROM clips WHERE id = ?', [clip.id]);
  res.json({ ok: true });
});

app.post('/api/projects/:id/apply-style', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT id FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });

  const aspectRatio = ['9:16', '1:1', '4:5', '4:3', '16:9'].includes(req.body?.aspect_ratio) ? req.body.aspect_ratio : '9:16';
  const cropMode = ['center', 'left', 'right', 'fit', 'split', 'gaming_split'].includes(req.body?.crop_mode)
    ? req.body.crop_mode
    : 'fit';
  const subtitleStyle = ['podcast', 'podcast_clean', 'pov', 'hormozi', 'neon', 'minimal', 'none'].includes(
    req.body?.subtitle_style
  )
    ? req.body.subtitle_style
    : 'pov';
  const editConfigJson =
    req.body?.edit_config && typeof req.body.edit_config === 'object' ? JSON.stringify(req.body.edit_config) : '{}';

  await dbRun(
    `UPDATE clips SET aspect_ratio = ?, crop_mode = ?, subtitle_style = ?, edit_config_json = ? WHERE project_id = ? AND user_id = ?`,
    [aspectRatio, cropMode, subtitleStyle, editConfigJson, project.id, req.user.id]
  );

  const rows = await dbAll('SELECT * FROM clips WHERE project_id = ? ORDER BY start_sec ASC, created_at ASC', [project.id]);
  res.json({ clips: rows.map(parseClipRow) });
});

app.post('/api/projects/:id/compile', requireAuth, async (req, res) => {
  if (IS_VERCEL) {
    return res.status(501).json({
      error: 'Gabung kompilasi MP4 butuh FFmpeg server (jalankan lokal npm start atau deploy Docker).',
    });
  }
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });

  const clipIds = Array.isArray(req.body?.clipIds) ? req.body.clipIds.slice(0, 10) : [];
  if (clipIds.length < 2) {
    return res.status(400).json({ error: 'Pilih minimal 2 klip yang sudah dirender untuk digabungkan.' });
  }

  const allClips = await dbAll('SELECT * FROM clips WHERE project_id = ? AND user_id = ?', [project.id, req.user.id]);
  const clipMap = new Map(allClips.map((c) => [c.id, c]));
  const orderedFiles = [];
  for (const cid of clipIds) {
    const c = clipMap.get(cid);
    if (c?.output_filename) {
      const fp = path.join(RENDERS_DIR, c.output_filename);
      if (fs.existsSync(fp)) orderedFiles.push(fp);
    }
  }
  if (orderedFiles.length < 2) {
    return res.status(400).json({ error: 'Pastikan minimal 2 klip terpilih sudah dirender menjadi MP4 terlebih dahulu.' });
  }

  const outFile = `compile_${project.id}_${crypto.randomBytes(6).toString('hex')}.mp4`;
  const outPath = path.join(RENDERS_DIR, outFile);
  try {
    await renderQueue.run(() => compileClipsVideo({
      inputPaths: orderedFiles,
      outputPath: outPath,
      metaAuthor: String(req.body?.metaAuthor || req.user.name || 'CobaKlip').trim(),
      metaCopyright: String(req.body?.metaCopyright || '').trim(),
    }));
    const compId = generateId('cmp_');
    await dbRun(
      `INSERT INTO compiled_videos (id, project_id, user_id, title, filename, clip_count)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [compId, project.id, req.user.id, `Kompilasi (${orderedFiles.length} klip): ${project.title}`, outFile, orderedFiles.length]
    );
    res.json({
      ok: true,
      id: compId,
      filename: outFile,
      url: `/media/renders/${outFile}`,
      clipCount: orderedFiles.length,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal menggabungkan kompilasi: ${err.message}` });
  }
});

app.post('/api/clips/:clipId/whisper', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });

  const groqKey =
    req.user.groq_api_key ||
    (String(req.user.ai_api_key || '').startsWith('gsk_') ? req.user.ai_api_key : '') ||
    process.env.GROQ_API_KEY ||
    '';
  const geminiKey =
    (req.user.ai_api_key && !String(req.user.ai_api_key).startsWith('gsk_') && !String(req.user.ai_api_key).startsWith('sk-')
      ? req.user.ai_api_key
      : '') ||
    process.env.GEMINI_API_KEY ||
    '';

  const project = await dbGet('SELECT * FROM projects WHERE id = ?', [clip.project_id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });

  // Mode Cloud / Vercel (TANPA FFmpeg!): Transkrip langsung segmen YouTube via Gemini Direct STT (~4-7 detik)!
  if (IS_VERCEL) {
    if (project.source_type === 'youtube' && project.source_url) {
      if (!geminiKey) {
        return res.status(400).json({
          error: 'Transkrip Audio AI di server cloud (Vercel) menggunakan Gemini Direct STT. Masukkan API Key Google Gemini di Pengaturan.',
        });
      }
      try {
        const sttRes = await transcribeYoutubeClipWithGemini({
          videoUrl: project.source_url,
          apiKey: geminiKey,
          startSec: clip.start_sec,
          endSec: clip.end_sec,
          language: req.body?.language || 'auto',
        });
        let currentEditCfg = {};
        try {
          currentEditCfg = JSON.parse(clip.edit_config_json || '{}');
        } catch {
          currentEditCfg = {};
        }
        const nextEditCfg = { ...currentEditCfg, subOffsetSec: 0, subsEdited: false, subsStale: false };
        await dbRun('UPDATE clips SET subtitles_json = ?, edit_config_json = ? WHERE id = ?', [
          JSON.stringify(sttRes.lines),
          JSON.stringify(nextEditCfg),
          clip.id,
        ]);
        const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
        return res.json({ clip: parseClipRow(updated), modelUsed: sttRes.modelUsed, wordCount: sttRes.lines.length });
      } catch (err) {
        return res.status(400).json({ error: err.message || 'Gagal mentranskrip klip YouTube lewat Gemini.' });
      }
    }
    return res.status(501).json({
      error: 'Transkrip video unggahan lokal butuh FFmpeg (jalankan lokal npm start atau deploy Docker). Untuk link YouTube sudah berjalan otomatis dengan API Key Gemini!',
    });
  }

  if (!groqKey && !geminiKey) {
    return res.status(400).json({
      error: 'Masukkan API Key Gemini atau Groq di menu Pengaturan untuk transkripsi audio AI.',
    });
  }

  let tempSlicePath = null;
  try {
    let inputPath = project.video_filename ? path.join(UPLOADS_DIR, project.video_filename) : null;
    let alreadySliced = false;
    let sttRes = null;

    if (!inputPath && project.source_type === 'youtube' && project.source_url) {
      try {
        // Unduh AUDIO SAJA (~1MB dalam 3d, 5x lebih cepat daripada unduh video 1080p!)
        tempSlicePath = path.join(UPLOADS_DIR, `wh_aud_${clip.id}_${Date.now()}.m4a`);
        const dlAud = await downloadYoutubeAudioSlice(
          project.source_url,
          tempSlicePath,
          clip.start_sec,
          clip.end_sec,
          req.user.yt_cookies || ''
        );
        if (dlAud && fs.existsSync(dlAud)) {
          inputPath = dlAud;
          alreadySliced = true;
        } else {
          // Fallback ke video slice jika audio-only gagal
          tempSlicePath = path.join(UPLOADS_DIR, `wh_slice_${clip.id}_${Date.now()}.mp4`);
          const sliced = await downloadYoutubeSlice(
            project.source_url,
            tempSlicePath,
            clip.start_sec,
            clip.end_sec,
            req.user.yt_cookies || ''
          );
          inputPath = sliced.outPath;
          alreadySliced = sliced.alreadySliced;
        }
      } catch (dlErr) {
        // Jika yt-dlp dibatasi YouTube di lokal namun Gemini key tersedia, langsung pakai Gemini Direct YouTube STT!
        if (geminiKey) {
          sttRes = await transcribeYoutubeClipWithGemini({
            videoUrl: project.source_url,
            apiKey: geminiKey,
            startSec: clip.start_sec,
            endSec: clip.end_sec,
            language: req.body?.language || 'auto',
          });
        } else {
          throw dlErr;
        }
      }
    }

    if (!sttRes) {
      if (!inputPath || !fs.existsSync(inputPath)) {
        throw new Error('Video sumber tidak tersedia untuk diekstrak audionya.');
      }

      sttRes = groqKey
        ? await transcribeWithGroqWhisper({
            inputPath,
            groqApiKey: groqKey,
            startSec: alreadySliced ? 0 : clip.start_sec,
            durationSec: Math.max(2, clip.end_sec - clip.start_sec),
            language: req.body?.language || 'auto',
          })
        : await transcribeWithGeminiAudio({
            inputPath,
            apiKey: geminiKey,
            startSec: alreadySliced ? 0 : clip.start_sec,
            durationSec: Math.max(2, clip.end_sec - clip.start_sec),
          });
    }

    if (sttRes.lines.length === 0) {
      throw new Error('Tidak ada ucapan yang terdeteksi pada rentang detik klip ini.');
    }

    let currentEditCfg = {};
    try {
      currentEditCfg = JSON.parse(clip.edit_config_json || '{}');
    } catch {
      currentEditCfg = {};
    }
    const nextEditCfg = { ...currentEditCfg, subOffsetSec: 0, subsEdited: false, subsStale: false, karaokeMode: Boolean(groqKey || currentEditCfg.karaokeMode) };
    await dbRun('UPDATE clips SET subtitles_json = ?, edit_config_json = ? WHERE id = ?', [
      JSON.stringify(sttRes.lines),
      JSON.stringify(nextEditCfg),
      clip.id,
    ]);
    const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
    res.json({ clip: parseClipRow(updated), modelUsed: sttRes.modelUsed, wordCount: sttRes.lines.length });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Transkrip audio AI gagal.' });
  } finally {
    if (tempSlicePath && fs.existsSync(tempSlicePath)) {
      try {
        fs.unlinkSync(tempSlicePath);
      } catch {
        // ignore
      }
    }
  }
});

/** Tandai apakah subtitle klip sudah diubah pengguna (terjemahan/edit manual) supaya render tidak menimpanya. */
function withSubsEdited(editConfigJson, value) {
  let cfg = {};
  try { cfg = JSON.parse(editConfigJson || '{}'); } catch { cfg = {}; }
  return JSON.stringify({ ...cfg, subsEdited: value });
}

app.post('/api/clips/:clipId/translate', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const targetLang = req.body?.targetLang === 'id' ? 'id' : 'en';
  let subtitles = Array.isArray(req.body?.subtitles) ? req.body.subtitles : [];
  if (subtitles.length === 0) {
    try {
      subtitles = JSON.parse(clip.subtitles_json || '[]');
    } catch {
      subtitles = [];
    }
  }
  const effectiveKey = req.user.ai_api_key || process.env.GEMINI_API_KEY || '';
  try {
    const translated = await translateSubtitlesWithAI({
      subtitles,
      targetLang,
      apiKey: effectiveKey,
      provider: req.user.ai_provider || 'gemini',
    });
    await dbRun('UPDATE clips SET subtitles_json = ?, edit_config_json = ? WHERE id = ?', [
      JSON.stringify(translated),
      withSubsEdited(clip.edit_config_json, true),
      clip.id,
    ]);
    const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
    res.json({ clip: parseClipRow(updated) });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Gagal menerjemahkan subtitle.' });
  }
});

app.post('/api/clips/:clipId/polish-subtitles', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }
  const project = await dbGet('SELECT title FROM projects WHERE id = ?', [clip.project_id]);
  let subtitles = Array.isArray(req.body?.subtitles) ? req.body.subtitles : [];
  if (subtitles.length === 0) {
    try {
      subtitles = JSON.parse(clip.subtitles_json || '[]');
    } catch {
      subtitles = [];
    }
  }
  const effectiveKey = req.user.ai_api_key || process.env.GEMINI_API_KEY || '';
  const polished = await polishSubtitlesWithAI({
    subtitles,
    videoTitle: project?.title || '',
    clipTitle: clip.title,
    apiKey: effectiveKey,
    provider: req.user.ai_provider || 'gemini',
  });
  await dbRun('UPDATE clips SET subtitles_json = ?, edit_config_json = ? WHERE id = ?', [
    JSON.stringify(polished),
    withSubsEdited(clip.edit_config_json, true),
    clip.id,
  ]);
  const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
  res.json({ clip: parseClipRow(updated) });
});

app.post('/api/clips/:clipId/auto-track', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });

  const project = await dbGet('SELECT * FROM projects WHERE id = ?', [clip.project_id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });

  const geminiKey =
    (req.user.ai_api_key && !String(req.user.ai_api_key).startsWith('gsk_') && !String(req.user.ai_api_key).startsWith('sk-')
      ? req.user.ai_api_key
      : '') ||
    process.env.GEMINI_API_KEY ||
    '';

  if (!geminiKey) {
    return res.status(400).json({
      error: 'Auto-Track Wajah Pembicara AI membutuhkan API Key Google Gemini di menu Pengaturan.',
    });
  }

  let subtitles = [];
  try {
    subtitles = JSON.parse(clip.subtitles_json || '[]');
  } catch {
    subtitles = [];
  }

  let currentEditCfg = {};
  try {
    currentEditCfg = JSON.parse(clip.edit_config_json || '{}');
  } catch {
    currentEditCfg = {};
  }

  let tempSlicePath = null;
  try {
    let trackRes = null;

    if (IS_VERCEL) {
      if (project.source_type !== 'youtube' || !project.source_url) {
        return res.status(501).json({
          error: 'Auto-Track untuk video unggahan lokal butuh FFmpeg (jalankan lokal npm start atau deploy Docker).',
        });
      }
      trackRes = await detectYoutubeSpeakerKeyframesWithGemini({
        videoUrl: project.source_url,
        startSec: clip.start_sec,
        endSec: clip.end_sec,
        subtitles,
        apiKey: geminiKey,
      });
    } else {
      let inputPath = project.video_filename ? path.join(UPLOADS_DIR, project.video_filename) : null;
      let alreadySliced = false;

      if (!inputPath && project.source_type === 'youtube' && project.source_url) {
        try {
          tempSlicePath = path.join(UPLOADS_DIR, `trk_slice_${clip.id}_${Date.now()}.mp4`);
          const sliced = await downloadYoutubeSlice(
            project.source_url,
            tempSlicePath,
            clip.start_sec,
            clip.end_sec,
            req.user.yt_cookies || ''
          );
          inputPath = sliced.outPath;
          alreadySliced = sliced.alreadySliced;
        } catch {
          // Fallback langsung ke Gemini Vision YouTube jika yt-dlp dibatasi
          trackRes = await detectYoutubeSpeakerKeyframesWithGemini({
            videoUrl: project.source_url,
            startSec: clip.start_sec,
            endSec: clip.end_sec,
            subtitles,
            apiKey: geminiKey,
          });
        }
      }

      if (!trackRes) {
        if (!inputPath || !fs.existsSync(inputPath)) {
          throw new Error('Berkas video sumber tidak tersedia untuk pelacakan wajah.');
        }
        trackRes = await detectActiveSpeakerKeyframes({
          inputPath,
          startSec: alreadySliced ? 0 : clip.start_sec,
          durationSec: Math.max(2, clip.end_sec - clip.start_sec),
          alreadySliced,
          subtitles,
          apiKey: geminiKey,
        });
      }
    }

    const nextEditCfg = {
      ...currentEditCfg,
      cameraStyle: 'auto_track',
      cameraKeyframes: trackRes.keyframes,
    };
    const nextCropMode =
      clip.crop_mode === 'fit' || clip.crop_mode === 'split' || clip.crop_mode === 'gaming_split'
        ? 'center'
        : clip.crop_mode;

    await dbRun('UPDATE clips SET crop_mode = ?, enable_zoom = 0, edit_config_json = ? WHERE id = ?', [
      nextCropMode,
      JSON.stringify(nextEditCfg),
      clip.id,
    ]);
    const updated = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
    res.json({
      clip: parseClipRow(updated),
      shotCount: trackRes.shotCount,
      modelUsed: trackRes.modelUsed,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Gagal melacak wajah pembicara.' });
  } finally {
    if (tempSlicePath && fs.existsSync(tempSlicePath)) {
      try {
        fs.unlinkSync(tempSlicePath);
      } catch {
        // ignore
      }
    }
  }
});

app.post('/api/clips/:clipId/render', requireAuth, async (req, res) => {
  if (IS_VERCEL) {
    return res.status(501).json({
      error:
        'Render MP4 FFmpeg di server tidak tersedia di Vercel Serverless gratis. Kamu bisa langsung Unduh .SRT + Salin Caption AI untuk CapCut/Premiere, atau jalankan server lokal (npm start) untuk export MP4 penuh.',
    });
  }

  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }

  const project = await dbGet('SELECT * FROM projects WHERE id = ?', [clip.project_id]);
  if (!project) {
    return res.status(404).json({ error: 'Video sumber proyek tidak ditemukan.' });
  }

  if (rendersInFlight.has(clip.id)) {
    return res.status(409).json({ error: 'Klip ini sedang dirender. Tunggu sampai selesai.' });
  }

  const clipDurationSec = Math.max(1, clip.end_sec - clip.start_sec);
  const creditCostMinutes = Math.max(0.2, Math.round((clipDurationSec / 60) * 10) / 10);

  // Reservasi kredit secara atomik (mencegah dua render paralel melewati batas kredit)
  const reserve = await dbRun(
    'UPDATE users SET credits_used = ROUND(credits_used + ?, 2) WHERE id = ? AND credits_minutes - credits_used >= ?',
    [creditCostMinutes, req.user.id, creditCostMinutes]
  );
  if (!Number(reserve.rowsAffected)) {
    const remaining = req.user.credits_minutes - req.user.credits_used;
    return res.status(402).json({
      error: `Kredit menit tidak mencukupi (butuh ${creditCostMinutes} menit, sisa ${Math.max(0, remaining).toFixed(1)} menit). Silakan upgrade paket.`,
    });
  }

  const plan = getPlan(req.user.plan);
  const outputFilename = `${clip.id}_${crypto.randomBytes(6).toString('hex')}.mp4`;
  const outputPath = path.join(RENDERS_DIR, outputFilename);

  rendersInFlight.add(clip.id);
  await dbRun("UPDATE clips SET status = 'rendering', error_message = NULL WHERE id = ?", [clip.id]);
  renderProgress.set(clip.id, { stage: 'queued', pct: null, queuedAt: Date.now() });
  renderWaitOrder.push(clip.id);

  // Render berjalan di latar belakang (default) agar tidak terpotong batas waktu proxy Vercel (~55 dtk).
  // Klien memantau status lewat GET /api/clips/:clipId. Pakai ?wait=1 untuk menunggu sampai selesai.
  const waitMode = req.query?.wait === '1';
  const reply = (code, body) => {
    if (waitMode && !res.headersSent) res.status(code).json(body);
  };
  const leaveWaitList = () => {
    const i = renderWaitOrder.indexOf(clip.id);
    if (i >= 0) renderWaitOrder.splice(i, 1);
  };

  const runJob = async () => {
    let tempSlicePath = null;
    try {
      await renderQueue.run(async () => {
      leaveWaitList();
      setRenderStage(clip.id, 'preparing');
      let inputPath = project.video_filename ? path.join(UPLOADS_DIR, project.video_filename) : null;
      let alreadySliced = false;

      if (!inputPath && project.source_type === 'youtube' && project.source_url) {
        setRenderStage(clip.id, 'downloading');
        tempSlicePath = path.join(UPLOADS_DIR, `slice_${clip.id}_${Date.now()}.mp4`);
        const sliced = await downloadYoutubeSlice(
          project.source_url,
          tempSlicePath,
          clip.start_sec,
          clip.end_sec,
          req.user.yt_cookies || ''
        );
        inputPath = sliced.outPath;
        alreadySliced = sliced.alreadySliced;
      }

      if (!inputPath || !fs.existsSync(inputPath)) {
        throw new Error('Berkas video sumber tidak tersedia untuk dirender.');
      }

      let subtitles = [];
      try {
        subtitles = JSON.parse(clip.subtitles_json || '[]');
      } catch {
        subtitles = [];
      }

      let editConfig = {};
      try {
        editConfig = JSON.parse(clip.edit_config_json || '{}');
      } catch {
        editConfig = {};
      }

      // TRANSKRIP AKURAT SEBELUM RENDER
      // Subtitle dari caption YouTube atau analisa AI sering meleset waktunya atau beda teks dengan ucapan.
      // Bila ada kunci Groq (gratis), dengarkan audio potongan yang benar-benar dirender lalu buat ulang
      // subtitle per kata. Subtitle yang sudah diedit manual oleh pengguna tidak ditimpa.
      const groqKey =
        req.user.groq_api_key ||
        (String(req.user.ai_api_key || '').startsWith('gsk_') ? req.user.ai_api_key : '') ||
        process.env.GROQ_API_KEY ||
        '';
      const geminiKey =
        (req.user.ai_api_key && !String(req.user.ai_api_key).startsWith('gsk_') && !String(req.user.ai_api_key).startsWith('sk-')
          ? req.user.ai_api_key
          : '') ||
        process.env.GEMINI_API_KEY ||
        '';
      const subsWordAccurate = subtitles.length > 0 && subtitles.every((s) => String(s?.id || '').startsWith('wh_'));
      const hasOnlyCoarseSubs =
        subtitles.length > 0 && subtitles.every((s) => String(s?.id || '').startsWith('gem_sub_'));
      const userEditedSubs = editConfig.subsEdited === true;
      const wantGroq = Boolean(groqKey) && (!subsWordAccurate || editConfig.subsStale === true) && !userEditedSubs;
      const wantGemini = !groqKey && Boolean(geminiKey) && !userEditedSubs && (subtitles.length === 0 || hasOnlyCoarseSubs);
      if (clip.subtitle_style !== 'none' && (wantGroq || wantGemini)) {
        setRenderStage(clip.id, 'transcribing');
        try {
          const autoStt = wantGroq
            ? await transcribeWithGroqWhisper({
                inputPath,
                groqApiKey: groqKey,
                startSec: alreadySliced ? 0 : clip.start_sec,
                durationSec: Math.max(2, clip.end_sec - clip.start_sec),
                language: 'auto',
              })
            : await transcribeWithGeminiAudio({
                inputPath,
                apiKey: geminiKey,
                startSec: alreadySliced ? 0 : clip.start_sec,
                durationSec: Math.max(2, clip.end_sec - clip.start_sec),
              });
          if (autoStt.lines.length > 0) {
            subtitles = autoStt.lines;
            // Offset manual dibuat untuk subtitle lama; subtitle baru sudah pas dengan audio.
            editConfig = { ...editConfig, subOffsetSec: 0, subsStale: false };
            await dbRun('UPDATE clips SET subtitles_json = ?, edit_config_json = ? WHERE id = ?', [
              JSON.stringify(subtitles),
              JSON.stringify(editConfig),
              clip.id,
            ]);
          }
        } catch (autoErr) {
          console.warn('[CobaKlip Auto-STT on Render skipped]:', autoErr.message);
        }
      }

      // AUTO-TRACK WAJAH PEMBICARA SEBELUM RENDER:
      // Jika kamera disetel ke `auto_track` pada crop vertikal namun keyframe belum ada,
      // langsung lacak posisi wajah pembicara di setiap shot dari MP4 yang sudah diunduh (tanpa unduh ulang!).
      const isSingleCrop = clip.crop_mode === 'center' || clip.crop_mode === 'left' || clip.crop_mode === 'right';
      if (
        editConfig.cameraStyle === 'auto_track' &&
        isSingleCrop &&
        (!Array.isArray(editConfig.cameraKeyframes) || editConfig.cameraKeyframes.length === 0) &&
        geminiKey
      ) {
        setRenderStage(clip.id, 'tracking');
        try {
          const trackRes = await detectActiveSpeakerKeyframes({
            inputPath,
            startSec: alreadySliced ? 0 : clip.start_sec,
            durationSec: Math.max(2, clip.end_sec - clip.start_sec),
            alreadySliced,
            subtitles,
            apiKey: geminiKey,
          });
          if (trackRes.keyframes?.length > 0) {
            editConfig = { ...editConfig, cameraKeyframes: trackRes.keyframes };
            await dbRun('UPDATE clips SET edit_config_json = ? WHERE id = ?', [JSON.stringify(editConfig), clip.id]);
          }
        } catch (trkErr) {
          console.warn('[CobaKlip Auto-Track on Render skipped]:', trkErr.message);
        }
      }

      setRenderStage(clip.id, 'encoding', 0);
      await renderClipVideo({
        clipId: clip.id,
        inputPath,
        outputPath,
        startSec: clip.start_sec,
        endSec: clip.end_sec,
        aspectRatio: clip.aspect_ratio,
        cropMode: clip.crop_mode,
        subtitleStyle: clip.subtitle_style,
        subtitles,
        hookText: clip.hook_text,
        enableZoom: Boolean(clip.enable_zoom),
        editConfig,
        watermark: plan.watermark,
        alreadySliced,
        onProgress: (pct) => setRenderStage(clip.id, 'encoding', pct),
      });
      }); // akhir antrean render

      if (tempSlicePath && fs.existsSync(tempSlicePath)) {
        try {
          fs.unlinkSync(tempSlicePath);
        } catch {
          // ignore cleanup error
        }
      }

      if (clip.output_filename && clip.output_filename !== outputFilename) {
        const oldPath = path.join(RENDERS_DIR, clip.output_filename);
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      }
      // Cover lama tidak lagi cocok dengan hasil render baru
      const oldCover = path.join(RENDERS_DIR, `${clip.id}_cover.jpg`);
      if (fs.existsSync(oldCover)) {
        try { fs.unlinkSync(oldCover); } catch { /* ignore */ }
      }

      await dbRun("UPDATE clips SET status = 'rendered', output_filename = ?, error_message = NULL WHERE id = ?", [
        outputFilename,
        clip.id,
      ]);
      const updatedClip = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
      const updatedUser = await getUserBySessionToken(req.sessionToken);

      reply(200, {
        clip: parseClipRow(updatedClip),
        user: await formatUserResponse(updatedUser),
        creditCostMinutes,
      });
    } catch (err) {
      leaveWaitList();
      if (tempSlicePath && fs.existsSync(tempSlicePath)) {
        try {
          fs.unlinkSync(tempSlicePath);
        } catch {
          // ignore
        }
      }
      // Kembalikan kredit jika render gagal
      await dbRun('UPDATE users SET credits_used = MAX(0, ROUND(credits_used - ?, 2)) WHERE id = ?', [
        creditCostMinutes,
        req.user.id,
      ]);
      const friendly = `${friendlyRenderError(err.message)} Kredit ${creditCostMinutes} menit sudah dikembalikan.`;
      await dbRun("UPDATE clips SET status = 'failed', error_message = ? WHERE id = ?", [
        friendly.slice(0, 300),
        clip.id,
      ]);
      console.error('[CobaKlip Render] gagal', clip.id, err.message);
      reply(500, { error: friendly });
    } finally {
      rendersInFlight.delete(clip.id);
      renderProgress.delete(clip.id);
    }
  };

  if (waitMode) {
    await runJob();
    return;
  }
  runJob().catch((e) => console.error('[CobaKlip Render] job error', e));
  const queuedClip = await dbGet('SELECT * FROM clips WHERE id = ?', [clip.id]);
  res.status(202).json({
    queued: true,
    clip: parseClipRow(queuedClip),
    creditCostMinutes,
    queueAhead: renderQueue.pending,
    progress: renderProgressFor(clip.id),
  });
});

app.get('/api/clips/:clipId', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const fresh = await getUserBySessionToken(req.sessionToken);
  res.json({ clip: parseClipRow(clip), user: await formatUserResponse(fresh), progress: renderProgressFor(clip.id) });
});

app.get('/api/clips/:clipId/download', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip || !clip.output_filename) {
    return res.status(404).json({ error: 'File klip hasil render belum tersedia.' });
  }
  const filePath = path.join(RENDERS_DIR, clip.output_filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File render tidak ditemukan di server.' });
  }
  const safeName = clip.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'klip';
  if (req.query?.redirect === '1') {
    return res.json({
      url: `/media/renders/${clip.output_filename}?download=${encodeURIComponent(`cobaklip-${safeName}.mp4`)}`,
    });
  }
  res.setHeader('Content-Disposition', `attachment; filename="cobaklip-${safeName}.mp4"`);
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(clip.output_filename, { root: RENDERS_DIR, dotfiles: 'allow' });
});

function safeFileStem(title, fallback = 'klip') {
  return (
    String(title || '')
      .normalize('NFKD')
      .replace(/[^a-zA-Z0-9-_ ]/g, '')
      .trim()
      .replace(/\s+/g, '-')
      .toLowerCase()
      .slice(0, 60) || fallback
  );
}

// Cover/thumbnail dari MP4 hasil render (dibuat sekali, lalu dipakai ulang sampai klip dirender lagi)
app.get('/api/clips/:clipId/cover', requireAuth, async (req, res) => {
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip || !clip.output_filename) return res.status(404).json({ error: 'Render klip ini dulu untuk membuat cover.' });
  const videoPath = path.join(RENDERS_DIR, clip.output_filename);
  if (!fs.existsSync(videoPath)) return res.status(404).json({ error: 'File render tidak ditemukan di server.' });
  const coverName = `${clip.id}_cover.jpg`;
  const coverPath = path.join(RENDERS_DIR, coverName);
  try {
    if (!fs.existsSync(coverPath)) {
      const dur = Math.max(1, clip.end_sec - clip.start_sec);
      await generateThumbnail(videoPath, coverPath, Math.min(dur * 0.3, 6));
    }
    const name = `cobaklip-${safeFileStem(clip.title)}-cover.jpg`;
    res.json({ url: `/media/renders/${coverName}?download=${encodeURIComponent(name)}`, previewUrl: `/media/renders/${coverName}` });
  } catch (err) {
    res.status(500).json({ error: 'Gagal membuat cover dari video.' });
  }
});

// Unduh semua klip yang sudah dirender + subtitle .SRT + caption dalam satu file ZIP
app.post('/api/projects/:id/zip', requireAuth, async (req, res) => {
  const project = await dbGet('SELECT * FROM projects WHERE id = ? AND user_id = ?', [req.params.id, req.user.id]);
  if (!project) return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  const rows = await dbAll(
    "SELECT * FROM clips WHERE project_id = ? AND user_id = ? AND status = 'rendered' AND output_filename IS NOT NULL AND output_filename != '' ORDER BY start_sec ASC",
    [project.id, req.user.id]
  );
  const clipsOk = rows.filter((r) => fs.existsSync(path.join(RENDERS_DIR, r.output_filename)));
  if (clipsOk.length === 0) return res.status(400).json({ error: 'Belum ada klip yang selesai dirender.' });

  // Bersihkan ZIP lama proyek ini
  for (const f of fs.readdirSync(RENDERS_DIR)) {
    if (f.startsWith(`zip_${project.id}_`)) {
      try { fs.unlinkSync(path.join(RENDERS_DIR, f)); } catch { /* ignore */ }
    }
  }
  const zipName = `zip_${project.id}_${crypto.randomBytes(6).toString('hex')}.zip`;
  const zipPath = path.join(RENDERS_DIR, zipName);
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(zipPath);
      const archive = archiver('zip', { store: true }); // MP4 sudah terkompresi
      out.on('close', resolve);
      archive.on('error', reject);
      archive.pipe(out);
      const used = new Set();
      clipsOk.forEach((row, i) => {
        const clip = parseClipRow(row);
        let stem = `${String(i + 1).padStart(2, '0')}-${safeFileStem(clip.title)}`;
        while (used.has(stem)) stem += '-b';
        used.add(stem);
        archive.file(path.join(RENDERS_DIR, row.output_filename), { name: `${stem}.mp4` });
        const srt = srtForClip(clip);
        if (srt) archive.append(srt, { name: `${stem}.srt` });
        const caption = String(clip.social_caption || '').trim() || String(clip.title || '').trim();
        if (caption) archive.append(`${caption}\n`, { name: `${stem}-caption.txt` });
      });
      archive.finalize();
    });
    const dlName = `cobaklip-${safeFileStem(project.title, 'proyek')}.zip`;
    // ZIP dihapus otomatis setelah 2 jam
    setTimeout(() => {
      try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch { /* ignore */ }
    }, 2 * 60 * 60 * 1000).unref?.();
    res.json({ url: `/media/renders/${zipName}?download=${encodeURIComponent(dlName)}`, count: clipsOk.length });
  } catch (err) {
    try { if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath); } catch { /* ignore */ }
    res.status(500).json({ error: 'Gagal membuat file ZIP.' });
  }
});

// Pratinjau cepat 5 detik resolusi rendah (gratis, tidak memakai kredit) untuk mengecek hasil sebelum render penuh
const previewsInFlight = new Set();
app.post('/api/clips/:clipId/preview', requireAuth, async (req, res) => {
  if (IS_VERCEL) return res.status(501).json({ error: 'Pratinjau render butuh server dengan FFmpeg.' });
  const clip = await dbGet('SELECT * FROM clips WHERE id = ? AND user_id = ?', [req.params.clipId, req.user.id]);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const project = await dbGet('SELECT * FROM projects WHERE id = ?', [clip.project_id]);
  if (!project) return res.status(404).json({ error: 'Video sumber proyek tidak ditemukan.' });
  if (previewsInFlight.has(req.user.id)) {
    return res.status(429).json({ error: 'Pratinjau sebelumnya masih dibuat. Tunggu sebentar.' });
  }
  const clipDur = Math.max(1, clip.end_sec - clip.start_sec);
  const relStart = Math.max(0, Math.min(clipDur - 1, num(req.body?.offsetSec, 0)));
  const previewDur = Math.min(5, clipDur - relStart);
  const absStart = clip.start_sec + relStart;

  let subtitles = [];
  let editConfig = {};
  try { subtitles = JSON.parse(clip.subtitles_json || '[]'); } catch { subtitles = []; }
  try { editConfig = JSON.parse(clip.edit_config_json || '{}'); } catch { editConfig = {}; }
  // Geser subtitle ke awal potongan pratinjau
  const shift = (t) => Math.round((Number(t) - relStart) * 100) / 100;
  const previewSubs = subtitles
    .filter((sl) => sl.end > relStart && sl.start < relStart + previewDur)
    .map((sl) => ({
      ...sl,
      start: Math.max(0, shift(sl.start)),
      end: shift(sl.end),
      words: Array.isArray(sl.words) ? sl.words.map((wd) => ({ ...wd, start: Math.max(0, shift(wd.start)), end: shift(wd.end) })) : undefined,
    }));
  // Fitur yang mengubah urutan waktu tidak ikut di pratinjau singkat
  const previewCfg = { ...editConfig, removeSilence: false, cutRanges: [], hookTeaser: { ...(editConfig.hookTeaser || {}), enabled: false }, cameraKeyframes: [] };

  previewsInFlight.add(req.user.id);
  let tempSlicePath = null;
  const outName = `preview_${clip.id}_${crypto.randomBytes(4).toString('hex')}.mp4`;
  const outPath = path.join(RENDERS_DIR, outName);
  try {
    for (const f of fs.readdirSync(RENDERS_DIR)) {
      if (f.startsWith(`preview_${clip.id}_`)) {
        try { fs.unlinkSync(path.join(RENDERS_DIR, f)); } catch { /* ignore */ }
      }
    }
    await renderQueue.run(async () => {
      let inputPath = project.video_filename ? path.join(UPLOADS_DIR, project.video_filename) : null;
      let alreadySliced = false;
      if (!inputPath && project.source_type === 'youtube' && project.source_url) {
        tempSlicePath = path.join(UPLOADS_DIR, `pv_${clip.id}_${Date.now()}.mp4`);
        const sliced = await downloadYoutubeSlice(project.source_url, tempSlicePath, absStart, absStart + previewDur, req.user.yt_cookies || '');
        inputPath = sliced.outPath;
        alreadySliced = sliced.alreadySliced;
      }
      if (!inputPath || !fs.existsSync(inputPath)) throw new Error('Berkas video sumber tidak tersedia.');
      await renderClipVideo({
        clipId: `${clip.id}_pv`,
        inputPath,
        outputPath: outPath,
        startSec: alreadySliced ? 0 : absStart,
        endSec: (alreadySliced ? 0 : absStart) + previewDur,
        aspectRatio: clip.aspect_ratio,
        cropMode: clip.crop_mode,
        subtitleStyle: clip.subtitle_style,
        subtitles: previewSubs,
        hookText: clip.hook_text,
        enableZoom: Boolean(clip.enable_zoom),
        editConfig: previewCfg,
        watermark: false,
        alreadySliced,
        previewLowRes: true,
      });
    });
    setTimeout(() => {
      try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch { /* ignore */ }
    }, 30 * 60 * 1000).unref?.();
    res.json({ url: `/media/renders/${outName}`, offsetSec: relStart, durationSec: previewDur });
  } catch (err) {
    res.status(500).json({ error: friendlyRenderError(err.message) });
  } finally {
    previewsInFlight.delete(req.user.id);
    if (tempSlicePath && fs.existsSync(tempSlicePath)) {
      try { fs.unlinkSync(tempSlicePath); } catch { /* ignore */ }
    }
  }
});

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
});

// ======================= SPA STATIC SERVING (Lokal / Docker) =======================

if (!IS_VERCEL) {
  const DIST_DIR = path.join(ROOT_DIR, 'dist');
  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, { dotfiles: 'ignore', maxAge: '1h', setHeaders: (res, fp) => { if (fp.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); } }));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/media/')) {
        return res.sendFile('index.html', { root: DIST_DIR, dotfiles: 'allow' });
      }
      next();
    });
  }
}

app.use((err, _req, res, _next) => {
  console.error('[CobaKlip Error]', err);
  if (res.headersSent) return;
  const status = Number(err.status || err.statusCode) || 500;
  if (status === 400 && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Format data permintaan tidak valid.' });
  }
  res.status(status).json({
    error: status >= 500 && IS_PROD ? 'Terjadi kesalahan internal server. Coba lagi sebentar.' : err.message || 'Terjadi kesalahan.',
  });
});

export default app;

if (DB_MODE === 'tmp-sqlite') {
  console.warn('[CobaKlip] PERINGATAN: database di /tmp (Vercel) akan HILANG saat cold start. Isi TURSO_DATABASE_URL + TURSO_AUTH_TOKEN.');
}

if (!IS_VERCEL) {
  ensureDbReady()
    .then(async () => {
      // Render yang terputus karena server restart ditandai gagal agar tidak "berputar" selamanya
      // Analisa yang terputus karena server restart: proyek baru ditandai gagal, analisa ulang kembali siap
      await dbRun(
        "UPDATE projects SET status = 'failed', error_message = 'Server dimulai ulang saat menganalisa. Hapus proyek ini lalu coba lagi.' WHERE status = 'processing' AND id NOT IN (SELECT DISTINCT project_id FROM clips)"
      );
      await dbRun(
        "UPDATE projects SET status = 'ready', error_message = 'Analisa ulang terputus karena server dimulai ulang. Coba lagi.' WHERE status = 'processing'"
      );
      // Kredit yang sudah dipesan untuk render itu dikembalikan.
      const stuck = await dbAll("SELECT id, user_id, start_sec, end_sec FROM clips WHERE status = 'rendering'");
      for (const c of stuck) {
        const cost = Math.max(0.2, Math.round((Math.max(1, c.end_sec - c.start_sec) / 60) * 10) / 10);
        await dbRun('UPDATE users SET credits_used = MAX(0, ROUND(credits_used - ?, 2)) WHERE id = ?', [cost, c.user_id]);
        await dbRun("UPDATE clips SET status = 'failed', error_message = ? WHERE id = ?", [
          `Server dimulai ulang saat render. Kredit ${cost} menit sudah dikembalikan. Klik Ekspor MP4 lagi.`,
          c.id,
        ]);
      }
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`[CobaKlip] Server berjalan di http://localhost:${PORT} (DB: ${DB_MODE})`);
      });
    })
    .catch((err) => {
      console.error('[CobaKlip] Gagal inisialisasi database:', err);
      process.exit(1);
    });
}
