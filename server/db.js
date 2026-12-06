import { createClient } from '@libsql/client';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const IS_VERCEL = Boolean(process.env.VERCEL);
export const ROOT_DIR = path.resolve(__dirname, '..');

const writableBase = IS_VERCEL ? path.join(os.tmpdir(), 'cobaklip') : ROOT_DIR;
export const DATA_DIR = path.join(writableBase, 'data');
export const STORAGE_DIR = path.join(writableBase, 'storage');
export const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
export const THUMBS_DIR = path.join(STORAGE_DIR, 'thumbnails');
export const RENDERS_DIR = path.join(STORAGE_DIR, 'renders');
export const SUBS_DIR = path.join(STORAGE_DIR, 'subtitles');

for (const dir of [DATA_DIR, STORAGE_DIR, UPLOADS_DIR, THUMBS_DIR, RENDERS_DIR, SUBS_DIR]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    // ignore if read-only in restricted environments
  }
}

const rawTursoUrl = (process.env.TURSO_DATABASE_URL || '').trim();
const tursoUrl = /^(libsql|https?):\/\//i.test(rawTursoUrl) ? rawTursoUrl : '';
const tursoToken = (process.env.TURSO_AUTH_TOKEN || '').trim();
const localDbPath = path.join(DATA_DIR, 'klipkilat.db').replace(/\\/g, '/');

export const DB_MODE = tursoUrl ? 'turso' : IS_VERCEL ? 'tmp-sqlite' : 'local-sqlite';

export const client = createClient(
  tursoUrl
    ? { url: tursoUrl, authToken: tursoToken || undefined }
    : { url: `file:${localDbPath}` }
);

function normalizeRow(row) {
  if (!row) return null;
  const obj = {};
  for (const [k, v] of Object.entries(row)) {
    obj[k] = typeof v === 'bigint' ? Number(v) : v;
  }
  return obj;
}

export async function dbGet(sql, args = []) {
  const res = await client.execute({ sql, args });
  return res.rows.length > 0 ? normalizeRow(res.rows[0]) : null;
}

export async function dbAll(sql, args = []) {
  const res = await client.execute({ sql, args });
  return res.rows.map(normalizeRow);
}

export async function dbRun(sql, args = []) {
  return client.execute({ sql, args });
}

let initPromise = null;

