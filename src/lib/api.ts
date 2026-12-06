const API_BASE = (import.meta as any).env?.VITE_API_BASE
  ? String((import.meta as any).env.VITE_API_BASE).replace(/\/+$/, '')
  : '';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const fullUrl = url.startsWith('http') ? url : `${API_BASE}${url}`;
  let res: Response;
  try {
    res = await fetch(fullUrl, {
      credentials: 'include',
      headers: {
        ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(options.headers || {}),
      },
      ...options,
    });
  } catch {
    throw new Error('Tidak dapat terhubung ke server CobaKlip. Pastikan backend Node.js sedang berjalan.');
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    if (!data && res.status === 504) {
      throw new Error(
        'Server melewati batas waktu (504 Timeout). Coba ulangi klik Analisa atau gunakan video berdurasi lebih pendek.'
      );
    }
    if (!data && res.status === 502) {
      throw new Error('Server sedang cold-start atau sibuk (502). Tunggu 3 detik lalu coba lagi.');
    }
    if (!data && res.status === 413) {
      throw new Error('Ukuran file terlalu besar untuk hosting serverless (batas 4,5 MB). Gunakan link YouTube instan.');
    }
    if (!data && (res.status === 404 || res.status === 405)) {
      throw new Error(
        `Server API belum aktif di hosting ini (${res.status}). CobaKlip adalah aplikasi full-stack — pastikan backend aktif.`
      );
    }
    throw new Error(data?.error || `Permintaan gagal (${res.status})`);
  }
  return data as T;
}

export const api = {
  get: <T>(url: string) => request<T>(url, { method: 'GET' }),
  post: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(url: string) => request<T>(url, { method: 'DELETE' }),
};

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatDurationShort(sec: number): string {
  const safe = Math.max(0, Math.round(Number(sec) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} dtk`;
  return `${mins}m ${String(secs).padStart(2, '0')}d`;
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDateId(dateStr: string): string {
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : `${dateStr}Z`);
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateStr;
  }
}
