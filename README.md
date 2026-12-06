# CobaKlip — AI Video Clipper Studio (Bahasa Indonesia)

Platform web **AI Video Clipper** full-stack dengan database SQLite nyata, verifikasi pendaftaran email 6-digit OTP, reset kata sandi via email, Studio Pro Editor + Pencarian Transkrip + Caption AI, rendering MP4 nyata via **FFmpeg**, serta sistem paket harga, kredit menit, checkout (QRIS/VA/Kartu), dan invoice resmi.

## Fitur Utama

- **Autentikasi Nyata dengan Verifikasi OTP Email**:
  - Daftar akun wajib memverifikasi **6 digit kode OTP** yang dikirim ke email (berlaku 10 menit, batas 5 percobaan, jeda kirim ulang 60 detik).
  - Fitur **Lupa Kata Sandi** via kode OTP email.
  - Manajemen sesi & tombol **Keluar** / **Keluar Semua Perangkat**.
- **Impor Video Instan**:
  - Tempel tautan YouTube berdurasi panjang (termasuk livestream 4 jam) tanpa mengunduh penuh terlebih dahulu — metadata, heatmap Most-Replayed, dan transkrip penuh langsung tersedia.
  - Upload video lokal (`.mp4`, `.mov`, `.webm`, `.mkv` hingga 500MB).
- **Analisa Momen Cerdas & AI Director**:
  - Pilihan fokus (`Otomatis`, `Lucu`, `Informatif`, `Opini`) & target durasi (`Auto`, `<30d`, `30–60d`, `60–90d`, `90–180d`).
  - Skor analisa lengkap: **Hook**, **Retensi**, dan **Shareability**.
  - Mendukung Google Gemini (AI Studio & Vertex AI `AQ.`), Groq, dan OpenAI.
- **CobaKlip Studio Pro (`/studio/:projectId`)**:
  - Rasio `9:16`, `4:5`, `1:1`, `4:3`, `16:9` dengan mode `Blur BG Penuh`, `Crop Tengah/Kiri/Kanan`, dan `Split 2 Pembicara`.
  - **Color Grading Preset** (`Natural`, `Crisp`, `Vivid`, `Cinema`, `B&W`), **Kecepatan** (`0.9x`–`1.25x`), **Mirror/Flip**, **Fade In/Out**, **Voice Boost**, **Dynamic Zoom**, dan **@handle kreator**.
  - **Editor Subtitle** dengan kontrol ukuran, posisi, warna sorotan, **Rapikan AI**, serta **Unduh `.SRT`**.
  - **Tab Transkrip Penuh** (cari kata → potong jadi klip 1 klik) & **Tab Posting** (Caption + Hashtag AI).

## Konfigurasi Email OTP Nyata (`.env`)

Salin `.env.example` menjadi `.env`, lalu isi salah satu opsi:

### Opsi 1 — Gmail (Paling Mudah)
1. Aktifkan *2-Step Verification* di akun Google kamu, lalu buat **App Password** di https://myaccount.google.com/apppasswords.
2. Isi di `.env`:
```env
SMTP_USER=emailkamu@gmail.com
SMTP_PASS=xxxx xxxx xxxx xxxx
SMTP_FROM="CobaKlip <emailkamu@gmail.com>"
```

### Opsi 2 — Resend API (Gratis 3.000 email/bulan)
```env
RESEND_API_KEY=re_xxxxxxxxx
SMTP_FROM="CobaKlip <no-reply@domainkamu.com>"
```

> Jika `.env` belum diisi, CobaKlip otomatis memakai **Ethereal Real SMTP Test Inbox** dan menampilkan tautan *Buka Email Verifikasi* langsung di halaman pendaftaran untuk keperluan pengujian.

## Menjalankan Secara Lokal

```bash
npm install
npm run build
npm start
# Buka http://localhost:3000
```

## Deploy Online (Full-Stack)

Karena CobaKlip menjalankan backend **Node.js + SQLite + FFmpeg + yt-dlp**, jangan deploy ke static hosting (seperti GitHub Pages / Vercel static saja). Gunakan platform yang mendukung **`Dockerfile`** seperti **Railway**, **Render**, atau **Fly.io** — cukup hubungkan repo GitHub ini dan atur environment variables (`SMTP_USER`, `SMTP_PASS`, atau `RESEND_API_KEY`).
