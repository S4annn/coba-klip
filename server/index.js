import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import {
  db,
  ROOT_DIR,
  UPLOADS_DIR,
  THUMBS_DIR,
  RENDERS_DIR,
  SUBS_DIR,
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
  buildYoutubeClipsPlan,
  sliceTranscriptForClip,
  polishSubtitlesWithAI,
  generateSocialCaptionWithAI,
  buildSrtContent,
  callLLMJson,
  probeVideo,
  generateThumbnail,
  generateSampleVideo,
  analyzeVideoForClips,
  renderClipVideo,
} from './media.js';

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.set('trust proxy', 1);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());

// Media static serving dengan dukungan Range Request (HTTP 206) untuk scrubbing video
app.use('/media/uploads', express.static(UPLOADS_DIR, { dotfiles: 'allow' }));
app.use('/media/thumbnails', express.static(THUMBS_DIR, { dotfiles: 'allow' }));
app.use('/media/renders', express.static(RENDERS_DIR, { dotfiles: 'allow' }));

// Multer storage untuk upload video lokal (hingga 500MB)
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '.mp4').toLowerCase() || '.mp4';
    cb(null, `${generateId('vid_')}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi'];
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (allowed.includes(ext) || file.mimetype.startsWith('video/')) {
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
  const isHttps = Boolean(req?.secure || req?.headers?.['x-forwarded-proto'] === 'https');
  const isCrossOrigin = Boolean(origin && host && !origin.includes(host));
  res.cookie('kk_session', token, {
    httpOnly: true,
    sameSite: isCrossOrigin && isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 1000 * 60 * 60 * 24 * 14,
  });
}

function requireAuth(req, res, next) {
  const token = getSessionToken(req);
  const user = getUserBySessionToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
  }
  req.user = user;
  req.sessionToken = token;
  next();
}

function formatUserResponse(user) {
  const planDetails = getPlan(user.plan);
  const projectCount = db.prepare('SELECT COUNT(*) AS cnt FROM projects WHERE user_id = ?').get(user.id)?.cnt || 0;
  const clipCount = db.prepare('SELECT COUNT(*) AS cnt FROM clips WHERE user_id = ?').get(user.id)?.cnt || 0;
  const renderedCount =
    db.prepare("SELECT COUNT(*) AS cnt FROM clips WHERE user_id = ? AND status = 'rendered'").get(user.id)?.cnt || 0;

  const { ai_api_key, ...safeUser } = user;

  return {
    ...safeUser,
    has_ai_key: Boolean(ai_api_key || process.env.GEMINI_API_KEY),
    ai_key_masked: ai_api_key ? `${ai_api_key.slice(0, 6)}••••${ai_api_key.slice(-4)}` : '',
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
      highlightColor: editConfig.highlightColor || 'yellow',
      titlePosition: editConfig.titlePosition || 'auto',
      creatorHandle: editConfig.creatorHandle || '',
      mirror: Boolean(editConfig.mirror),
      fadeInOut: editConfig.fadeInOut !== false,
      voiceBoost: editConfig.voiceBoost !== false,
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
  const { transcript_json, ...rest } = row;
  return {
    ...rest,
    youtube_id: youtubeId,
    video_url: row.video_filename ? `/media/uploads/${row.video_filename}` : null,
    thumbnail_url: thumbUrl,
    ...(includeTranscript ? { transcript } : {}),
  };
}

function insertClipsForProject(projectId, userId, clipDrafts) {
  const stmt = db.prepare(
    `INSERT INTO clips (
      id, project_id, user_id, title, hook_text, category, start_sec, end_sec,
      aspect_ratio, crop_mode, subtitle_style, enable_zoom, edit_config_json,
      social_caption, score_breakdown_json, subtitles_json, viral_score, viral_reason, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft')`
  );
  const created = [];
  for (const c of clipDrafts) {
    const id = generateId('clp_');
    stmt.run(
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
      c.viral_reason || ''
    );
    const inserted = db.prepare('SELECT * FROM clips WHERE id = ?').get(id);
    created.push(parseClipRow(inserted));
  }
  return created;
}

