import type { SubtitleLine, SubtitleWord } from '../types';

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Geser satu baris subtitle (beserta words[]) sebanyak `delta` detik lalu jepit ke [0..maxDur]. */
export function shiftSubtitleLine(line: SubtitleLine, delta: number, maxDur: number): SubtitleLine {
  const start = Math.max(0, r3(line.start + delta));
  const end = Math.min(maxDur, r3(line.end + delta));
  const words = Array.isArray(line.words)
    ? line.words
        .map((w) => ({ ...w, start: r3(w.start + delta), end: r3(w.end + delta) }))
        .filter((w) => w.end > start && w.start < end)
        .map((w) => ({ ...w, start: Math.max(start, w.start), end: Math.min(end, w.end) }))
    : undefined;
  return { ...line, start, end, words: words && words.length > 0 ? words : undefined };
}

/** Ubah start/end satu baris dan regangkan words[] secara proporsional supaya karaoke tetap di dalam baris. */
export function retimeSubtitleLine(line: SubtitleLine, nextStart: number, nextEnd: number): SubtitleLine {
  const oldS = line.start;
  const oldDur = Math.max(0.01, line.end - line.start);
  const newDur = Math.max(0.05, nextEnd - nextStart);
  const map = (t: number) => r3(nextStart + ((t - oldS) / oldDur) * newDur);
  const words = Array.isArray(line.words)
    ? line.words.map((w) => ({ ...w, start: map(w.start), end: map(w.end) }))
    : undefined;
  return { ...line, start: nextStart, end: nextEnd, words };
}

/** Ganti teks baris; words[] dipertahankan/dibagi ulang agar sorotan karaoke = teks yang tampil. */
export function retextSubtitleLine(line: SubtitleLine, nextText: string): SubtitleLine {
  const newWords = nextText.trim().split(/\s+/).filter(Boolean);
  const old = Array.isArray(line.words) ? line.words : [];
  if (old.length === 0 || newWords.length === 0) return { ...line, text: nextText, words: undefined };
  if (old.length === newWords.length) {
    return { ...line, text: nextText, words: old.map((w, i) => ({ ...w, word: newWords[i] })) };
  }
  const spanS = Math.max(line.start, old[0].start);
  const spanE = Math.min(line.end, Math.max(spanS + 0.1, old[old.length - 1].end));
  const weights = newWords.map((w) => Math.max(2, w.replace(/[^\p{L}\p{N}]/gu, '').length + 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let cursor = spanS;
  const words: SubtitleWord[] = newWords.map((w, i) => {
    const ws = r3(cursor);
    cursor += ((spanE - spanS) * weights[i]) / total;
    return { word: w, start: ws, end: i === newWords.length - 1 ? r3(spanE) : r3(cursor) };
  });
  return { ...line, text: nextText, words };
}
