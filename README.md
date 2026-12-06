# CobaKlip — AI Video Clipper Studio (Bahasa Indonesia)

Platform web **AI Video Clipper** full-stack dengan database SQLite nyata, autentikasi sesi, manajemen proyek video, Studio Pro Editor + Pencarian Transkrip + Caption AI, rendering MP4 nyata via **FFmpeg**, serta sistem paket harga, kredit menit, checkout (QRIS/VA/Kartu), dan invoice resmi.

## Fitur Utama

- **Impor Video Instan**:
  - Tempel tautan YouTube berdurasi panjang (termasuk livestream 4 jam) tanpa mengunduh penuh terlebih dahulu — metadata, heatmap Most-Replayed, dan transkrip penuh langsung tersedia.
  - Upload video lokal (`.mp4`, `.mov`, `.webm`, `.mkv` hingga 500MB).
  - Buat video sampel otomatis 1 klik via FFmpeg.
- **Analisa Momen Cerdas & AI Director**:
  - Pilihan fokus (`Otomatis`, `Lucu`, `Informatif`, `Opini`) & target durasi (`Auto`, `<30d`, `30–60d`, `60–90d`, `90–180d`).
  - Skor analisa lengkap: **Hook**, **Retensi**, dan **Shareability**.
  - Mendukung Google Gemini (AI Studio & Vertex AI `AQ.`), Groq, dan OpenAI.
- **CobaKlip Studio Pro (`/studio/:projectId`)**:
  - Live Video Preview rasio `9:16`, `4:5`, `1:1`, `4:3`, `16:9` dengan mode `Blur BG Penuh`, `Crop Tengah/Kiri/Kanan`, dan `Split 2 Pembicara`.
  - **Color Grading Preset** (`Natural`, `Vivid`, `Cinema`, `Crisp`, `B&W`), **Kecepatan** (`0.9x`–`1.25x`), **Mirror / Flip**, **Fade In/Out**, **Voice Boost**, **Dynamic Zoom**, dan **@handle kreator**.
  - **Editor Subtitle** dengan kontrol ukuran, posisi, warna sorotan, **Rapikan AI**, serta **Unduh `.SRT`**.
  - **Tab Transkrip Penuh**: Cari kata apa saja di seluruh video, lompat ke detik itu, dan buat klip baru 1 klik.
  - **Tab Posting**: Generate caption + hashtag TikTok/Reels/Shorts otomatis dengan AI + tombol salin 1 klik.
  - Duplikat klip 1 klik, keyboard shortcuts (`Space`, `←/→`, `Ctrl+S`), dan export MP4 slice-only via FFmpeg.
- **Pricing, Checkout, Kredit, & Invoice**:
  - 4 Paket: **Gratis** (30 menit), **Kreator** (180 menit), **Pro** (600 menit), **Agensi** (2.000 menit).
  - Kode promo aktif: `COBA20`, `KLIP20`, `KREATOR15`, `LAUNCH50`.

## Cara Menjalankan

```bash
npm run build
npm start
```