// ======================= HEALTH & PLANS =======================

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'CobaKlip API', time: new Date().toISOString() });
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

  if (name.length < 2) {
    return res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Format alamat email tidak valid.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    return res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
  }

  const recent = db
    .prepare(
      `SELECT resend_available_at FROM pending_verifications
       WHERE email = ? AND purpose = 'register'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email);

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

    db.prepare("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'").run(email);
    db.prepare(
      `INSERT INTO pending_verifications (id, email, purpose, name, password_hash, code_hash, attempts, expires_at, resend_available_at)
       VALUES (?, ?, 'register', ?, ?, ?, 0, ?, ?)`
    ).run(generateId('otp_'), email, name, hashPassword(password), hashPassword(code), expiresAt, resendAt);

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
      error: `Gagal mengirim email verifikasi (${err.message}). Periksa koneksi internet atau konfigurasi SMTP di .env.`,
    });
  }
});

app.post('/api/auth/register/resend-otp', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const pending = db
    .prepare(
      `SELECT * FROM pending_verifications
       WHERE email = ? AND purpose = 'register'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email);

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

    db.prepare(
      `UPDATE pending_verifications
       SET code_hash = ?, attempts = 0, expires_at = ?, resend_available_at = ?
       WHERE id = ?`
    ).run(hashPassword(code), expiresAt, resendAt, pending.id);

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

app.post('/api/auth/register/verify-otp', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '').trim();

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi dengan benar.' });
  }

  const pending = db
    .prepare(
      `SELECT * FROM pending_verifications
       WHERE email = ? AND purpose = 'register'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email);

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
    db.prepare('UPDATE pending_verifications SET attempts = ? WHERE id = ?').run(nextAttempts, pending.id);
    const left = Math.max(0, 5 - nextAttempts);
    return res.status(400).json({
      error: left > 0 ? `Kode verifikasi salah. Sisa percobaan: ${left}.` : 'Kode salah 5 kali. Silakan kirim ulang kode baru.',
    });
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    db.prepare("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'").run(email);
    return res.status(409).json({ error: 'Email tersebut sudah terdaftar. Silakan masuk.' });
  }

  const palette = ['#27272A', '#3F3F46', '#18181B'];
  const avatarColor = palette[Math.floor(Math.random() * palette.length)];
  const userId = generateId('usr_');

  db.prepare(
    `INSERT INTO users (id, name, email, email_verified, password_hash, plan, billing_cycle, credits_minutes, credits_used, avatar_color)
     VALUES (?, ?, ?, 1, ?, 'gratis', 'monthly', 30, 0, ?)`
  ).run(userId, pending.name, email, pending.password_hash, avatarColor);

  db.prepare("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'register'").run(email);

  const { token } = createSession(userId);
  setSessionCookie(res, token);

  const user = getUserBySessionToken(token);
  res.status(201).json({ user: formatUserResponse(user) });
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

  const userRow = db.prepare('SELECT id, name FROM users WHERE email = ?').get(email);
  if (!userRow) {
    return res.status(404).json({ error: 'Email tersebut belum terdaftar di CobaKlip.' });
  }

  const recent = db
    .prepare(
      `SELECT resend_available_at FROM pending_verifications
       WHERE email = ? AND purpose = 'reset_password'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email);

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

    db.prepare("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'reset_password'").run(email);
    db.prepare(
      `INSERT INTO pending_verifications (id, email, purpose, name, password_hash, code_hash, attempts, expires_at, resend_available_at)
       VALUES (?, ?, 'reset_password', ?, '', ?, 0, ?, ?)`
    ).run(generateId('otp_'), email, userRow.name, hashPassword(code), expiresAt, resendAt);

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

app.post('/api/auth/forgot-password/reset', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').replace(/\s+/g, '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Masukkan 6 digit kode verifikasi.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
  }

  const pending = db
    .prepare(
      `SELECT * FROM pending_verifications
       WHERE email = ? AND purpose = 'reset_password'
       ORDER BY created_at DESC LIMIT 1`
    )
    .get(email);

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
    db.prepare('UPDATE pending_verifications SET attempts = attempts + 1 WHERE id = ?').run(pending.id);
    return res.status(400).json({ error: 'Kode verifikasi salah.' });
  }

  const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (!userRow) {
    return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userRow.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userRow.id);
  db.prepare("DELETE FROM pending_verifications WHERE email = ? AND purpose = 'reset_password'").run(email);

  res.json({ ok: true, message: 'Kata sandi berhasil diperbarui. Silakan masuk dengan kata sandi baru.' });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  }

  const { token } = createSession(row.id);
  setSessionCookie(res, token);

  const user = getUserBySessionToken(token);
  res.json({ user: formatUserResponse(user) });
});

