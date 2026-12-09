export interface EmphasisSub {
  start: number;
  end: number;
  text: string;
  words?: { word: string; start: number; end: number }[];
}
export interface EmphasisMoment {
  t: number;
  end: number;
  word: string;
  line: string;
  lineEnd: number;
  score: number;
  zoom: boolean;
  card: boolean;
  bw: boolean;
  cardEnd?: number;
}
export interface EmphasisWindow {
  start: number;
  end: number;
  word?: string;
  line?: string;
}
export function stripEmphasisMarks(text: string): string;
export function normalizeWord(w: string): string;
export function timedWordsOf(sub: EmphasisSub): { word: string; start: number; end: number }[];
export function keywordIndexOfLine(sub: EmphasisSub): number;
export function pickEmphasisMoments(
  subtitles: EmphasisSub[],
  opts?: { duration?: number; level?: 'low' | 'medium' | 'high'; zoom?: boolean; cards?: boolean; bw?: boolean; skipBefore?: number }
): EmphasisMoment[];
export function emphasisWindows(moments: EmphasisMoment[]): {
  zoom: EmphasisWindow[];
  cards: EmphasisWindow[];
  bw: EmphasisWindow[];
};
export function zoomAt(t: number, zoomWindows: EmphasisWindow[], amount?: number): number;
