import { api } from './api';
import type { Project } from '../types';

/**
 * Unggah video dalam potongan kecil (±3 MB).
 * Setiap permintaan lewat proxy Vercel dibatasi 4,5 MB, jadi file besar harus dipecah.
 * Potongan yang gagal karena jaringan dicoba ulang sampai 4 kali.
 */
export async function uploadVideoChunked(
  file: File,
  opts: { title?: string; clipLength?: string; onProgress?: (pct: number) => void; signal?: AbortSignal } = {}
): Promise<{ project: Project }> {
  const start = await api.post<{ uploadId: string; chunkSize: number }>('/api/uploads/start', {
    fileName: file.name,
    size: file.size,
    title: opts.title || file.name.replace(/\.[^.]+$/, ''),
    clipLength: opts.clipLength || 'auto',
  });
  const { uploadId, chunkSize } = start;
  const total = Math.ceil(file.size / chunkSize);
  try {
    for (let i = 0; i < total; i++) {
      if (opts.signal?.aborted) throw new Error('Unggahan dibatalkan.');
      const blob = file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize));
      let attempt = 0;
      // eslint-disable-next-line no-constant-condition
      while (true) {
        try {
          const res = await fetch(`/api/uploads/${uploadId}/chunk?index=${i}`, {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: blob,
            signal: opts.signal,
          });
          if (!res.ok) {
            const data = await res.json().catch(() => null);
            // Kesalahan dari server (bukan jaringan) tidak perlu diulang
            if (res.status < 500) throw Object.assign(new Error(data?.error || `Unggah gagal (${res.status})`), { fatal: true });
            throw new Error(data?.error || `Unggah gagal (${res.status})`);
          }
          break;
        } catch (err: any) {
          attempt++;
          if (err?.fatal || opts.signal?.aborted || attempt >= 4) throw err;
          await new Promise((r) => setTimeout(r, 800 * attempt));
        }
      }
      opts.onProgress?.(Math.round(((i + 1) / total) * 100));
    }
    return await api.post<{ project: Project }>(`/api/uploads/${uploadId}/finish`);
  } catch (err) {
    api.delete(`/api/uploads/${uploadId}`).catch(() => {});
    throw err;
  }
}