app.post('/api/auth/demo', (_req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get('demo@klipkilat.id');
  if (!row) {
    return res.status(404).json({ error: 'Akun demo belum tersedia.' });
  }
  const { token } = createSession(row.id);
  setSessionCookie(res, token);
  const user = getUserBySessionToken(token);
  res.json({ user: formatUserResponse(user) });
});

app.post('/api/auth/logout', (req, res) => {
  const token = getSessionToken(req);
  if (token) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.clearCookie('kk_session', { path: '/' });
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req, res) => {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.user.id);
  res.clearCookie('kk_session', { path: '/' });
  res.json({ ok: true, message: 'Semua sesi perangkat telah dikeluarkan.' });
});

app.get('/api/account/sessions', requireAuth, (req, res) => {
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM sessions WHERE user_id = ?').get(req.user.id)?.cnt || 1;
  res.json({ activeSessions: count });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: formatUserResponse(req.user) });
});

// ======================= ACCOUNT SETTINGS =======================

app.patch('/api/account/profile', requireAuth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const avatarColor = String(req.body?.avatar_color || req.user.avatar_color).trim();

  if (name.length < 2) {
    return res.status(400).json({ error: 'Nama minimal 2 karakter.' });
  }

  db.prepare('UPDATE users SET name = ?, avatar_color = ? WHERE id = ?').run(name, avatarColor, req.user.id);
  const updated = getUserBySessionToken(req.sessionToken);
  res.json({ user: formatUserResponse(updated) });
});

app.patch('/api/account/password', requireAuth, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');

  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter.' });
  }

  const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(currentPassword, row.password_hash)) {
    return res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user.id);
  res.json({ ok: true, message: 'Kata sandi berhasil diperbarui.' });
});

app.patch('/api/account/ai', requireAuth, (req, res) => {
  const provider = req.body?.ai_provider === 'openai' ? 'openai' : 'gemini';
  const apiKey = String(req.body?.ai_api_key || '').trim();
  db.prepare('UPDATE users SET ai_provider = ?, ai_api_key = ? WHERE id = ?').run(provider, apiKey, req.user.id);
  const updated = getUserBySessionToken(req.sessionToken);
  res.json({
    user: formatUserResponse(updated),
    message: apiKey
      ? 'API Key tersimpan. Klik "Tes Koneksi AI" untuk memastikan endpoint aktif.'
      : 'API Key dihapus. Kembali ke mode analisa lokal.',
  });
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

app.post('/api/billing/checkout', requireAuth, (req, res) => {
  const planId = String(req.body?.planId || '');
  const billingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const paymentMethod = String(req.body?.paymentMethod || 'QRIS').trim();
  const promoCodeInput = String(req.body?.promoCode || '').trim().toUpperCase();

  const plan = PLANS[planId];
  if (!plan) {
    return res.status(400).json({ error: 'Paket langganan tidak ditemukan.' });
  }

  const baseMonthly = billingCycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const subtotal = billingCycle === 'yearly' ? baseMonthly * 12 : baseMonthly;

  let discount = 0;
  let appliedPromo = null;
  if (promoCodeInput && PROMO_CODES[promoCodeInput] && subtotal > 0) {
    appliedPromo = PROMO_CODES[promoCodeInput].code;
    discount = Math.round((subtotal * PROMO_CODES[promoCodeInput].discountPercent) / 100);
  }
  const total = Math.max(0, subtotal - discount);

  const invCount = db.prepare('SELECT COUNT(*) AS cnt FROM invoices').get()?.cnt || 0;
  const invoiceNumber = `INV-CK-${new Date().getFullYear()}-${String(invCount + 1).padStart(4, '0')}`;
  const invoiceId = generateId('inv_');

  db.prepare(
    `INSERT INTO invoices (
      id, invoice_number, user_id, plan_id, plan_name, billing_cycle,
      subtotal_idr, discount_idr, promo_code, total_idr, payment_method, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid')`
  ).run(
    invoiceId,
    invoiceNumber,
    req.user.id,
    plan.id,
    plan.name,
    billingCycle,
    subtotal,
    discount,
    appliedPromo,
    total,
    paymentMethod
  );

  // Perbarui paket user & isi penuh kuota kredit sesuai paket baru
  db.prepare(
    `UPDATE users
     SET plan = ?, billing_cycle = ?, credits_minutes = ?, credits_used = 0
     WHERE id = ?`
  ).run(plan.id, billingCycle, plan.creditsMinutes, req.user.id);

  const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
  const updatedUser = getUserBySessionToken(req.sessionToken);

  res.status(201).json({
    invoice,
    user: formatUserResponse(updatedUser),
  });
});

app.get('/api/billing/invoices', requireAuth, (req, res) => {
  const invoices = db
    .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  res.json({ invoices });
});

// ======================= PROJECTS =======================

app.get('/api/projects', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.*,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id) AS clip_count,
        (SELECT COUNT(*) FROM clips c WHERE c.project_id = p.id AND c.status = 'rendered') AS rendered_count
       FROM projects p
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(req.user.id);

  res.json({ projects: rows.map(formatProjectRow) });
});

