---
title: CobaKlip
emoji: 🎬
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
short_description: AI Video Clipper Studio Bahasa Indonesia (YouTube & MP4 + FFmpeg)
---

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

## Deploy Gratis Tanpa Kartu Kredit di Hugging Face Spaces (Docker)

1. Buat akun gratis di [huggingface.co](https://huggingface.co) (tanpa kartu kredit).
2. Buat Space baru di [huggingface.co/new-space](https://huggingface.co/new-space):
   - **Space name:** `cobaklip`
   - **SDK:** `Docker` → pilih template **Blank**
   - **Hardware:** `CPU basic · 2 vCPU · 16 GB · FREE`
3. Di tab **Settings → Variables and secrets**, tambahkan **New secret**:
   - `RESEND_API_KEY` = API key Resend kamu
   - `RESEND_FROM` = `CobaKlip <no-reply@domainkamu>`
4. Push repo ini ke Space (atau hubungkan via GitHub Actions).

## Menjalankan Secara Lokal

```bash
npm install
npm run build
npm start
# Buka http://localhost:3000
```
