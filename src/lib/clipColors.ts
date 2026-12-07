/**
 * Warna klip: setiap potongan dalam satu proyek punya warna tetap (berdasarkan urutan),
 * dipakai di landing, daftar klip Studio, dan penanda timeline.
 */
export const CLIP_COLORS = [
  { name: 'pink', hex: '#FF5C9A' },
  { name: 'mint', hex: '#35E0A8' },
  { name: 'orchid', hex: '#E08BFF' },
  { name: 'amber', hex: '#FFB547' },
  { name: 'coral', hex: '#FF8A5C' },
  { name: 'lime', hex: '#B5E655' },
] as const;

export function clipColor(index: number) {
  return CLIP_COLORS[((index % CLIP_COLORS.length) + CLIP_COLORS.length) % CLIP_COLORS.length];
}
