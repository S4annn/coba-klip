---
title: CobaKlip
emoji: 🎬
colorFrom: gray
colorTo: gray
sdk: docker
app_port: 3000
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
- **Momen Sorotan (otomatis, ala editan CapCut manual)**:
  - **Zoom di kata kunci**: punch-in cepat tepat saat kata penting diucapkan.
  - **Kartu kata kunci**: latar polos terang/gelap + wajah pembicara dalam lingkaran + kata besar, dengan kilat transisi.
  - **Hitam-putih sesaat** di momen paling dramatis. Frekuensi bisa diatur (Jarang / Sedang / Sering).
  - Kata kunci dipilih otomatis dari subtitle; tulis `*kata*` di subtitle untuk memilih sendiri.
- **Gaya subtitle baru**: `Kata Kunci` (konteks kecil + kata besar), `Pop 1 Kata`, `Sinematik`, plus pilihan font (Poppins, Anton, Bebas Neue — OFL, ikut di `public/fonts`).
- **Filter warna baru**: `Teal`, `Moody`, `Hangat`, `Film`, dan efek **butiran film**.
- **Gaya cepat baru**: Sinematik kata kunci, Explainer edukasi, Pop 1 kata, Film / mood.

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

## Konfigurasi produksi (wajib agar benar-benar siap dipakai orang lain)

| Variabel | Fungsi |
|---|---|
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | **Wajib di Vercel.** Tanpa ini database ada di `/tmp` dan akun pengguna hilang setiap cold start. Turso gratis. |
| `RESEND_API_KEY` + `RESEND_FROM` (atau `SMTP_*`) | Wajib. Tanpa email nyata, server production menolak kirim OTP. |
| `APP_URL` | URL publik, contoh `https://coba-klip.vercel.app` (untuk redirect pembayaran). |
| `CORS_ORIGINS` | Daftar origin lain yang boleh memanggil API (dipisah koma). Kosongkan jika frontend & API satu domain. |
| `MIDTRANS_SERVER_KEY` | Mengaktifkan pembayaran (QRIS, VA, kartu). Tanpa ini checkout berbayar dimatikan. |
| `MIDTRANS_IS_PRODUCTION=1` | Pakai transaksi asli (default: sandbox). |
| `PROMO_CODES` | Kode promo rahasia, contoh `LAUNCH50:50,TEMAN10:10`. Jangan tulis kode rahasia di repo publik. |
| `GROQ_API_KEY` | **Disarankan.** Key gratis dari console.groq.com. Dipakai untuk mendengarkan audio klip (Whisper) sehingga subtitle sama persis dengan ucapan dan pas per kata. Tanpa ini, subtitle memakai caption YouTube yang bisa meleset. |
| `GEMINI_API_KEY` | Key AI default server untuk pemilihan momen (opsional, user bisa isi sendiri). |
| `RENDER_CONCURRENCY` | Jumlah render FFmpeg paralel. Default otomatis dari jumlah CPU & RAM (1–3). |
| `FFMPEG_THREADS` | Opsional. Kosongkan agar FFmpeg memakai semua inti CPU. |
| `YTDLP_PROXY` | Opsional. Proxy untuk yt-dlp (mis. `socks5://warp:1080`) bila IP server diblokir YouTube. |
| `GEMINI_RELAY_SECRET` | Opsional, isi sama di Vercel & VPS agar relay Gemini tidak bisa dipakai orang lain. |

Webhook Midtrans: Dashboard Midtrans → Settings → Payment → Notification URL = `https://DOMAIN/api/billing/midtrans/notify`.
