/**
 * Mesin "Momen Sorotan" CobaKlip.
 * Dipakai oleh server (render FFmpeg) DAN Studio (pratinjau) agar keduanya memilih momen yang sama.
 *
 * Dari subtitle, pilih kata-kata paling penting lalu tentukan efek per momen:
 *  - zoom   : punch-in singkat saat kata diucapkan
 *  - card   : kartu kata kunci (latar polos + wajah dalam lingkaran + kata besar)
 *  - bw     : sorotan hitam-putih sesaat
 * Pengguna bisa memaksa kata kunci dengan menulis *kata* di teks subtitle.
 */

const STOPWORDS = new Set(
  `yang dan di ke dari ini itu aku kamu dia kita kami mereka gue gua gw lu lo elo loe saya anda ada adalah akan
  juga atau tapi tetapi karena kalau kalo jika untuk buat bagi pada dengan sama dalam oleh seperti kayak kaya sih
  dong deh kok lah nih tuh ya iya yah ga gak nggak enggak tidak bukan udah sudah belum lagi masih aja saja cuma
  hanya bisa mau pengen ingin harus jadi begitu gitu gini begini terus trus lalu nah oh eh ah hmm um uh apa siapa
  mana kapan kenapa gimana bagaimana banget sangat lebih paling semua setiap satu dua para si sang pun kan tau
  tahu bilang ngomong punya buat bikin an the a of to in is it and or that this you i we they he she was are be
  have has do does so but if just like really very what when how why um yeah okay ok oke
  biasanya sebenarnya sebenernya misalnya intinya pokoknya makanya soalnya kemudian akhirnya emang memang
  kayaknya mungkin pasti cuman doang banyak sedikit orang hal sesuatu seseorang semuanya sendiri juga udahlah
  terhadap tentang antara sebagai setelah sebelum sampai hingga waktu saat ketika selama bahwa agar supaya
  walaupun meskipun tadi nanti sekarang kemarin besok lagian gimana kenapa begitulah gituloh loh kek`
    .split(/\s+/)
    .filter(Boolean)
);

/** Hapus penanda *kata* dan rapikan spasi. */
export function stripEmphasisMarks(text) {
  return String(text || '').replace(/\*([^*\n]{1,40})\*/g, '$1').replace(/\*/g, '');
}

