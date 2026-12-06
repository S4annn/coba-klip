import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const STORAGE_DIR = path.join(ROOT_DIR, 'storage');
export const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
export const THUMBS_DIR = path.join(STORAGE_DIR, 'thumbnails');
export const RENDERS_DIR = path.join(STORAGE_DIR, 'renders');
export const SUBS_DIR = path.join(STORAGE_DIR, 'subtitles');

for (const dir of [DATA_DIR, STORAGE_DIR, UPLOADS_DIR, THUMBS_DIR, RENDERS_DIR, SUBS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const db = new DatabaseSync(path.join(DATA_DIR, 'klipkilat.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'gratis',
    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    credits_minutes REAL NOT NULL DEFAULT 30,
    credits_used REAL NOT NULL DEFAULT 0,
    avatar_color TEXT NOT NULL DEFAULT '#7C3AED',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS projects (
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
    status TEXT NOT NULL DEFAULT 'ready',
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS clips (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    hook_text TEXT NOT NULL DEFAULT '',
    start_sec REAL NOT NULL DEFAULT 0,
    end_sec REAL NOT NULL DEFAULT 15,
    aspect_ratio TEXT NOT NULL DEFAULT '9:16',
    crop_mode TEXT NOT NULL DEFAULT 'center',
    subtitle_style TEXT NOT NULL DEFAULT 'hormozi',
    subtitles_json TEXT NOT NULL DEFAULT '[]',
    viral_score INTEGER NOT NULL DEFAULT 85,
    viral_reason TEXT NOT NULL DEFAULT '',
    output_filename TEXT,
    status TEXT NOT NULL DEFAULT 'draft',
    error_message TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS invoices (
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
  );

  CREATE TABLE IF NOT EXISTS pending_verifications (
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
  );
`);

// Migrasi aman untuk kolom tambahan AI Director, transkrip penuh, konfigurasi edit pro, & verifikasi email
const safeMigrations = [
  "ALTER TABLE users ADD COLUMN ai_api_key TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN ai_provider TEXT NOT NULL DEFAULT 'gemini'",
  'ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1',
  "ALTER TABLE projects ADD COLUMN transcript_json TEXT NOT NULL DEFAULT '[]'",
  "ALTER TABLE clips ADD COLUMN category TEXT NOT NULL DEFAULT 'Sorotan'",
  'ALTER TABLE clips ADD COLUMN enable_zoom INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE clips ADD COLUMN edit_config_json TEXT NOT NULL DEFAULT '{}'",
  "ALTER TABLE clips ADD COLUMN social_caption TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE clips ADD COLUMN score_breakdown_json TEXT NOT NULL DEFAULT '{}'",
];
for (const sql of safeMigrations) {
  try {
    db.exec(sql);
  } catch {
    // kolom sudah ada
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  const [salt, key] = storedHash.split(':');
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

export function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 14).toISOString();
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(
    token,
    userId,
    expires
  );
  return { token, expires };
}

export function getUserBySessionToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.email_verified, u.plan, u.billing_cycle, u.credits_minutes, u.credits_used, u.avatar_color, u.ai_provider, u.ai_api_key, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  const { expires_at, ...user } = row;
  return user;
}

// Seed akun demo agar user bisa langsung coba 1 klik selain daftar baru
const demoExists = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@klipkilat.id');
if (!demoExists) {
  const demoId = generateId('usr_');
  db.prepare(
    `INSERT INTO users (id, name, email, password_hash, plan, billing_cycle, credits_minutes, credits_used, avatar_color)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    demoId,
    'Raka Pratama (Demo)',
    'demo@klipkilat.id',
    hashPassword('demo1234'),
    'pro',
    'monthly',
    600,
    42.5,
    '#7C3AED'
  );

  db.prepare(
    `INSERT INTO invoices (id, invoice_number, user_id, plan_id, plan_name, billing_cycle, subtotal_idr, discount_idr, promo_code, total_idr, payment_method, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    generateId('inv_'),
    'INV-KK-2026-0001',
    demoId,
    'pro',
    'Pro',
    'monthly',
    249000,
    49800,
    'KLIP20',
    199200,
    'QRIS (GoPay / OVO / Dana)',
    'paid'
  );
}