function checkProjectLimit(user) {
  const plan = getPlan(user.plan);
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM projects WHERE user_id = ?').get(user.id)?.cnt || 0;
  if (count >= plan.maxProjects) {
    return `Batas proyek paket ${plan.name} (${plan.maxProjects} proyek) sudah tercapai. Hapus proyek lama atau upgrade paket.`;
  }
  return null;
}

app.post('/api/projects/upload', requireAuth, (req, res) => {
  const limitErr = checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });

  upload.single('video')(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ error: err.message || 'Gagal mengunggah video.' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Pilih file video terlebih dahulu.' });
    }

    const videoFilename = req.file.filename;
    const videoPath = path.join(UPLOADS_DIR, videoFilename);
    const projectId = generateId('prj_');
    const thumbFilename = `${projectId}.jpg`;
    const thumbPath = path.join(THUMBS_DIR, thumbFilename);
    const title =
      String(req.body?.title || '').trim() ||
      path.basename(req.file.originalname, path.extname(req.file.originalname)) ||
      'Proyek Video Baru';

    try {
      const meta = await probeVideo(videoPath);
      try {
        await generateThumbnail(videoPath, thumbPath, Math.min(2, meta.durationSec / 4));
      } catch {
        // lanjut tanpa thumbnail jika gagal
      }

      db.prepare(
        `INSERT INTO projects (
          id, user_id, title, source_type, video_filename, thumbnail_filename,
          duration_sec, width, height, file_size_bytes, status
        ) VALUES (?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, 'ready')`
      ).run(
        projectId,
        req.user.id,
        title,
        videoFilename,
        fs.existsSync(thumbPath) ? thumbFilename : null,
        meta.durationSec,
        meta.width,
        meta.height,
        meta.fileSizeBytes
      );

      const clipLength = ['auto', 'short', 'medium', 'long', 'xl'].includes(req.body?.clipLength)
        ? req.body.clipLength
        : 'auto';
      const drafts = await analyzeVideoForClips(videoPath, meta.durationSec, clipLength);
      const clips = insertClipsForProject(projectId, req.user.id, drafts);
      const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

      res.status(201).json({
        project: formatProjectRow({ ...project, clip_count: clips.length, rendered_count: 0 }),
        clips,
      });
    } catch (procErr) {
      try {
        fs.unlinkSync(videoPath);
      } catch {
        // ignore
      }
      res.status(500).json({ error: `Gagal memproses video: ${procErr.message}` });
    }
  });
});