export function normalizeWord(w) {
  return String(w || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function forcedWordsOf(text) {
  const set = new Set();
  for (const m of String(text || '').matchAll(/\*([^*\n]{1,40})\*/g)) {
    for (const part of m[1].split(/\s+/)) {
      const n = normalizeWord(part);
      if (n) set.add(n);
    }
  }
  return set;
}

/** Kata ber-waktu dari satu baris subtitle (pakai timestamp per kata bila ada, jika tidak dibagi rata). */
export function timedWordsOf(sub) {
  const start = Number(sub?.start) || 0;
  const end = Math.max(start + 0.1, Number(sub?.end) || start + 1);
  const clean = stripEmphasisMarks(sub?.text || '');
  if (Array.isArray(sub?.words) && sub.words.length > 0) {
    const out = sub.words
      .map((w) => ({
        word: stripEmphasisMarks(String(w.word || '')).trim(),
        start: Math.max(start, Number(w.start) || start),
        end: Math.min(end, Math.max((Number(w.start) || start) + 0.06, Number(w.end) || end)),
      }))
      .filter((w) => w.word);
    if (out.length > 0) return out;
  }
  const parts = clean.split(/\s+/).filter(Boolean);
  const d = (end - start) / Math.max(1, parts.length);
  return parts.map((word, i) => ({ word, start: start + i * d, end: i === parts.length - 1 ? end : start + (i + 1) * d }));
}

function scoreWord(word, idx, count, nextChar) {
  const n = normalizeWord(word);
  if (!n || n.length < 3 || STOPWORDS.has(n)) return 0;
  let s = Math.min(9, n.length) * 1.4;
  if (/\d/.test(n)) s += 6; // angka: "7 jam", "10 juta"
  if (/^[A-Z0-9]{2,}$/.test(String(word).replace(/[^\p{L}\p{N}]/gu, ''))) s += 4; // ditulis kapital
  if (/[!?]/.test(nextChar || word)) s += 4;
  if (idx === count - 1) s += 2.5; // kata terakhir kalimat biasanya inti
  if (idx === 0) s -= 1.5;
  return s;
}

/** Kata paling penting dalam satu baris (indeks pada timedWordsOf). -1 jika tidak ada yang layak. */
export function keywordIndexOfLine(sub) {
  const words = timedWordsOf(sub);
  const forced = forcedWordsOf(sub?.text);
  let best = -1;
  let bestScore = 0;
  words.forEach((w, i) => {
    const n = normalizeWord(w.word);
    const sc = forced.has(n) ? 100 : scoreWord(w.word, i, words.length, '');
    if (sc > bestScore) {
      bestScore = sc;
      best = i;
    }
  });
  return bestScore >= 6 ? best : -1;
}

const LEVELS = {
  low: { gap: 7, perMin: 6, cards: 1, cardGap: 14 },
  medium: { gap: 4.2, perMin: 11, cards: 2, cardGap: 9 },
  high: { gap: 2.8, perMin: 17, cards: 4, cardGap: 6 },
};

/**
 * Pilih momen sorotan.
 * @param {Array} subtitles baris subtitle {start,end,text,words?} (detik relatif klip)
 * @param {object} opts { duration, level, zoom, cards, bw, skipBefore }
 * @returns {Array<{t:number,end:number,word:string,line:string,score:number,zoom:boolean,card:boolean,bw:boolean,cardEnd?:number}>}
 */
export function pickEmphasisMoments(subtitles, opts = {}) {
  const duration = Math.max(1, Number(opts.duration) || 60);
  const lv = LEVELS[opts.level] || LEVELS.medium;
  const skipBefore = Math.max(0.5, Number(opts.skipBefore) || 0);
  const cands = [];
  for (const sub of Array.isArray(subtitles) ? subtitles : []) {
    const words = timedWordsOf(sub);
    const forced = forcedWordsOf(sub?.text);
    const line = stripEmphasisMarks(sub?.text || '').replace(/\s+/g, ' ').trim();
    words.forEach((w, i) => {
      const n = normalizeWord(w.word);
      const sc = forced.has(n) ? 100 : scoreWord(w.word, i, words.length, '');
      if (sc < 7) return;
      if (w.start < skipBefore || w.start > duration - 0.8) return;
      cands.push({
        t: Math.round(w.start * 100) / 100,
        end: Math.round(Math.min(duration, Math.max(w.end, w.start + 0.5)) * 100) / 100,
        word: w.word.replace(/[^\p{L}\p{N}'-]/gu, ''),
        line,
        lineEnd: Number(sub.end) || w.end,
        score: sc,
      });
    });
  }
  const maxCount = Math.max(1, Math.round((duration / 60) * lv.perMin));
  cands.sort((a, b) => b.score - a.score || a.t - b.t);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= maxCount) break;
    const minGap = c.score >= 100 ? 1.2 : lv.gap;
    if (picked.some((p) => Math.abs(p.t - c.t) < minGap)) continue;
    picked.push(c);
  }
  picked.sort((a, b) => a.t - b.t);

  const moments = picked.map((p) => ({ ...p, zoom: Boolean(opts.zoom), card: false, bw: false }));

  if (opts.cards) {
    const ranked = [...moments].sort((a, b) => b.score - a.score);
    const chosen = [];
    for (const m of ranked) {
      if (chosen.length >= Math.max(1, Math.round(lv.cards * Math.max(1, duration / 45)))) break;
      if (m.t < 2.2 || m.t > duration - 2) continue;
      if (chosen.some((c) => Math.abs(c.t - m.t) < lv.cardGap)) continue;
      chosen.push(m);
    }
    for (const m of chosen) {
      m.card = true;
      m.zoom = false;
      // Kartu tampil sejak kata diucapkan sampai kalimat selesai (1.1–2.2 dtk)
      m.cardEnd = Math.round(Math.min(duration - 0.3, m.t + Math.max(1.1, Math.min(2.2, m.lineEnd - m.t + 0.25))) * 100) / 100;
    }
  }

  if (opts.bw) {
    const pool = moments.filter((m) => !m.card).sort((a, b) => b.score - a.score);
    const want = Math.max(1, Math.round(duration / 40));
    let n = 0;
    for (const m of pool) {
      if (n >= want) break;
      m.bw = true;
      n++;
    }
  }
  return moments;
}

/** Rentang waktu efek per momen (dipakai FFmpeg & pratinjau). */
export function emphasisWindows(moments) {
  const zoom = [];
  const cards = [];
  const bw = [];
  for (const m of moments || []) {
    if (m.card) cards.push({ start: m.t, end: m.cardEnd || m.t + 1.4, word: m.word, line: m.line });
    if (m.zoom) zoom.push({ start: Math.max(0, m.t - 0.04), end: Math.max(m.t + 0.7, Math.min(m.t + 1.6, m.lineEnd + 0.1)) });
    if (m.bw) bw.push({ start: Math.max(0, m.t - 0.1), end: m.t + 1.5 });
  }
  return { zoom, cards, bw };
}

/** Nilai zoom pada waktu t (sama dengan ekspresi FFmpeg). */
export function zoomAt(t, zoomWindows, amount = 0.12) {
  for (const z of zoomWindows || []) {
    if (t >= z.start && t <= z.end) {
      const a = Math.min(1, (t - z.start) / 0.08);
      const b = Math.min(1, (z.end - t) / 0.18);
      return 1 + amount * Math.max(0, Math.min(a, b));
    }
  }
  return 1;
}