export function ensureDbReady() {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const schemaStatements = [
      `PRAGMA foreign_keys = ON`,
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        email_verified INTEGER NOT NULL DEFAULT 1,
        password_hash TEXT NOT NULL,
        plan TEXT NOT NULL DEFAULT 'gratis',
        billing_cycle TEXT NOT NULL DEFAULT 'monthly',
        credits_minutes REAL NOT NULL DEFAULT 30,
        credits_used REAL NOT NULL DEFAULT 0,
        avatar_color TEXT NOT NULL DEFAULT '#27272A',
        ai_api_key TEXT NOT NULL DEFAULT '',
        ai_provider TEXT NOT NULL DEFAULT 'gemini',
        groq_api_key TEXT NOT NULL DEFAULT '',
        yt_cookies TEXT NOT NULL DEFAULT '',
        brand_kits_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        source_type TEXT NOT NULL DEFAULT 'upload',
        source_url TEXT,
        video_filename TEXT NOT NULL,
        thumbnail_filename TEXT,
        duration_sec REAL NOT NULL DEFAULT 0,
        width INTEGER NOT NULL DEFAULT 1280,
        height INTEGER NOT NULL DEFAULT 720,
        file_size_bytes INTEGER NOT NULL DEFAULT 0,
        channel_name TEXT NOT NULL DEFAULT '',
        analysis_json TEXT NOT NULL DEFAULT '{}',
        transcript_json TEXT NOT NULL DEFAULT '[]',
        status TEXT NOT NULL DEFAULT 'ready',
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS clips (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        hook_text TEXT NOT NULL DEFAULT '',
        category TEXT NOT NULL DEFAULT 'Sorotan',
        start_sec REAL NOT NULL DEFAULT 0,
        end_sec REAL NOT NULL DEFAULT 15,
        aspect_ratio TEXT NOT NULL DEFAULT '9:16',
        crop_mode TEXT NOT NULL DEFAULT 'center',
        subtitle_style TEXT NOT NULL DEFAULT 'hormozi',
        enable_zoom INTEGER NOT NULL DEFAULT 0,
        edit_config_json TEXT NOT NULL DEFAULT '{}',
        social_caption TEXT NOT NULL DEFAULT '',
        score_breakdown_json TEXT NOT NULL DEFAULT '{}',
        subtitles_json TEXT NOT NULL DEFAULT '[]',
        viral_score INTEGER NOT NULL DEFAULT 85,
        viral_reason TEXT NOT NULL DEFAULT '',
        output_filename TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        error_message TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        invoice_number TEXT UNIQUE NOT NULL,
        user_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        plan_name TEXT NOT NULL,
        billing_cycle TEXT NOT NULL DEFAULT 'monthly',
        subtotal_idr INTEGER NOT NULL,
        discount_idr INTEGER NOT NULL DEFAULT 0,
        promo_code TEXT,
        total_idr INTEGER NOT NULL,
        payment_method TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'paid',
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
      `CREATE TABLE IF NOT EXISTS pending_verifications (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        purpose TEXT NOT NULL DEFAULT 'register',
        name TEXT NOT NULL DEFAULT '',
        password_hash TEXT NOT NULL DEFAULT '',
        code_hash TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        resend_available_at TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )`,
      `CREATE TABLE IF NOT EXISTS compiled_videos (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        filename TEXT NOT NULL,
        clip_count INTEGER NOT NULL DEFAULT 2,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )`,
    ];

    for (const sql of schemaStatements) {
      await client.execute(sql);
    }

    const safeMigrations = [
      "ALTER TABLE users ADD COLUMN ai_api_key TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'gemini'",
      "ALTER TABLE users ADD COLUMN groq_api_key TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN yt_cookies TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE users ADD COLUMN brand_kits_json TEXT NOT NULL DEFAULT '[]'",
      'ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1',
      "ALTER TABLE projects ADD COLUMN transcript_json TEXT NOT NULL DEFAULT '[]'",
      "ALTER TABLE projects ADD COLUMN channel_name TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE projects ADD COLUMN analysis_json TEXT NOT NULL DEFAULT '{}'",
      "ALTER TABLE clips ADD COLUMN category TEXT NOT NULL DEFAULT 'Sorotan'",
      'ALTER TABLE clips ADD COLUMN enable_zoom INTEGER NOT NULL DEFAULT 0',
      "ALTER TABLE clips ADD COLUMN edit_config_json TEXT NOT NULL DEFAULT '{}'",
      "ALTER TABLE clips ADD COLUMN social_caption TEXT NOT NULL DEFAULT ''",
      "ALTER TABLE clips ADD COLUMN score_breakdown_json TEXT NOT NULL DEFAULT '{}'",
      'ALTER TABLE users ADD COLUMN plan_expires_at TEXT',
      'ALTER TABLE users ADD COLUMN credits_reset_at TEXT',
      'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)',
      'CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id)',
      'CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id)',
      'CREATE INDEX IF NOT EXISTS idx_pending_email ON pending_verifications(email, purpose)',
    ];

    for (const sql of safeMigrations) {
      try {
        await client.execute(sql);
      } catch {
        // kolom sudah ada
      }
    }

    // Hapus akun dummy bawaan lama jika tidak memiliki proyek nyata
    const legacyDemo = await dbGet('SELECT id FROM users WHERE email = ?', ['demo@klipkilat.id']);
    if (legacyDemo) {
      const demoPrjCnt = Number((await dbGet('SELECT COUNT(*) AS cnt FROM projects WHERE user_id = ?', [legacyDemo.id]))?.cnt || 0);
      if (demoPrjCnt === 0) {
        await dbRun('DELETE FROM users WHERE id = ?', [legacyDemo.id]);
      }
    }
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, key] = String(storedHash || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateId(prefix = '') {
  return `${prefix}${crypto.randomBytes(8).toString('hex')}`;
}

export function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  await dbRun('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)', [token, userId, expires]);
  return { token, expires };
}

export async function getUserBySessionToken(token) {
  if (!token) return null;
  const row = await dbGet(
    `SELECT u.id, u.name, u.email, u.email_verified, u.plan, u.billing_cycle, u.credits_minutes, u.credits_used, u.avatar_color, u.ai_provider, u.ai_api_key, u.groq_api_key, u.yt_cookies, u.brand_kits_json, u.plan_expires_at, u.credits_reset_at, u.created_at, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ?`,
    [token]
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await dbRun('DELETE FROM sessions WHERE token = ?', [token]);
    return null;
  }
  const { expires_at, ...user } = row;
  await applyPlanLifecycle(user);
  return user;
}

function addMonth(iso) {
  const d = new Date(iso);
  d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

/**
 * - Paket berbayar yang masa aktifnya habis (atau tidak punya masa aktif, sisa checkout lama tanpa
 *   pembayaran nyata) kembali ke Gratis.
 * - Kredit menit di-reset setiap bulan.
 */
async function applyPlanLifecycle(user) {
  const now = Date.now();
  if (user.plan !== 'gratis') {
    const exp = user.plan_expires_at ? new Date(user.plan_expires_at).getTime() : 0;
    if (!exp || exp < now) {
      user.plan = 'gratis';
      user.billing_cycle = 'monthly';
      user.credits_minutes = 30;
      user.plan_expires_at = null;
      await dbRun(
        "UPDATE users SET plan = 'gratis', billing_cycle = 'monthly', credits_minutes = 30, plan_expires_at = NULL WHERE id = ?",
        [user.id]
      );
    }
  }
  if (!user.credits_reset_at) {
    user.credits_reset_at = addMonth(new Date().toISOString());
    await dbRun('UPDATE users SET credits_reset_at = ? WHERE id = ?', [user.credits_reset_at, user.id]);
  } else if (new Date(user.credits_reset_at).getTime() < now) {
    let next = user.credits_reset_at;
    while (new Date(next).getTime() < now) next = addMonth(next);
    user.credits_used = 0;
    user.credits_reset_at = next;
    await dbRun('UPDATE users SET credits_used = 0, credits_reset_at = ? WHERE id = ?', [next, user.id]);
  }
}