app.post('/api/projects/youtube', requireAuth, async (req, res) => {
  const limitErr = checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });

  const url = String(req.body?.url || '').trim();
  const customTitle = String(req.body?.title || '').trim();
  const clipFocus = ['auto', 'funny', 'informative', 'debate'].includes(req.body?.clipFocus)
    ? req.body.clipFocus
    : 'auto';
  const clipLength = ['auto', 'short', 'medium', 'long', 'xl'].includes(req.body?.clipLength)
    ? req.body.clipLength
    : 'auto';
  const customPrompt = String(req.body?.customPrompt || '').trim();

  if (!url) {
    return res.status(400).json({ error: 'Tempel link YouTube terlebih dahulu.' });
  }

  const projectId = generateId('prj_');

  try {
    const info = await inspectYoutubeInstant(url);
    const title = customTitle || info.title || 'Import YouTube';

    db.prepare(
      `INSERT INTO projects (
        id, user_id, title, source_type, source_url, video_filename, thumbnail_filename,
        duration_sec, width, height, file_size_bytes, transcript_json, status
      ) VALUES (?, ?, ?, 'youtube', ?, '', ?, ?, ?, ?, 0, ?, 'ready')`
    ).run(
      projectId,
      req.user.id,
      title,
      info.canonicalUrl,
      info.thumbnailUrl,
      info.durationSec,
      info.width,
      info.height,
      JSON.stringify((info.transcript || []).slice(0, 4000))
    );

    const planResult = await buildYoutubeClipsPlan({
      videoTitle: title,
      durationSec: info.durationSec,
      chapters: info.chapters,
      heatmap: info.heatmap,
      transcript: info.transcript,
      clipFocus,
      clipLength,
      customPrompt,
      aiApiKey: req.user.ai_api_key || '',
      aiProvider: req.user.ai_provider || 'gemini',
    });
    const clips = insertClipsForProject(projectId, req.user.id, planResult.clips);
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

    res.status(201).json({
      project: formatProjectRow({ ...project, clip_count: clips.length, rendered_count: 0 }),
      clips,
      engine: planResult.engine,
      aiError: planResult.aiError || null,
      transcriptFound: info.transcript.length > 0,
      heatmapFound: info.heatmap.length > 0,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Gagal membaca tautan YouTube.' });
  }
});

app.post('/api/projects/sample', requireAuth, async (req, res) => {
  const limitErr = checkProjectLimit(req.user);
  if (limitErr) return res.status(403).json({ error: limitErr });

  const projectId = generateId('prj_');
  const videoFilename = `${generateId('sample_')}.mp4`;
  const videoPath = path.join(UPLOADS_DIR, videoFilename);
  const thumbFilename = `${projectId}.jpg`;
  const thumbPath = path.join(THUMBS_DIR, thumbFilename);

  try {
    await generateSampleVideo(videoPath);
    const meta = await probeVideo(videoPath);
    await generateThumbnail(videoPath, thumbPath, 2);

    db.prepare(
      `INSERT INTO projects (
        id, user_id, title, source_type, video_filename, thumbnail_filename,
        duration_sec, width, height, file_size_bytes, status
      ) VALUES (?, ?, ?, 'upload', ?, ?, ?, ?, ?, ?, 'ready')`
    ).run(
      projectId,
      req.user.id,
      'Podcast Demo — Strategi Konten Viral 2026',
      videoFilename,
      fs.existsSync(thumbPath) ? thumbFilename : null,
      meta.durationSec,
      meta.width,
      meta.height,
      meta.fileSizeBytes
    );

    const drafts = await analyzeVideoForClips(videoPath, meta.durationSec);
    const clips = insertClipsForProject(projectId, req.user.id, drafts);
    const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);

    res.status(201).json({
      project: formatProjectRow({ ...project, clip_count: clips.length, rendered_count: 0 }),
      clips,
    });
  } catch (err) {
    res.status(500).json({ error: `Gagal membuat video sampel: ${err.message}` });
  }
});

app.get('/api/projects/:id', requireAuth, (req, res) => {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const clips = db
    .prepare('SELECT * FROM clips WHERE project_id = ? ORDER BY start_sec ASC, created_at ASC')
    .all(project.id)
    .map(parseClipRow);

  res.json({ project: formatProjectRow(project, true), clips });
});

app.post('/api/projects/:id/fetch-transcript', requireAuth, async (req, res) => {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!project || project.source_type !== 'youtube' || !project.source_url) {
    return res.status(400).json({ error: 'Transkrip otomatis hanya tersedia untuk proyek YouTube.' });
  }
  try {
    const info = await inspectYoutubeInstant(project.source_url);
    const trimmed = (info.transcript || []).slice(0, 4000);
    db.prepare('UPDATE projects SET transcript_json = ? WHERE id = ?').run(JSON.stringify(trimmed), project.id);
    res.json({ transcript: trimmed });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Gagal mengambil transkrip.' });
  }
});

app.delete('/api/projects/:id', requireAuth, (req, res) => {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const clips = db.prepare('SELECT id, output_filename FROM clips WHERE project_id = ?').all(project.id);
  for (const c of clips) {
    if (c.output_filename) {
      const rp = path.join(RENDERS_DIR, c.output_filename);
      if (fs.existsSync(rp)) fs.unlinkSync(rp);
    }
    const sp = path.join(SUBS_DIR, `${c.id}.ass`);
    if (fs.existsSync(sp)) fs.unlinkSync(sp);
  }

  if (project.video_filename) {
    const vp = path.join(UPLOADS_DIR, project.video_filename);
    if (fs.existsSync(vp)) fs.unlinkSync(vp);
  }
  if (project.thumbnail_filename && !project.thumbnail_filename.startsWith('http')) {
    const tp = path.join(THUMBS_DIR, project.thumbnail_filename);
    if (fs.existsSync(tp)) fs.unlinkSync(tp);
  }

  db.prepare('DELETE FROM projects WHERE id = ?').run(project.id);
  res.json({ ok: true });
});

// ======================= CLIPS & RENDERING =======================

app.post('/api/projects/:id/clips', requireAuth, (req, res) => {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
  if (!project) {
    return res.status(404).json({ error: 'Proyek tidak ditemukan.' });
  }

  const startSec = Math.max(0, Number(req.body?.start_sec ?? 0));
  const defaultEnd = Math.min(project.duration_sec, startSec + 30);
  const endSec = Math.min(project.duration_sec, Math.max(startSec + 2, Number(req.body?.end_sec ?? defaultEnd)));

  let autoSubs = [];
  try {
    const fullTranscript = JSON.parse(project.transcript_json || '[]');
    if (fullTranscript.length > 0) {
      autoSubs = sliceTranscriptForClip(fullTranscript, startSec, endSec);
    }
  } catch {
    autoSubs = [];
  }

  const created = insertClipsForProject(project.id, req.user.id, [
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
      viral_reason: autoSubs.length > 0 ? 'Dibuat dari transkrip — subtitle otomatis terisi.' : 'Klip kustom siap diatur.',
    },
  ]);

  res.status(201).json({ clip: created[0] });
});

app.post('/api/projects/:id/reanalyze', requireAuth, async (req, res) => {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ? AND user_id = ?')
    .get(req.params.id, req.user.id);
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
  const replaceExisting = Boolean(req.body?.replaceExisting);

  let drafts = [];
  let engine = 'Lokal';
  let aiError = null;
  if (project.video_filename) {
    const videoPath = path.join(UPLOADS_DIR, project.video_filename);
    drafts = await analyzeVideoForClips(videoPath, project.duration_sec, clipLength);
  } else if (project.source_type === 'youtube' && project.source_url) {
    const info = await inspectYoutubeInstant(project.source_url);
    if (info.transcript?.length) {
      db.prepare('UPDATE projects SET transcript_json = ? WHERE id = ?').run(
        JSON.stringify(info.transcript.slice(0, 4000)),
        project.id
      );
    }
    const planResult = await buildYoutubeClipsPlan({
      videoTitle: project.title,
      durationSec: info.durationSec,
      chapters: info.chapters,
      heatmap: info.heatmap,
      transcript: info.transcript,
      clipFocus,
      clipLength,
      customPrompt,
      aiApiKey: req.user.ai_api_key || '',
      aiProvider: req.user.ai_provider || 'gemini',
    });
    drafts = planResult.clips;
    engine = planResult.engine;
    aiError = planResult.aiError || null;
  } else {
    const planResult = await buildYoutubeClipsPlan({
      durationSec: project.duration_sec,
      clipFocus,
      clipLength,
      customPrompt,
    });
    drafts = planResult.clips;
  }

  if (replaceExisting) {
    db.prepare("DELETE FROM clips WHERE project_id = ? AND status != 'rendered'").run(project.id);
  }

  const clips = insertClipsForProject(project.id, req.user.id, drafts);
  res.status(201).json({ clips, engine, aiError });
});

app.patch('/api/clips/:clipId', requireAuth, (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }

  const project = db.prepare('SELECT duration_sec FROM projects WHERE id = ?').get(clip.project_id);
  const maxDur = project?.duration_sec || 3600;

  const title = req.body?.title !== undefined ? String(req.body.title).trim() : clip.title;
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
      ? Math.max(0, Math.min(maxDur - 1, Number(req.body.start_sec)))
      : clip.start_sec;
  const endSec =
    req.body?.end_sec !== undefined
      ? Math.max(startSec + 1, Math.min(maxDur, Number(req.body.end_sec)))
      : Math.max(startSec + 1, clip.end_sec);
  const aspectRatio = ['9:16', '1:1', '4:5', '4:3', '16:9'].includes(req.body?.aspect_ratio)
    ? req.body.aspect_ratio
    : clip.aspect_ratio;
  const cropMode = ['center', 'left', 'right', 'fit', 'split'].includes(req.body?.crop_mode)
    ? req.body.crop_mode
    : clip.crop_mode;
  const subtitleStyle = ['podcast', 'pov', 'hormozi', 'neon', 'minimal', 'none'].includes(req.body?.subtitle_style)
    ? req.body.subtitle_style
    : clip.subtitle_style;
  const subtitlesJson = Array.isArray(req.body?.subtitles)
    ? JSON.stringify(req.body.subtitles)
    : clip.subtitles_json;

  db.prepare(
    `UPDATE clips
     SET title = ?, hook_text = ?, category = ?, enable_zoom = ?, edit_config_json = ?,
         social_caption = ?, start_sec = ?, end_sec = ?, aspect_ratio = ?, crop_mode = ?,
         subtitle_style = ?, subtitles_json = ?
     WHERE id = ?`
  ).run(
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
    clip.id
  );

  const updated = db.prepare('SELECT * FROM clips WHERE id = ?').get(clip.id);
  res.json({ clip: parseClipRow(updated) });
});

app.post('/api/clips/:clipId/duplicate', requireAuth, (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const parsed = parseClipRow(clip);
  const created = insertClipsForProject(clip.project_id, req.user.id, [
    {
      ...parsed,
      title: `${parsed.title} (Salinan)`,
    },
  ]);
  res.status(201).json({ clip: created[0] });
});

app.post('/api/clips/:clipId/generate-caption', requireAuth, async (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const project = db.prepare('SELECT title FROM projects WHERE id = ?').get(clip.project_id);
  const parsed = parseClipRow(clip);
  const caption = await generateSocialCaptionWithAI({
    videoTitle: project?.title || '',
    clipTitle: parsed.title,
    subtitles: parsed.subtitles,
    apiKey: req.user.ai_api_key || process.env.GEMINI_API_KEY || '',
    provider: req.user.ai_provider || 'gemini',
  });
  db.prepare('UPDATE clips SET social_caption = ? WHERE id = ?').run(caption, clip.id);
  const updated = db.prepare('SELECT * FROM clips WHERE id = ?').get(clip.id);
  res.json({ clip: parseClipRow(updated) });
});

app.get('/api/clips/:clipId/srt', requireAuth, (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  const parsed = parseClipRow(clip);
  const srt = buildSrtContent(parsed.subtitles, parsed.edit_config.speed || 1);
  const safeName = parsed.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'klip';
  res.setHeader('Content-Disposition', `attachment; filename="cobaklip-${safeName}.srt"`);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(srt);
});

app.delete('/api/clips/:clipId', requireAuth, (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }
  if (clip.output_filename) {
    const rp = path.join(RENDERS_DIR, clip.output_filename);
    if (fs.existsSync(rp)) fs.unlinkSync(rp);
  }
  const sp = path.join(SUBS_DIR, `${clip.id}.ass`);
  if (fs.existsSync(sp)) fs.unlinkSync(sp);

  db.prepare('DELETE FROM clips WHERE id = ?').run(clip.id);
  res.json({ ok: true });
});

app.post('/api/clips/:clipId/polish-subtitles', requireAuth, async (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }
  const project = db.prepare('SELECT title FROM projects WHERE id = ?').get(clip.project_id);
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
  db.prepare('UPDATE clips SET subtitles_json = ? WHERE id = ?').run(JSON.stringify(polished), clip.id);
  const updated = db.prepare('SELECT * FROM clips WHERE id = ?').get(clip.id);
  res.json({ clip: parseClipRow(updated) });
});

app.post('/api/clips/:clipId/render', requireAuth, async (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip) {
    return res.status(404).json({ error: 'Klip tidak ditemukan.' });
  }

  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(clip.project_id);
  if (!project) {
    return res.status(404).json({ error: 'Video sumber proyek tidak ditemukan.' });
  }

  const clipDurationSec = Math.max(1, clip.end_sec - clip.start_sec);
  const creditCostMinutes = Math.max(0.2, Math.round((clipDurationSec / 60) * 10) / 10);
  const remaining = req.user.credits_minutes - req.user.credits_used;

  if (remaining < creditCostMinutes) {
    return res.status(402).json({
      error: `Kredit menit tidak mencukupi (butuh ${creditCostMinutes} menit, sisa ${Math.max(0, remaining).toFixed(1)} menit). Silakan upgrade paket.`,
    });
  }

  const plan = getPlan(req.user.plan);
  const outputFilename = `${clip.id}_${Date.now()}.mp4`;
  const outputPath = path.join(RENDERS_DIR, outputFilename);

  db.prepare("UPDATE clips SET status = 'rendering', error_message = NULL WHERE id = ?").run(clip.id);

  let tempSlicePath = null;
  try {
    let inputPath = project.video_filename ? path.join(UPLOADS_DIR, project.video_filename) : null;
    let alreadySliced = false;

    // Jika proyek YouTube instan (belum diunduh penuh), unduh HANYA potongan [start_sec, end_sec]
    if (!inputPath && project.source_type === 'youtube' && project.source_url) {
      tempSlicePath = path.join(UPLOADS_DIR, `slice_${clip.id}_${Date.now()}.mp4`);
      const sliced = await downloadYoutubeSlice(project.source_url, tempSlicePath, clip.start_sec, clip.end_sec);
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
    });

    if (tempSlicePath && fs.existsSync(tempSlicePath)) {
      try {
        fs.unlinkSync(tempSlicePath);
      } catch {
        // ignore cleanup error
      }
    }

    // Hapus file render sebelumnya jika ada
    if (clip.output_filename && clip.output_filename !== outputFilename) {
      const oldPath = path.join(RENDERS_DIR, clip.output_filename);
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    }

    db.prepare("UPDATE clips SET status = 'rendered', output_filename = ?, error_message = NULL WHERE id = ?").run(
      outputFilename,
      clip.id
    );
    db.prepare('UPDATE users SET credits_used = ROUND(credits_used + ?, 2) WHERE id = ?').run(
      creditCostMinutes,
      req.user.id
    );

    const updatedClip = db.prepare('SELECT * FROM clips WHERE id = ?').get(clip.id);
    const updatedUser = getUserBySessionToken(req.sessionToken);

    res.json({
      clip: parseClipRow(updatedClip),
      user: formatUserResponse(updatedUser),
      creditCostMinutes,
    });
  } catch (err) {
    if (tempSlicePath && fs.existsSync(tempSlicePath)) {
      try {
        fs.unlinkSync(tempSlicePath);
      } catch {
        // ignore
      }
    }
    db.prepare("UPDATE clips SET status = 'failed', error_message = ? WHERE id = ?").run(
      String(err.message || 'Render gagal').slice(0, 300),
      clip.id
    );
    res.status(500).json({ error: `Gagal merender klip: ${err.message}` });
  }
});

app.get('/api/clips/:clipId/download', requireAuth, (req, res) => {
  const clip = db
    .prepare('SELECT * FROM clips WHERE id = ? AND user_id = ?')
    .get(req.params.clipId, req.user.id);
  if (!clip || !clip.output_filename) {
    return res.status(404).json({ error: 'File klip hasil render belum tersedia.' });
  }
  const filePath = path.join(RENDERS_DIR, clip.output_filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File render tidak ditemukan di server.' });
  }
  const safeName = clip.title.replace(/[^a-zA-Z0-9-_ ]/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'klip';
  res.setHeader('Content-Disposition', `attachment; filename="cobaklip-${safeName}.mp4"`);
  res.setHeader('Content-Type', 'video/mp4');
  res.sendFile(clip.output_filename, { root: RENDERS_DIR, dotfiles: 'allow' });
});

// ======================= SPA STATIC SERVING =======================

const DIST_DIR = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, { dotfiles: 'allow' }));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/') && !req.path.startsWith('/media/')) {
      return res.sendFile('index.html', { root: DIST_DIR, dotfiles: 'allow' });
    }
    next();
  });
}

app.use((err, _req, res, _next) => {
  console.error('[CobaKlip Error]', err);
  res.status(500).json({ error: err.message || 'Terjadi kesalahan internal server.' });
});

app.listen(PORT, () => {
  console.log(`[CobaKlip] Server berjalan di http://localhost:${PORT}`);
});
