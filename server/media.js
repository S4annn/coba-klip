import { spawn, execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, SUBS_DIR } from './db.js';
import {
  emphasisWindows,
  keywordIndexOfLine,
  normalizeWord,
  pickEmphasisMoments,
  stripEmphasisMarks,
  timedWordsOf,
} from '../shared/emphasis.js';

// Font subtitle (Poppins, Anton, Bebas Neue — lisensi OFL) ikut repo agar hasil render sama di semua server.
export const FONTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/fonts');

function resolveBinary(name) {
  const wingetBase = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(wingetBase)) {
    try {
      const pkgs = fs.readdirSync(wingetBase).filter((d) => d.toLowerCase().includes('ffmpeg'));
      for (const pkg of pkgs) {
        const pkgDir = path.join(wingetBase, pkg);
        const subdirs = fs.readdirSync(pkgDir);
        for (const sub of subdirs) {
          const candidate = path.join(pkgDir, sub, 'bin', `${name}.exe`);
          if (fs.existsSync(candidate)) {
            return candidate;
          }
        }
      }
    } catch {
      // fallback to PATH
    }
  }
  return name;
}

export const FFMPEG_BIN = resolveBinary('ffmpeg');
export const FFPROBE_BIN = resolveBinary('ffprobe');

// Auto-Relay Gemini API lewat Vercel (US/SG) jika VPS berada di region geo-blocked oleh Google (mis. Hong Kong)
const GEMINI_DIRECT_ORIGIN = 'https://generativelanguage.googleapis.com';
const GEMINI_RELAY_BASE = String(
  process.env.GEMINI_API_BASE || (process.env.VERCEL ? '' : 'https://coba-klip.vercel.app/api/_gemini')
)
  .trim()
  .replace(/\/+$/, '');
let preferGeminiRelay = Boolean(process.env.GEMINI_API_BASE);

async function fetchGeminiUrl(fullUrl, init) {
  if (!fullUrl.startsWith(GEMINI_DIRECT_ORIGIN) || !GEMINI_RELAY_BASE) {
    return fetch(fullUrl, init);
  }
  const relayUrl = `${GEMINI_RELAY_BASE}${fullUrl.slice(GEMINI_DIRECT_ORIGIN.length)}`;
  const relaySecret = String(process.env.GEMINI_RELAY_SECRET || '').trim();
  const relayInit = relaySecret
    ? { ...init, headers: { ...(init?.headers || {}), 'x-relay-secret': relaySecret } }
    : init;
  if (preferGeminiRelay) {
    return fetch(relayUrl, relayInit);
  }
  const resp = await fetch(fullUrl, init);
  if (resp.status === 400) {
    const bodyTxt = await resp.clone().text().catch(() => '');
    if (/location is not supported/i.test(bodyTxt)) {
      preferGeminiRelay = true;
      console.warn('[CobaKlip] Region VPS diblokir Gemini API -> otomatis relay lewat Vercel!');
      return fetch(relayUrl, relayInit);
    }
  }
  return resp;
}

function runProcess(bin, args, { timeoutMs = 300000, onStdout = null } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Proses ${path.basename(bin)} melewati batas waktu.`));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      const txt = chunk.toString();
      if (onStdout) {
        try { onStdout(txt); } catch { /* abaikan */ }
        if (stdout.length < 20000) stdout += txt;
      } else {
        stdout += txt;
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const errLines = stderr
          .split(/\r?\n/)
          .filter((ln) => /error|invalid|no space|denied|failed|unable|cannot|moov/i.test(ln))
          .slice(-6)
          .join(' | ');
        reject(new Error(errLines || stderr.slice(-700) || `Proses gagal dengan kode ${code}`));
      }
    });
  });
}

export function extractYoutubeId(url) {
  const str = String(url || '').trim();
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/live\/([a-zA-Z0-9_-]{11})/,
  ];
  for (const re of patterns) {
    const m = str.match(re);
    if (m) return m[1];
  }
  return null;
}

function detectYtDlpRunner() {
  return new Promise((resolve) => {
    execFile('python', ['-m', 'yt_dlp', '--version'], { windowsHide: true }, (pyErr) => {
      if (!pyErr) {
        return resolve({ bin: 'python', prefixArgs: ['-m', 'yt_dlp'] });
      }
      execFile('yt-dlp', ['--version'], { windowsHide: true }, (binErr) => {
        if (!binErr) {
          return resolve({ bin: 'yt-dlp', prefixArgs: [] });
        }
        resolve(null);
      });
    });
  });
}

// ======================= STRICT NON-OVERLAPPING TRANSCRIPT ENGINE =======================

const REACTION_TAG_RE = /\[(tawa|tertawa|laughter|laughing|applause|tepuk tangan|sorak|cheers)\]/i;

/**
 * Normalisasi ketat anti-tumpang-tindih (CRITICAL untuk rolling caption YouTube json3 & vtt!):
 * Memastikan setiap cue terurut, tidak ada start/end bertumpuk, tidak ada duplikasi kata rolling.
 */
export function normalizeTimelineCues(rawCues) {
  if (!Array.isArray(rawCues) || rawCues.length === 0) return [];
  const sorted = rawCues
    .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && (c.text?.trim() || c.hasReaction))
    .map((c) => ({
      ...c,
      start: Math.max(0, Math.round(c.start * 100) / 100),
      end: Math.max(c.start + 0.1, Math.round(c.end * 100) / 100),
      text: String(c.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // Gabungkan cue dengan waktu mulai identik (selisih < 0.15s) agar tidak pernah bertumpuk!
  const deduped = [];
  for (const cue of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev && Math.abs(cue.start - prev.start) < 0.15) {
      if (cue.text && !prev.text.toLowerCase().includes(cue.text.toLowerCase())) {
        prev.text = `${prev.text} ${cue.text}`.trim();
        // Sinkronkan juga words[] saat teks digabung agar karaoke tidak pernah mismatch dengan teks!
        if (Array.isArray(prev.words) && Array.isArray(cue.words) && prev.words.length > 0 && cue.words.length > 0) {
          prev.words = [...prev.words, ...cue.words].sort((a, b) => a.start - b.start);
        } else {
          delete prev.words;
        }
      }
      prev.end = Math.max(prev.end, cue.end);
      prev.hasReaction = Boolean(prev.hasReaction || cue.hasReaction);
    } else if (prev && cue.text && prev.text.toLowerCase() === cue.text.toLowerCase() && cue.start < prev.end + 0.5) {
      prev.end = Math.max(prev.end, cue.end);
    } else {
      deduped.push({ ...cue, words: Array.isArray(cue.words) ? cue.words.map((w) => ({ ...w })) : undefined });
    }
  }

  const clampWordsToCue = (cueObj) => {
    if (!Array.isArray(cueObj.words) || cueObj.words.length === 0) return cueObj;
    const clamped = cueObj.words
      .map((w) => {
        const ws = Math.max(cueObj.start, Math.min(cueObj.end - 0.04, Math.round(Number(w.start) * 100) / 100));
        const we = Math.max(ws + 0.04, Math.min(cueObj.end, Math.round(Number(w.end) * 100) / 100));
        return { word: String(w.word || '').trim(), start: ws, end: we };
      })
      .filter((w) => w.word && w.start < cueObj.end);
    return { ...cueObj, words: clamped.length > 0 ? clamped : undefined };
  };

  // Potong end setiap cue tepat sebelum cue berikutnya mulai (ZERO overlap!)
  const clean = [];
  for (let i = 0; i < deduped.length; i++) {
    const cur = { ...deduped[i] };
    const next = deduped[i + 1];
    if (next) {
      const maxEnd = Math.round((next.start - 0.04) * 100) / 100;
      if (cur.end > maxEnd) {
        cur.end = Math.max(cur.start + 0.2, maxEnd);
      }
    }
    // Pastikan durasi tiap baris wajar (maks 4.5 detik)
    if (cur.end - cur.start > 4.5) {
      cur.end = Math.round((cur.start + 4.5) * 100) / 100;
    }
    if (cur.end > cur.start + 0.08) {
      clean.push(
        clampWordsToCue({
          ...cur,
          start: Math.round(cur.start * 100) / 100,
          end: Math.round(cur.end * 100) / 100,
        })
      );
    }
  }

  // Final pass monotonic guard (ikut potong words[] agar selalu sinkron dengan end baris!)
  for (let i = 1; i < clean.length; i++) {
    if (clean[i].start < clean[i - 1].end) {
      clean[i - 1].end = Math.max(clean[i - 1].start + 0.1, clean[i].start);
      clean[i - 1] = clampWordsToCue(clean[i - 1]);
    }
  }
  return clean;
}

export function parseJson3Captions(json3Data) {
  const cues = [];
  const events = json3Data?.events || [];
  for (const ev of events) {
    if (!Array.isArray(ev.segs) || typeof ev.tStartMs !== 'number') continue;

    // Gunakan timestamp tOffsetMs per-kata dari YouTube json3 & PERTAHANKAN words[] agar karaoke & sync presisi ±50ms!
    const timedTokens = [];
    for (const seg of ev.segs) {
      const rawSeg = String(seg.utf8 || '');
      const hasReaction = REACTION_TAG_RE.test(rawSeg);
      const cleaned = rawSeg
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\r?\n/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned && !hasReaction) continue;
      const offsetMs = typeof seg.tOffsetMs === 'number' ? seg.tOffsetMs : 0;
      const tSec = (ev.tStartMs + offsetMs) / 1000;
      const words = cleaned ? cleaned.split(' ').filter(Boolean) : [];
      if (words.length === 0 && hasReaction) {
        timedTokens.push({ t: tSec, word: '', hasReaction: true });
      } else {
        for (const w of words) {
          timedTokens.push({ t: tSec, word: w, hasReaction });
        }
      }
    }

    if (timedTokens.length === 0) continue;
    const evEnd = (ev.tStartMs + (ev.dDurationMs || 2400)) / 1000;

    // Caption manual (atau segmen ASR panjang) memberi satu timestamp untuk banyak kata.
    // Sebar kata-kata itu secara proporsional panjang hurufnya sampai timestamp berikutnya,
    // supaya karaoke & potongan 3-4 kata muncul tepat saat diucapkan, bukan bersamaan.
    {
      let gi = 0;
      while (gi < timedTokens.length) {
        let gj = gi;
        while (gj + 1 < timedTokens.length && Math.abs(timedTokens[gj + 1].t - timedTokens[gi].t) < 0.001) gj++;
        const words = timedTokens.slice(gi, gj + 1).filter((tk) => tk.word);
        if (words.length > 1) {
          const nextT = gj + 1 < timedTokens.length ? timedTokens[gj + 1].t : evEnd;
          const span = Math.max(0.2 * words.length, Math.min(nextT, evEnd) - timedTokens[gi].t);
          const totalChars = words.reduce((a, tk) => a + Math.max(2, tk.word.length), 0);
          let acc = timedTokens[gi].t;
          for (const tk of words) {
            tk.t = acc;
            acc += (span * Math.max(2, tk.word.length)) / totalChars;
          }
        }
        gi = gj + 1;
      }
    }

    // Hitung start/end per kata secara ketat (hindari teks menggantung di jeda diam!)
    const wordObjs = [];
    for (let i = 0; i < timedTokens.length; i++) {
      const tk = timedTokens[i];
      if (!tk.word) continue;
      const nextTk = timedTokens[i + 1];
      const estWordDur = Math.max(0.22, Math.min(0.85, tk.word.length * 0.085));
      const rawEnd = nextTk && nextTk.t > tk.t + 0.04 ? Math.min(nextTk.t, tk.t + estWordDur + 0.25) : Math.min(evEnd, tk.t + estWordDur + 0.25);
      wordObjs.push({
        word: tk.word,
        start: Math.round(tk.t * 100) / 100,
        end: Math.round(Math.max(tk.t + 0.08, rawEnd) * 100) / 100,
        hasReaction: tk.hasReaction,
      });
    }

    if (wordObjs.length === 0) {
      if (timedTokens.some((tk) => tk.hasReaction)) {
        cues.push({ start: timedTokens[0].t, end: Math.max(timedTokens[0].t + 0.6, evEnd), text: '', hasReaction: true });
      }
      continue;
    }

    // Kelompokkan kata secara alami berdasarkan jeda napas (>0.42d), tanda akhir kalimat ([.!?]), atau maks 4 kata!
    let bucket = [];
    const flushBucket = () => {
      if (bucket.length === 0) return;
      const text = bucket.map((w) => w.word).join(' ').trim();
      // Buang sampah ASR YouTube seperti "wak wak wak wak" (kata berulang identik >= 3x)
      const lowerWords = bucket.map((w) => w.word.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean);
      const isAsrNoise =
        lowerWords.length >= 3 &&
        lowerWords.every((w) => w === lowerWords[0] && w.length <= 3);
      if (text && !isAsrNoise) {
        cues.push({
          start: bucket[0].start,
          end: Math.max(bucket[0].start + 0.25, bucket[bucket.length - 1].end),
          text,
          words: bucket.map((w) => ({ word: w.word, start: w.start, end: w.end })),
          hasReaction: bucket.some((w) => w.hasReaction),
        });
      }
      bucket = [];
    };

    for (let i = 0; i < wordObjs.length; i++) {
      const cur = wordObjs[i];
      const prev = bucket[bucket.length - 1];
      const gap = prev ? cur.start - prev.end : 0;
      if (bucket.length >= 4 || (bucket.length >= 1 && gap > 0.42)) {
        flushBucket();
      }
      bucket.push(cur);
      if (bucket.length >= 2 && /[.!?]$/.test(cur.word)) {
        flushBucket();
      }
    }
    flushBucket();
  }
  return normalizeTimelineCues(cues);
}

function parseVttTime(str) {
  const parts = str.trim().split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
}

function parseVttCaptions(vttText) {
  const lines = String(vttText || '').split(/\r?\n/);
  const cues = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (line.includes('-->')) {
      const [sPart, ePart] = line.split('-->');
      const start = parseVttTime(sPart.split(' ')[0]);
      const end = parseVttTime(ePart.trim().split(' ')[0]);
      const textLines = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '') {
        textLines.push(lines[i].trim());
        i++;
      }
      const raw = textLines.join(' ').replace(/<[^>]+>/g, '');
      const hasReaction = REACTION_TAG_RE.test(raw);
      const text = raw
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if ((text || hasReaction) && end > start) {
        cues.push({ start, end, text, hasReaction });
      }
    }
    i++;
  }
  return normalizeTimelineCues(cues);
}

/**
 * Urutkan trek caption: utamakan bahasa ASLI video (bukan terjemahan mesin YouTube).
 * Terjemahan otomatis (URL berisi tlang=) membuat teks subtitle berbeda dari yang diucapkan.
 */
export function rankCaptionTracks(info) {
  const baseLang = String(info?.language || '').toLowerCase().split('-')[0];
  const out = [];
  const push = (pool, isAuto) => {
    if (!pool) return;
    for (const [lang, tracks] of Object.entries(pool)) {
      if (!Array.isArray(tracks) || /live_chat/i.test(lang)) continue;
      const lc = lang.toLowerCase();
      const json3 = tracks.find((t) => t.ext === 'json3' && t.url);
      const vtt = tracks.find((t) => t.ext === 'vtt' && t.url);
      const anyUrl = (json3 || vtt)?.url || '';
      const translated = /[?&]tlang=/.test(anyUrl);
      if (isAuto && translated && !lc.endsWith('-orig')) continue; // terjemahan mesin: lewati
      const base = lc.replace(/-orig$/, '').split('-')[0];
      let score = 50;
      if (baseLang && base === baseLang) score -= 30;
      if (lc.endsWith('-orig')) score -= 20;
      if (!isAuto) score -= 25; // subtitle buatan manusia lebih akurat teksnya
      if (base === 'id' || base === 'in') score -= 4;
      else if (base === 'en') score -= 2;
      if (translated) score += 40;
      out.push({ lang, json3, vtt, score });
    }
  };
  push(info?.subtitles, false);
  push(info?.automatic_captions, true);
  return out.sort((a, b) => a.score - b.score);
}

async function fetchTranscriptFromYtDlpInfo(info) {
  for (const tr of rankCaptionTracks(info).slice(0, 6)) {
    if (tr.json3) {
      try {
        const resp = await fetch(tr.json3.url, { signal: AbortSignal.timeout(9000) });
        if (resp.ok) {
          const parsed = parseJson3Captions(await resp.json());
          if (parsed.length > 0) return parsed;
        }
      } catch {
        // continue
      }
    }
    if (tr.vtt) {
      try {
        const resp = await fetch(tr.vtt.url, { signal: AbortSignal.timeout(9000) });
        if (resp.ok) {
          const parsed = parseVttCaptions(await resp.text());
          if (parsed.length > 0) return parsed;
        }
      } catch {
        // continue
      }
    }
  }
  return [];
}

async function fetchYoutubeViaInnerTube(videoId) {
  let title = '';
  let channelName = '';
  let description = '';
  let tags = [];
  let ytCategory = '';
  let durationSec = 0;
  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let transcript = [];
  let heatmap = [];
  let chapters = [];

  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const androidUa = 'com.google.android.youtube/20.10.38 (Linux; U; Android 14)';

  // Jalankan Player (ANDROID), Heatmap (/next), dan oEmbed SECARA PARALEL dengan timeout ketat 4.5s
  // agar tidak pernah menyebabkan 504 timeout di Vercel jika IP cloud diblokir YouTube!
  const [playerRes, nextRes, oembedRes] = await Promise.allSettled([
    fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': androidUa,
        Origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38', hl: 'id', gl: 'ID' } },
        videoId,
      }),
      signal: AbortSignal.timeout(4500),
    }).then((r) => (r.ok ? r.json() : null)),

    fetch('https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20250501.00.00', hl: 'id', gl: 'ID' } },
        videoId,
      }),
      signal: AbortSignal.timeout(4500),
    }).then((r) => (r.ok ? r.text() : '')),

    fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`, {
      signal: AbortSignal.timeout(4500),
    }).then((r) => (r.ok ? r.json() : null)),
  ]);

  if (oembedRes.status === 'fulfilled' && oembedRes.value) {
    if (oembedRes.value.title) title = oembedRes.value.title;
    if (oembedRes.value.author_name) channelName = oembedRes.value.author_name;
    if (oembedRes.value.thumbnail_url) thumbnailUrl = oembedRes.value.thumbnail_url;
  }

  if (playerRes.status === 'fulfilled' && playerRes.value) {
    const data = playerRes.value;
    const vd = data?.videoDetails;
    if (vd?.title) title = vd.title;
    if (vd?.author) channelName = vd.author;
    if (vd?.shortDescription) description = String(vd.shortDescription).slice(0, 1200);
    if (Array.isArray(vd?.keywords)) tags = vd.keywords.slice(0, 16);
    if (data?.microformat?.playerMicroformatRenderer?.category) {
      ytCategory = data.microformat.playerMicroformatRenderer.category;
    }
    const parsedDur = Number(vd?.lengthSeconds || 0);
    if (parsedDur > 5) durationSec = parsedDur;
    const thumbs = vd?.thumbnail?.thumbnails;
    if (Array.isArray(thumbs) && thumbs.length > 0) {
      thumbnailUrl = thumbs[thumbs.length - 1].url || thumbnailUrl;
    }

    const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (tracks.length > 0) {
      // Trek di playerCaptionsTracklist selalu trek asli (bukan terjemahan). Utamakan buatan manusia,
      // lalu ASR; bahasa Indonesia/Inggris didahulukan bila ada beberapa.
      const langRank = (code) => {
        const b = String(code || '').toLowerCase().split('-')[0];
        return b === 'id' || b === 'in' ? 0 : b === 'en' ? 1 : 2;
      };
      const sorted = [...tracks].sort((a, b) => {
        const ka = (a.kind === 'asr' ? 10 : 0) + langRank(a.languageCode);
        const kb = (b.kind === 'asr' ? 10 : 0) + langRank(b.languageCode);
        return ka - kb;
      });
      for (const tr of sorted.slice(0, 2)) {
        if (!tr?.baseUrl) continue;
        const json3Url = tr.baseUrl.includes('fmt=')
          ? tr.baseUrl.replace(/fmt=[^&]+/, 'fmt=json3')
          : `${tr.baseUrl}&fmt=json3`;
        try {
          const cResp = await fetch(json3Url, {
            headers: { 'User-Agent': androidUa },
            signal: AbortSignal.timeout(4500),
          });
          if (cResp.ok) {
            const parsed = parseJson3Captions(await cResp.json());
            if (parsed.length > 0) {
              transcript = parsed;
              break;
            }
          }
        } catch {
          // lanjut track berikutnya
        }
      }
    }
  }

  if (nextRes.status === 'fulfilled' && nextRes.value) {
    const nextText = nextRes.value;
    const heatMatches = [
      ...nextText.matchAll(/"startMillis":"?(\d+)"?,"durationMillis":"?(\d+)"?,"intensityScoreNormalized":([\d.]+)/g),
    ];
    if (heatMatches.length > 0) {
      heatmap = heatMatches.map((m) => {
        const s = Number(m[1]) / 1000;
        const d = Number(m[2]) / 1000;
        return { start_time: s, end_time: s + d, value: Number(m[3]) };
      });
    }
    const chMatches = [
      ...nextText.matchAll(/"chapterRenderer":\{"title":\{"simpleText":"([^"]{2,90})"\},"timeRangeStartMillis":(\d+)/g),
    ];
    if (chMatches.length > 0) {
      chapters = chMatches.map((m, i) => ({
        title: m[1],
        start_time: Number(m[2]) / 1000,
        end_time:
          i + 1 < chMatches.length ? Number(chMatches[i + 1][2]) / 1000 : durationSec || Number(m[2]) / 1000 + 60,
      }));
    }
  }

  return { title, channelName, description, tags, ytCategory, durationSec, thumbnailUrl, transcript, heatmap, chapters };
}

export async function inspectYoutubeInstant(url) {
  const videoId = extractYoutubeId(url);
  if (!videoId) {
    throw new Error('Link YouTube tidak valid. Contoh: https://www.youtube.com/watch?v=... atau https://youtu.be/...');
  }
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const defaultThumb = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const runner = process.env.VERCEL ? null : await detectYtDlpRunner();
  if (runner) {
    try {
      const { stdout } = await runProcess(
        runner.bin,
        [
          ...runner.prefixArgs,
          '--no-playlist',
          '--no-warnings',
          '--skip-download',
          '--dump-single-json',
          ...ytdlpBaseArgs(),
          canonicalUrl,
        ],
        { timeoutMs: 30000 }
      );
      const info = JSON.parse(stdout);
      const transcript = await fetchTranscriptFromYtDlpInfo(info);
      const chapters = Array.isArray(info.chapters) ? info.chapters : [];
      const heatmap = Array.isArray(info.heatmap) ? info.heatmap : [];

      return {
        videoId,
        canonicalUrl,
        title: info.title || 'Video YouTube',
        channelName: info.uploader || info.channel || '',
        description: String(info.description || '').slice(0, 1200),
        tags: Array.isArray(info.tags) ? info.tags.slice(0, 16) : [],
        ytCategory: Array.isArray(info.categories) ? info.categories[0] || '' : '',
        durationSec: Math.max(10, Math.round(Number(info.duration || 60) * 10) / 10),
        width: Number(info.width || 1280),
        height: Number(info.height || 720),
        thumbnailUrl: info.thumbnail || defaultThumb,
        chapters,
        heatmap,
        transcript,
      };
    } catch {
      // Lanjut ke InnerTube API
    }
  }

  // Fallback utama untuk Vercel / Serverless (tanpa yt-dlp): YouTube InnerTube ANDROID/IOS + Heatmap!
  const it = await fetchYoutubeViaInnerTube(videoId);
  let title = it.title || `Video YouTube (${videoId})`;
  let channelName = it.channelName || '';
  let thumbnailUrl = it.thumbnailUrl || defaultThumb;
  let durationSec = it.durationSec || 0;

  if (!it.title || !channelName) {
    try {
      const oembedResp = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (oembedResp.ok) {
        const oembed = await oembedResp.json();
        if (oembed.title && !it.title) title = oembed.title;
        if (oembed.author_name && !channelName) channelName = oembed.author_name;
        if (oembed.thumbnail_url && !it.thumbnailUrl) thumbnailUrl = oembed.thumbnail_url;
      }
    } catch {
      // ignore
    }
  }

  if (!durationSec) {
    if (it.heatmap.length > 0) {
      durationSec = Math.round(it.heatmap[it.heatmap.length - 1].end_time);
    } else if (it.transcript.length > 0) {
      durationSec = Math.round(it.transcript[it.transcript.length - 1].end + 5);
    } else {
      durationSec = 180;
    }
  }

  return {
    videoId,
    canonicalUrl,
    title,
    channelName,
    description: it.description || '',
    tags: it.tags || [],
    ytCategory: it.ytCategory || '',
    durationSec: Math.max(10, durationSec),
    width: 1280,
    height: 720,
    thumbnailUrl,
    chapters: it.chapters,
    heatmap: it.heatmap,
    transcript: it.transcript,
  };
}

/**
 * Argumen dasar yt-dlp yang dipakai semua panggilan:
 * - pemecah tantangan JS YouTube (node + yt-dlp-ejs)
 * - PO Token provider (bgutil) agar server tidak dianggap bot, tanpa cookies
 * - proxy opsional (YTDLP_PROXY) bila IP server diblokir
 */
function ytdlpBaseArgs() {
  const args = ['--js-runtimes', 'node'];
  const pot = String(process.env.YTDLP_POT_URL || '').trim();
  if (pot) args.push('--extractor-args', `youtubepot-bgutilhttp:base_url=${pot}`);
  const proxy = String(process.env.YTDLP_PROXY || '').trim();
  if (proxy) args.push('--proxy', proxy);
  return args;
}

function serverCookieFile() {
  const f = path.join(DATA_DIR, 'cookies.txt');
  try {
    return fs.existsSync(f) && fs.statSync(f).size > 50 ? f : null;
  } catch {
    return null;
  }
}

const YT_BLOCKED_MSG =
  'Server belum bisa mengambil video YouTube ini karena dibatasi YouTube. Coba lagi beberapa menit lagi, atau unggah file MP4-nya langsung lewat tombol Unggah MP4.';

export async function downloadYoutubeSlice(url, outPath, startSec, endSec, cookiesText = '') {
  const runner = process.env.VERCEL ? null : await detectYtDlpRunner();
  if (!runner) {
    throw new Error('Engine yt-dlp tidak ditemukan di server. Upload file MP4 langsung untuk merender.');
  }

  const ffmpegDir = path.isAbsolute(FFMPEG_BIN) ? path.dirname(FFMPEG_BIN) : null;
  const safeStart = Math.max(0, Math.round((Number(startSec) || 0) * 100) / 100);
  const safeEnd = Math.max(safeStart + 2, Math.round((Number(endSec) || safeStart + 15) * 100) / 100);
  const sectionSpec = `*${safeStart.toFixed(2)}-${safeEnd.toFixed(2)}`;

  // Cookies hanya cadangan: dicoba SETELAH percobaan tanpa cookies
  let tempCookiePath = null;
  const cleanCookies = String(cookiesText || '').trim();
  if (cleanCookies.length > 20) {
    tempCookiePath = path.join(SUBS_DIR, `yt_ck_${crypto.randomBytes(6).toString('hex')}.txt`);
    fs.writeFileSync(tempCookiePath, cleanCookies, 'utf8');
  }
  const cookiePath = tempCookiePath || serverCookieFile();

  const common = (withCookies) => [
    ...runner.prefixArgs,
    '--no-playlist',
    '--no-warnings',
    '--force-overwrites',
    '--no-part',
    '--retries',
    '3',
    ...ytdlpBaseArgs(),
    ...(withCookies && cookiePath ? ['--cookies', cookiePath] : []),
    ...(ffmpegDir ? ['--ffmpeg-location', ffmpegDir] : []),
  ];

  const formatSelector =
    'bv*[vcodec^=avc1][height<=1080]+ba[acodec^=mp4a]/bv*[ext=mp4][height<=1080]+ba[ext=m4a]/b[ext=mp4][height<=720]/b[height<=720]/best';
  const sliced = (withCookies, extra = []) => [
    ...common(withCookies),
    ...extra,
    '--download-sections',
    sectionSpec,
    '--force-keyframes-at-cuts',
    '-f',
    formatSelector,
    '--merge-output-format',
    'mp4',
    '-o',
    outPath,
    url,
  ];

  const attempts = [{ args: sliced(false), sliced: true }];
  if (cookiePath) attempts.push({ args: sliced(true), sliced: true });
  attempts.push({ args: sliced(false, ['--extractor-args', 'youtube:player_client=tv,mweb,web_safari']), sliced: true });
  attempts.push({
    args: [
      ...common(Boolean(cookiePath)),
      '-f',
      'b[ext=mp4][height<=720]/best[height<=720]/best',
      '--merge-output-format',
      'mp4',
      '-o',
      outPath,
      url,
    ],
    sliced: false,
  });

  let lastErr = null;
  try {
    for (const at of attempts) {
      try {
        await runProcess(runner.bin, at.args, { timeoutMs: 180000 });
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 5000) {
          return { outPath, alreadySliced: at.sliced };
        }
      } catch (err) {
        lastErr = err;
      }
    }
  } finally {
    if (tempCookiePath && fs.existsSync(tempCookiePath)) {
      try {
        fs.unlinkSync(tempCookiePath);
      } catch {
        // ignore
      }
    }
  }

  console.warn('[CobaKlip yt-dlp] Semua percobaan unduh gagal:', lastErr?.message);
  throw new Error(YT_BLOCKED_MSG);
}

/**
 * Groq Whisper Large V3 Turbo (Word-Level Speech-to-Text):
 * Mengekstrak audio 16kHz mono lalu mentranskrip dengan timestamp akurat hingga milidetik per kata!
 */
/**
 * Whisper sering mengira bahasa Indonesia sebagai Melayu. Deteksi otomatis dulu,
 * lalu ulangi dengan 'id' bila hasilnya Melayu, supaya ejaan sesuai yang diucapkan.
 */
export async function transcribeWithGroqWhisper(opts) {
  const lang = String(opts?.language || 'auto').toLowerCase();
  const first = await transcribeWithGroqWhisperOnce({ ...opts, language: lang });
  const detected = String(first.language || '').toLowerCase();
  if (lang === 'auto' && (detected === 'malay' || detected === 'ms')) {
    try {
      return await transcribeWithGroqWhisperOnce({ ...opts, language: 'id' });
    } catch {
      return first;
    }
  }
  return first;
}

async function transcribeWithGroqWhisperOnce({
  inputPath,
  groqApiKey,
  startSec = 0,
  durationSec = 0,
  language = 'auto',
}) {
  const key = String(groqApiKey || process.env.GROQ_API_KEY || '').trim();
  if (!key) {
    throw new Error('Groq API Key (gsk_...) belum diatur di Pengaturan.');
  }
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error('File video/audio tidak ditemukan untuk transkripsi Whisper.');
  }

  const audioOut = path.join(SUBS_DIR, `wh_${crypto.randomBytes(6).toString('hex')}.mp3`);
  try {
    const ffArgs = ['-y'];
    if (startSec > 0) ffArgs.push('-ss', String(Math.max(0, startSec)));
    if (durationSec > 0) ffArgs.push('-t', String(Math.max(2, durationSec)));
    ffArgs.push('-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', audioOut);
    await runProcess(FFMPEG_BIN, ffArgs, { timeoutMs: 90000 });

    if (!fs.existsSync(audioOut) || fs.statSync(audioOut).size < 1000) {
      throw new Error('Gagal mengekstrak trek audio dari video.');
    }
    const stat = fs.statSync(audioOut);
    if (stat.size > 24 * 1024 * 1024) {
      throw new Error('Audio terlalu besar (>24MB) untuk sekali kirim Groq Whisper. Potong rentang klip lebih pendek.');
    }

    const audioBuf = fs.readFileSync(audioOut);
    const form = new FormData();
    form.append('file', new Blob([audioBuf], { type: 'audio/mpeg' }), 'clip.mp3');
    form.append('model', 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');
    form.append('timestamp_granularities[]', 'segment');
    if (language && language !== 'auto') {
      form.append('language', language);
    }

    const resp = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(60000),
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Groq Whisper (${resp.status}): ${errText.slice(0, 180)}`);
    }

    const data = await resp.json();
    const rawWords = Array.isArray(data.words) ? data.words : [];
    const lines = [];

    if (rawWords.length > 0) {
      // Kelompokkan 3–4 kata berdasarkan jeda alami (>0.45d) atau tanda baca
      let bucket = [];
      const flushBucket = () => {
        if (bucket.length === 0) return;
        const text = bucket.map((w) => w.word).join(' ').replace(/\s+/g, ' ').trim();
        if (text) {
          const st = Math.max(0, Math.round(bucket[0].start * 100) / 100);
          const en = Math.max(st + 0.25, Math.round(bucket[bucket.length - 1].end * 100) / 100);
          lines.push({
            id: `wh_${lines.length + 1}`,
            start: st,
            end: en,
            text,
            words: bucket.map((w) => ({
              word: w.word,
              start: Math.max(0, Math.round(w.start * 100) / 100),
              end: Math.max(w.start + 0.05, Math.round(w.end * 100) / 100),
            })),
          });
        }
        bucket = [];
      };

      for (let i = 0; i < rawWords.length; i++) {
        const cur = {
          word: String(rawWords[i].word || '').trim(),
          start: Number(rawWords[i].start) || 0,
          end: Number(rawWords[i].end) || (Number(rawWords[i].start) || 0) + 0.2,
        };
        if (!cur.word) continue;
        const prev = bucket[bucket.length - 1];
        const gap = prev ? cur.start - prev.end : 0;
        if (bucket.length >= 4 || (bucket.length >= 2 && (gap > 0.42 || /[.!?]$/.test(prev?.word || '')))) {
          flushBucket();
        }
        bucket.push(cur);
      }
      flushBucket();
    } else if (Array.isArray(data.segments)) {
      for (const seg of data.segments) {
        const txt = String(seg.text || '').trim();
        if (!txt) continue;
        lines.push({
          id: `wh_${lines.length + 1}`,
          start: Math.max(0, Math.round((Number(seg.start) || 0) * 100) / 100),
          end: Math.max(0.2, Math.round((Number(seg.end) || 0) * 100) / 100),
          text: txt,
        });
      }
    }

    return {
      lines,
      fullText: String(data.text || '').trim(),
      language: data.language || language,
      modelUsed: 'Groq Whisper Large V3 Turbo',
    };
  } finally {
    if (fs.existsSync(audioOut)) {
      try {
        fs.unlinkSync(audioOut);
      } catch {
        // ignore
      }
    }
  }
}

function parseFlexibleTimestamp(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, val);
  const str = String(val || '').trim();
  if (!str) return NaN;
  if (/^\d+(\.\d+)?$/.test(str)) return Number(str);
  const parts = str.split(':').map((p) => Number(p.replace(',', '.')));
  if (parts.some((n) => !Number.isFinite(n))) return NaN;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return NaN;
}

/**
 * Memecah baris subtitle AI menjadi potongan real-time 2–4 kata berbobot panjang huruf
 * beserta timestamp per-kata (untuk Karaoke halus), auto-koreksi timestamp absolut -> relatif,
 * dan kompensasi lead visual halus (~0.12d) agar teks muncul TEPAT saat suara keluar (tidak delay).
 */
function refineAiSubtitlesForRealtime(rawLines, { clipDuration = 60, clipStartAbs = 0, idPrefix = 'gm', leadSec = 0.12 } = {}) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) return [];
  const parsed = rawLines
    .map((l) => {
      const s = parseFlexibleTimestamp(l?.start);
      const e = parseFlexibleTimestamp(l?.end);
      const text = cleanSubtitleDisplayText(l?.text || '');
      if (!text || !Number.isFinite(s)) return null;
      const safeEnd = Number.isFinite(e) && e > s + 0.1 ? e : s + Math.max(0.8, Math.min(3.0, text.split(/\s+/).length * 0.42));
      return { start: s, end: safeEnd, text };
    })
    .filter(Boolean);
  if (parsed.length === 0) return [];

  // Auto-deteksi jika Gemini mengembalikan waktu absolut video (misal 100.2s) alih-alih relatif klip (0.2s)
  let baseShift = 0;
  if (clipStartAbs >= 8 && parsed[0].start >= clipStartAbs - 2.5 && parsed[0].start > clipDuration * 0.65) {
    baseShift = clipStartAbs;
  }

  const normalized = normalizeTimelineCues(
    parsed.map((item) => {
      const s = Math.max(0, item.start - baseShift - leadSec);
      const e = Math.min(clipDuration, Math.max(s + 0.25, item.end - baseShift - leadSec * 0.5));
      return { start: s, end: e, text: item.text };
    })
  );

  // Pecah baris panjang (>4 kata) secara proporsional berdasarkan panjang huruf tiap kata agar update real-time!
  const out = [];
  let seq = 1;
  for (const cue of normalized) {
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    const totalDur = Math.max(0.25, cue.end - cue.start);
    const weights = words.map((w) => Math.max(2, w.replace(/[^a-zA-Z0-9]/g, '').length + 1));
    const totalWeight = weights.reduce((a, b) => a + b, 0);

    // Hitung timestamp per kata berdasarkan bobot suku kata/huruf
    const timedWords = [];
    let cursor = cue.start;
    for (let i = 0; i < words.length; i++) {
      const wDur = (totalDur * weights[i]) / totalWeight;
      const wStart = Math.round(cursor * 100) / 100;
      const wEnd = i === words.length - 1 ? Math.round(cue.end * 100) / 100 : Math.round((cursor + wDur) * 100) / 100;
      timedWords.push({ word: words[i], start: wStart, end: Math.max(wStart + 0.05, wEnd) });
      cursor += wDur;
    }

    const maxPerLine = 4;
    if (timedWords.length <= maxPerLine) {
      out.push({
        id: `${idPrefix}_${seq++}`,
        start: timedWords[0].start,
        end: timedWords[timedWords.length - 1].end,
        text: words.join(' '),
        words: timedWords,
      });
      continue;
    }

    const chunkSize = timedWords.length <= 6 ? 3 : 3;
    for (let i = 0; i < timedWords.length; i += chunkSize) {
      const grp = timedWords.slice(i, i + chunkSize);
      if (grp.length === 0) continue;
      out.push({
        id: `${idPrefix}_${seq++}`,
        start: grp[0].start,
        end: grp[grp.length - 1].end,
        text: grp.map((g) => g.word).join(' '),
        words: grp,
      });
    }
  }

  return normalizeTimelineCues(out).slice(0, 260);
}

/**
 * Alokasi kata ke dalam satu segmen ucapan akustik [segStart..segEnd] berbobot panjang suku-kata
 * dan jeda tanda baca (`.`/`?` = jeda panjang, `,` = jeda pendek), lalu dipecah jadi baris 2–4 kata real-time!
 */
function alignTextToAcousticBurst(text, segStart, segEnd, idPrefix = 'vad') {
  const cleaned = cleanSubtitleDisplayText(text);
  if (!cleaned) return [];
  const words = cleaned.split(/\s+/).filter(Boolean);
  const dur = Math.max(0.25, segEnd - segStart);
  // Hallucination guard: manusia normal tidak bicara >6.8 kata/detik secara konsisten (kecuali 1-2 kata pendek)
  if (words.length >= 5 && words.length / dur > 6.8) return [];

  const weights = words.map((w) => {
    const core = w.replace(/[^a-zA-Z0-9]/g, '').length;
    const pauseBonus = /[.!?]$/.test(w) ? 3.2 : /[,;:]$/.test(w) ? 1.6 : 0;
    return Math.max(2, core + 1.2 + pauseBonus);
  });
  const totalW = weights.reduce((a, b) => a + b, 0);

  const timedWords = [];
  let cursor = segStart;
  for (let i = 0; i < words.length; i++) {
    const wDur = (dur * weights[i]) / totalW;
    const wStart = Math.round(cursor * 100) / 100;
    const wEnd = i === words.length - 1 ? Math.round(segEnd * 100) / 100 : Math.round((cursor + wDur) * 100) / 100;
    timedWords.push({ word: words[i], start: wStart, end: Math.max(wStart + 0.05, wEnd) });
    cursor += wDur;
  }

  // Pecah jadi baris 2–4 kata (pisahkan juga tepat setelah tanda titik/tanya agar perpindahan kalimat pas!)
  const lines = [];
  let grp = [];
  const flush = () => {
    if (grp.length === 0) return;
    lines.push({
      id: `${idPrefix}_${lines.length + 1}`,
      start: grp[0].start,
      end: grp[grp.length - 1].end,
      text: grp.map((g) => g.word).join(' '),
      words: grp,
    });
    grp = [];
  };
  for (const tw of timedWords) {
    grp.push(tw);
    const endsSentence = /[.!?]$/.test(tw.word);
    if (grp.length >= 4 || (endsSentence && grp.length >= 2)) {
      flush();
    }
  }
  flush();
  return lines;
}

/**
 * Deteksi batas ucapan akustik akurat hingga ±20ms memakai FFmpeg silencedetect 2-tahap:
 * Tahap 1 (-28dB, 0.18d): temukan tiap kalimat/frasa utama.
 * Tahap 2 (-23dB, 0.12d): pecah frasa panjang (>4.2d) di sela tarikan napas agar alignment tiap kata presisi ±100ms!
 */
async function detectAcousticSpeechBursts(inputPath, startSec, totalDur) {
  const runSilenceDetect = async (ss, dur, noiseDb, minSil) => {
    const args = [];
    if (ss > 0) args.push('-ss', String(ss.toFixed(3)));
    if (dur > 0) args.push('-t', String(dur.toFixed(3)));
    args.push('-i', inputPath, '-vn', '-af', `silencedetect=noise=${noiseDb}dB:d=${minSil}`, '-f', 'null', '-');
    const { stderr } = await runProcess(FFMPEG_BIN, args, { timeoutMs: 45000 });
    const starts = [...stderr.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    const ends = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    const active = [];
    let cur = 0;
    for (let i = 0; i < starts.length; i++) {
      const s = Math.min(dur, starts[i]);
      const e = Math.min(dur, ends[i] ?? dur);
      if (s - cur >= 0.28) active.push({ start: cur, end: s });
      cur = e;
    }
    if (dur - cur >= 0.28) active.push({ start: cur, end: dur });
    return active;
  };

  let primary = [];
  try {
    primary = await runSilenceDetect(startSec, totalDur, -28, 0.18);
  } catch {
    primary = [];
  }
  if (primary.length === 0) {
    // Fallback jendela 5 detik jika audio datar/musik keras tanpa jeda diam
    for (let off = 0; off < totalDur - 0.4; off += 5) {
      primary.push({ start: off, end: Math.min(totalDur, off + 5) });
    }
    return primary;
  }

  // Gabungkan serpihan terlalu pendek (<1.8s) dengan tetangga dekat (<0.45s) agar AI punya konteks ucapan utuh!
  const merged = [];
  for (const b of primary) {
    const prev = merged[merged.length - 1];
    const prevShort = prev && prev.end - prev.start < 1.8;
    const curShort = b.end - b.start < 1.8;
    const gapLimit = prevShort || curShort ? 0.48 : 0.22;
    if (prev && b.start - prev.end < gapLimit && b.end - prev.start <= 4.8) {
      prev.end = b.end;
    } else {
      merged.push({ start: b.start, end: b.end });
    }
  }

  // Subdivisi otomatis burst panjang (>4.4s) pada jeda napas (-23dB, 0.12s) agar tidak ada drift di dalam kalimat panjang!
  const refined = [];
  for (const b of merged) {
    const bDur = b.end - b.start;
    if (bDur <= 4.4) {
      refined.push(b);
      continue;
    }
    try {
      const sub = await runSilenceDetect(startSec + b.start, bDur, -23, 0.12);
      if (sub.length >= 2) {
        for (const sb of sub) {
          refined.push({ start: b.start + sb.start, end: b.start + sb.end });
        }
        continue;
      }
    } catch {
      // ignore
    }
    // Jika benar-benar bicara nonstop > 7s tanpa napas, potong per ~5s agar tidak drift
    if (bDur > 7.5) {
      for (let off = 0; off < bDur - 0.4; off += 5) {
        refined.push({ start: b.start + off, end: Math.min(b.end, b.start + off + 5) });
      }
    } else {
      refined.push(b);
    }
  }

  return refined
    .filter((b) => b.end - b.start >= 0.32)
    .map((b) => ({
      start: Math.max(0, Math.round(b.start * 100) / 100),
      end: Math.min(totalDur, Math.round(b.end * 100) / 100),
    }))
    .slice(0, 48);
}

/**
 * Transkrip Klip YouTube Langsung via Gemini Multimodal (100% SERVERLESS — TANPA FFMPEG / TANPA YT-DLP!):
 * Memecah klip menjadi jendela mikro 6 detik paralel (batch 6 serentak) agar:
 *  - ZERO drift kumulatif & akurasi 2× lebih rapat dibanding jendela 10 detik!
 *  - Cepat (~5–9 detik untuk klip 30–60 detik) dan aman batas timeout Vercel 60 detik!
 */
export async function transcribeYoutubeClipWithGemini({
  videoUrl,
  apiKey,
  startSec = 0,
  endSec = 30,
  language = 'id',
}) {
  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key || key.startsWith('gsk_') || key.startsWith('sk-')) {
    throw new Error('Transkrip YouTube tanpa FFmpeg membutuhkan API Key Google Gemini di Pengaturan.');
  }
  const safeStart = Math.max(0, Number(startSec) || 0);
  const safeEnd = Math.max(safeStart + 2, Number(endSec) || safeStart + 30);
  const clipDur = Math.max(2, safeEnd - safeStart);
  const langHint = language === 'en' ? 'Bahasa Inggris' : 'Bahasa Indonesia / bahasa asli pembicara';

  // Jendela mikro 6 detik (atau 8 detik untuk klip >90s) dengan batas integer KETAT TANPA TUMPANG-TINDIH (zero overlap!)
  const chunkSec = clipDur <= 10 ? Math.ceil(clipDur) : clipDur > 90 ? 8 : 6;
  const baseFloor = Math.floor(safeStart);
  const endCeil = Math.ceil(safeEnd);
  const windows = [];
  for (let absS = baseFloor; absS < endCeil; absS += chunkSec) {
    const absE = Math.min(endCeil, absS + chunkSec);
    if (absE - absS >= 1) {
      windows.push({
        relBase: absS - safeStart,
        absS,
        absE,
        dur: absE - absS,
      });
    }
    if (windows.length >= 24) break;
  }

  const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
  let usedModel = 'gemini-3.1-flash-lite';
  let lastErr = null;

  const transcribeOneWindow = async (win) => {
    const prompt = `Transkrip SELURUH ucapan audio potongan TEPAT ${win.dur} detik ini (0.0 s/d ${win.dur}.0 detik) ke ${langHint}.
ATURAN KETAT ANTI-DELAY:
1. "start" & "end" HARUS angka detik relatif 0.0 sampai ${win.dur}.0 (0.0 = awal potongan ini).
2. Mulai "start" TEPAT saat kata pertama mulai keluar dari mulut (JANGAN masukkan jeda diam!).
3. Pecah menjadi baris pendek 2–4 kata. Ejaan natural tanpa emoji; tulis akurat istilah Inggris/pop-culture (mis. found footage, marketing activation, plot twist, CCTV, box office).
Balas HANYA JSON valid: {"lines":[{"start":0.2,"end":1.6,"text":"2-4 kata"}]}`;

    for (const model of models) {
      try {
        const resp = await fetchGeminiUrl(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      fileData: { fileUri: videoUrl, mimeType: 'video/mp4' },
                      videoMetadata: { startOffset: `${win.absS}s`, endOffset: `${win.absE}s`, fps: 0.25 },
                    },
                    { text: prompt },
                  ],
                },
              ],
              generationConfig: { responseMimeType: 'application/json', temperature: 0.05 },
            }),
            signal: AbortSignal.timeout(15000),
          }
        );
        if (!resp.ok) {
          lastErr = new Error(`${model} (${resp.status}): ${(await resp.text()).slice(0, 140)}`);
          continue;
        }
        const data = await resp.json();
        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        const parsed = safeParseJsonAny(rawText);
        const rawLines = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.lines)
            ? parsed.lines
            : Array.isArray(parsed?.subtitles)
              ? parsed.subtitles
              : [];

        usedModel = model;
        const refined = refineAiSubtitlesForRealtime(rawLines, {
          clipDuration: win.dur,
          clipStartAbs: win.absS,
          idPrefix: 'w',
          leadSec: 0.08,
        });

        return refined
          .map((line) => ({
            start: Math.max(0, Math.round((line.start + win.relBase) * 100) / 100),
            end: Math.min(clipDur, Math.round((line.end + win.relBase) * 100) / 100),
            text: line.text,
            words: Array.isArray(line.words)
              ? line.words.map((wd) => ({
                  word: wd.word,
                  start: Math.max(0, Math.round((wd.start + win.relBase) * 100) / 100),
                  end: Math.min(clipDur, Math.round((wd.end + win.relBase) * 100) / 100),
                }))
              : undefined,
          }))
          .filter((l) => l.end > l.start + 0.08 && l.text);
      } catch (err) {
        lastErr = err;
      }
    }
    return [];
  };

  const allLines = [];
  const concurrency = 6;
  for (let i = 0; i < windows.length; i += concurrency) {
    const batch = windows.slice(i, i + concurrency);
    const batchRes = await Promise.all(batch.map((w) => transcribeOneWindow(w)));
    for (const chunkLines of batchRes) {
      allLines.push(...chunkLines);
    }
  }

  const finalLines = normalizeTimelineCues(allLines).map((l, idx) => ({
    ...l,
    id: `gy_${idx + 1}`,
  }));

  if (finalLines.length > 0) {
    return {
      lines: finalLines,
      fullText: finalLines.map((l) => l.text).join(' '),
      modelUsed: `Gemini Sync-6s (${usedModel})`,
    };
  }
  throw lastErr || new Error('Gagal mentranskrip klip YouTube lewat Gemini.');
}

/**
 * Gemini Acoustic VAD Forced-Alignment STT (ZERO Delay & ZERO Drift!):
 * 1) FFmpeg silencedetect 2-tahap mengunci milidetik TEPAT saat tiap kalimat mulai & berakhir pada waveform asli.
 * 2) Setiap burst ucapan (1–4.4 detik) ditranskrip paralel via Gemini (~5 detik total!).
 * 3) Kata-kata dialokasikan berbobot suku kata & tanda baca tepat di dalam [burst.start..burst.end] (±100ms!).
 */
export async function transcribeWithGeminiAudio({
  inputPath,
  apiKey,
  startSec = 0,
  durationSec = 0,
}) {
  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key || key.startsWith('gsk_') || key.startsWith('sk-')) {
    throw new Error('Transkrip audio Gemini membutuhkan API Key Google Gemini.');
  }
  if (!inputPath || !fs.existsSync(inputPath)) {
    throw new Error('File video/audio tidak ditemukan untuk transkripsi AI.');
  }

  const segPrefix = path.join(SUBS_DIR, `gma_${crypto.randomBytes(6).toString('hex')}`);
  const createdFiles = [];
  try {
    let totalDur = Number(durationSec) || 0;
    if (totalDur <= 0) {
      try {
        const meta = await probeVideo(inputPath);
        totalDur = Math.max(2, meta.durationSec - Math.max(0, startSec));
      } catch {
        totalDur = 30;
      }
    }

    const safeStart = Math.max(0, Number(startSec) || 0);
    const bursts = await detectAcousticSpeechBursts(inputPath, safeStart, totalDur);
    if (bursts.length === 0) {
      throw new Error('Tidak ada ucapan yang terdeteksi pada trek audio ini.');
    }

    // Ekstrak potongan MP3 ringan per speech burst (diberi pad ±0.06s untuk kejelasan konsonan awal/akhir)
    const windows = [];
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const padS = Math.max(0, b.start - 0.06);
      const padE = Math.min(totalDur, b.end + 0.06);
      const chunkPath = `${segPrefix}_${i}.mp3`;
      await runProcess(
        FFMPEG_BIN,
        ['-y', '-ss', (safeStart + padS).toFixed(3), '-t', Math.max(0.25, padE - padS).toFixed(3), '-i', inputPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', chunkPath],
        { timeoutMs: 30000 }
      );
      if (fs.existsSync(chunkPath) && fs.statSync(chunkPath).size > 300) {
        createdFiles.push(chunkPath);
        windows.push({ path: chunkPath, start: b.start, end: b.end });
      }
    }

    if (windows.length === 0) {
      throw new Error('Gagal mengekstrak trek audio dari video.');
    }

    const candidates = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-flash-latest'];
    let usedModel = candidates[0];
    let lastErr = null;

    const transcribeBurst = async (win) => {
      const b64 = fs.readFileSync(win.path).toString('base64');
      const prompt = `Transkrip verbatim Bahasa Indonesia ucapan pada potongan audio pendek (${(win.end - win.start).toFixed(1)} detik) ini.
ATURAN:
- Tulis HANYA teks ucapan aslinya saja (tanpa timestamp, tanpa tanda kutip, tanpa emoji).
- Tulis akurat istilah Inggris/pop-culture jika diucapkan (mis. found footage, marketing activation, CCTV, plot twist).
- Jika hanya noise/tawa/tarikan napas tanpa kata, balas kosong.`;

      for (const model of candidates) {
        try {
          const resp = await fetchGeminiUrl(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [
                  {
                    role: 'user',
                    parts: [{ inlineData: { mimeType: 'audio/mp3', data: b64 } }, { text: prompt }],
                  },
                ],
                generationConfig: { temperature: 0 },
              }),
              signal: AbortSignal.timeout(16000),
            }
          );
          if (!resp.ok) {
            lastErr = new Error(`${model} (${resp.status}): ${(await resp.text()).slice(0, 140)}`);
            continue;
          }
          const data = await resp.json();
          const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '')
            .replace(/^["'`]+|["'`]+$/g, '')
            .replace(/\s+/g, ' ')
            .trim();
          usedModel = model;
          if (!rawText || /^(\(kosong\)|kosong|tidak ada|silence|\.{2,}|-)$/i.test(rawText)) {
            return [];
          }
          return alignTextToAcousticBurst(rawText, win.start, win.end, 'vad');
        } catch (err) {
          lastErr = err;
        }
      }
      return [];
    };

    const allLines = [];
    for (let i = 0; i < windows.length; i += 6) {
      const batch = windows.slice(i, i + 6);
      const resArr = await Promise.all(batch.map((w) => transcribeBurst(w)));
      for (const arr of resArr) allLines.push(...arr);
    }

    const lines = normalizeTimelineCues(allLines).map((l, idx) => ({ ...l, id: `gm_${idx + 1}` }));
    if (lines.length > 0) {
      return {
        lines,
        fullText: lines.map((l) => l.text).join(' '),
        modelUsed: `Acoustic VAD Sync (${usedModel})`,
      };
    }
    throw lastErr || new Error('Gagal mentranskrip audio lewat Gemini.');
  } finally {
    for (const p of createdFiles) {
      if (fs.existsSync(p)) {
        try {
          fs.unlinkSync(p);
        } catch {
          // ignore
        }
      }
    }
  }
}

export async function downloadYoutubeAudioSlice(url, outPath, startSec, endSec, cookiesText = '') {
  const runner = process.env.VERCEL ? null : await detectYtDlpRunner();
  if (!runner) return null;

  const ffmpegDir = path.isAbsolute(FFMPEG_BIN) ? path.dirname(FFMPEG_BIN) : null;
  const safeStart = Math.max(0, Math.floor(Number(startSec) || 0));
  const safeEnd = Math.max(safeStart + 15, Math.ceil(Number(endSec) || safeStart + 600));
  const sectionSpec = `*${safeStart}-${safeEnd}`;

  let tempCookiePath = null;
  const cleanCookies = String(cookiesText || '').trim();
  if (cleanCookies.length > 20) {
    tempCookiePath = path.join(SUBS_DIR, `yt_ack_${crypto.randomBytes(6).toString('hex')}.txt`);
    fs.writeFileSync(tempCookiePath, cleanCookies, 'utf8');
  }
  const cookiePath = tempCookiePath || serverCookieFile();

  const build = (withCookies) => [
    ...runner.prefixArgs,
    '--no-playlist',
    '--no-warnings',
    '--force-overwrites',
    '--no-part',
    ...ytdlpBaseArgs(),
    ...(withCookies && cookiePath ? ['--cookies', cookiePath] : []),
    ...(ffmpegDir ? ['--ffmpeg-location', ffmpegDir] : []),
    '--download-sections',
    sectionSpec,
    '-f',
    'ba[ext=m4a]/ba/bestaudio',
    '-o',
    outPath,
    url,
  ];

  try {
    for (const withCookies of cookiePath ? [false, true] : [false]) {
      try {
        await runProcess(runner.bin, build(withCookies), { timeoutMs: 90000 });
        if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) {
          return outPath;
        }
      } catch {
        // coba varian berikutnya
      }
    }
    return null;
  } finally {
    if (tempCookiePath && fs.existsSync(tempCookiePath)) {
      try {
        fs.unlinkSync(tempCookiePath);
      } catch {
        // ignore
      }
    }
  }
  return null;
}

export async function probeVideo(filePath) {
  const { stdout } = await runProcess(FFPROBE_BIN, [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout || '{}');
  const videoStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
  const audioStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
  const durationSec = Number(parsed.format?.duration || videoStream?.duration || 0);

  return {
    durationSec: Number.isFinite(durationSec) && durationSec > 0 ? Math.round(durationSec * 10) / 10 : 10,
    width: Number(videoStream?.width || 1280),
    height: Number(videoStream?.height || 720),
    hasAudio: Boolean(audioStream),
    fileSizeBytes: Number(parsed.format?.size || fs.statSync(filePath).size || 0),
  };
}

export async function generateThumbnail(videoPath, outPath, atSec = 1) {
  const safeSec = Math.max(0, Math.min(atSec, 10));
  await runProcess(FFMPEG_BIN, [
    '-y',
    '-ss',
    String(safeSec),
    '-i',
    videoPath,
    '-vframes',
    '1',
    '-vf',
    'scale=640:-2',
    '-q:v',
    '3',
    outPath,
  ]);
  return outPath;
}

// ======================= UNIVERSAL LLM CALLER (Vertex AI AQ. / AI Studio AIza / Groq / OpenAI) =======================

function safeParseJsonAny(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

function safeParseJsonObject(rawText) {
  const parsed = safeParseJsonAny(rawText);
  return Array.isArray(parsed) ? parsed[0] || {} : parsed;
}

export async function callLLMJson({ apiKey, provider = 'gemini', prompt, timeoutMs = 45000 }) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('API Key kosong.');

  // Auto-deteksi endpoint berdasarkan prefix key!
  const isVertexKey = key.startsWith('AQ.');
  const isGroqKey = key.startsWith('gsk_');
  const isOpenRouterKey = key.startsWith('sk-or-');
  const isOpenAiKey = key.startsWith('sk-') && !isOpenRouterKey;

  if (isGroqKey) {
    const resp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.35,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) throw new Error(`Groq API ${resp.status}: ${(await resp.text()).slice(0, 180)}`);
    const data = await resp.json();
    return { text: data?.choices?.[0]?.message?.content || '', modelUsed: 'Groq Llama 3.3 70B' };
  }

  if (isOpenRouterKey) {
    const resp = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.35,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) throw new Error(`OpenRouter API ${resp.status}: ${(await resp.text()).slice(0, 180)}`);
    const data = await resp.json();
    return { text: data?.choices?.[0]?.message?.content || '', modelUsed: 'OpenRouter Gemini 2.5 Flash' };
  }

  if (provider === 'openai' || isOpenAiKey) {
    const resp = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.35,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) throw new Error(`OpenAI API ${resp.status}: ${(await resp.text()).slice(0, 180)}`);
    const data = await resp.json();
    return { text: data?.choices?.[0]?.message?.content || '', modelUsed: 'OpenAI GPT-4o-mini' };
  }

  // Google Gemini: dahulukan gemini-flash-latest & 3.1-flash-lite yang stabil (tidak 503/404), lalu fallback 3.5
  const modelCandidates = [
    'gemini-flash-latest',
    'gemini-3.1-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
  ];

  const studioBase = 'https://generativelanguage.googleapis.com/v1beta/models';
  const vertexBase = 'https://aiplatform.googleapis.com/v1/publishers/google/models';

  const bases = [
    { base: studioBase, tag: 'Gemini' },
    ...(isVertexKey ? [{ base: vertexBase, tag: 'Vertex AI' }] : []),
  ];

  const endpoints = [];
  for (const b of bases) {
    for (const m of modelCandidates) {
      endpoints.push({
        url: `${b.base}/${m}:generateContent?key=${encodeURIComponent(key)}`,
        label: `${b.tag} ${m}`,
      });
    }
  }

  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const resp = await fetchGeminiUrl(ep.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.35,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (text) return { text, modelUsed: ep.label };
      } else {
        const errBody = await resp.text();
        lastErr = new Error(`${ep.label} (${resp.status}): ${errBody.slice(0, 180)}`);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gagal menghubungi API AI.');
}

export async function callGeminiYoutubeVideoJson({
  apiKey,
  videoUrl,
  prompt,
  durationSec = 0,
  scanStartSec = 0,
  scanEndSec = 0,
  timeoutMs = 36000,
}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('API Key Gemini belum diatur.');
  if (key.startsWith('gsk_') || key.startsWith('sk-')) {
    throw new Error('Analisa video YouTube langsung hanya didukung oleh API Key Google Gemini.');
  }

  const studioBase = 'https://generativelanguage.googleapis.com/v1beta/models';
  // Urutkan gemini-3.1-flash-lite paling depan: jauh lebih cepat (~4-8d) untuk fileUri YouTube agar tidak timeout di Vercel!
  const endpoints = [
    { url: `${studioBase}/gemini-3.1-flash-lite:generateContent?key=${encodeURIComponent(key)}`, label: 'Gemini Video 3.1 Lite' },
    { url: `${studioBase}/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(key)}`, label: 'Gemini Video 3.5 Lite' },
    { url: `${studioBase}/gemini-flash-latest:generateContent?key=${encodeURIComponent(key)}`, label: 'Gemini Video Flash' },
    { url: `${studioBase}/gemini-3.5-flash:generateContent?key=${encodeURIComponent(key)}`, label: 'Gemini Video 3.5 Flash' },
  ];

  // CRITICAL UNTUK LIVESTREAM PANJANG & ANTI-TIMEOUT VERCEL 504:
  // Dukung rentang scan custom (scanStartSec..scanEndSec, maks jendela 20 menit) agar livestream 5+ jam bisa discan di bagian mana saja!
  const hasCustomWindow = Number(scanEndSec) > Number(scanStartSec) + 15;
  const winStart = Math.max(0, Math.floor(Number(scanStartSec) || 0));
  const winEnd = hasCustomWindow
    ? Math.min(winStart + 1200, Math.ceil(Number(scanEndSec)))
    : winStart + 1200;

  const isDefinitelyShort = !hasCustomWindow && winStart === 0 && durationSec > 10 && durationSec !== 180 && durationSec <= 1200;
  const videoPart = {
    fileData: { fileUri: videoUrl, mimeType: 'video/mp4' },
    videoMetadata: isDefinitelyShort
      ? { fps: 0.25 }
      : { startOffset: `${winStart}s`, endOffset: `${winEnd}s`, fps: 0.2 },
  };

  let lastErr = null;
  for (const ep of endpoints) {
    try {
      const resp = await fetchGeminiUrl(ep.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [videoPart, { text: prompt }],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.35,
          },
        }),
        signal: AbortSignal.timeout(Math.min(timeoutMs, 28000)),
      });
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (text) return { text, modelUsed: ep.label };
      } else {
        const errBody = await resp.text();
        lastErr = new Error(`${ep.label} (${resp.status}): ${errBody.slice(0, 180)}`);
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Gagal menganalisa video YouTube via Gemini.');
}

// ======================= SMART HIGHLIGHT ENGINE (FULL-VIDEO SAMPLING + AI DIRECTOR) =======================

const FUNNY_KEYWORDS = [
  'haha', 'wkwk', 'ngakak', 'kocak', 'lucu', 'ketawa', 'lawak', 'bercanda', 'konyol',
  'anjir', 'anjay', 'gokil', 'parah', 'astaga', 'ya ampun', 'waduh', 'mampus', 'mati',
  'nabrak', 'meledak', 'kabur', 'tolol', 'bego', 'gila', 'aneh', 'sumpah', 'cringe',
  'funny', 'hilarious', 'laugh', 'lmao', 'wtf', 'bro what',
];

const INFORMATIVE_KEYWORDS = [
  'cara', 'tips', 'trik', 'strategi', 'langkah', 'pertama', 'kedua', 'ketiga', 'kuncinya',
  'rahasia', 'rumus', 'contohnya', 'fakta', 'riset', 'data', 'terbukti', 'belajar', 'skill',
  'investasi', 'bisnis', 'cuan', 'omzet', 'gaji', 'persen', 'juta', 'miliar', 'algoritma',
  'how to', 'step', 'mistake', 'lesson', 'secret', 'framework', 'percent',
];

const DEBATE_KEYWORDS = [
  'jujur', 'menurut gue', 'menurut gua', 'menurut saya', 'masalahnya', 'salah besar',
  'jangan pernah', 'padahal', 'kenapa orang', 'bohong', 'mitos', 'bahaya', 'overrated',
  'gak setuju', 'tidak setuju', 'fakta pahit', 'unpopular', 'truth is', 'problem is',
];

const BORING_KEYWORDS = [
  'selamat datang', 'welcome back', 'jangan lupa subscribe', 'like comment', 'halo teman',
  'halo semuanya', 'sponsor', 'terima kasih sudah menonton', 'sampai jumpa',
];

function findDistinctHeatmapPeaks(heatmap, minSeparationSec = 30) {
  if (!Array.isArray(heatmap) || heatmap.length < 3) return [];
  const locals = [];
  for (let i = 0; i < heatmap.length; i++) {
    const val = Number(heatmap[i].value || 0);
    const prev = i > 0 ? Number(heatmap[i - 1].value || 0) : 0;
    const next = i < heatmap.length - 1 ? Number(heatmap[i + 1].value || 0) : 0;
    const start = Number(heatmap[i].start_time || 0);
    // Hindari spike artifisial di 0:00 (awal video) kecuali tidak ada puncak lain
    const effectiveVal = start < 5 ? val * 0.45 : val;
    if (effectiveVal >= 0.14 && val >= prev && val >= next) {
      locals.push({
        start,
        end: Number(heatmap[i].end_time || 0),
        value: val,
        effectiveVal,
      });
    }
  }
  locals.sort((a, b) => b.effectiveVal - a.effectiveVal);
  const distinct = [];
  for (const p of locals) {
    if (!distinct.some((d) => Math.abs(d.start - p.start) < minSeparationSec)) {
      distinct.push(p);
    }
  }
  return distinct.slice(0, 10);
}

/**
 * Potong transkrip untuk 1 klip + pecah ke 2–4 kata + PERTAHANKAN words[] tOffsetMs asli + ANTI-OVERLAP!
 */
export function sliceTranscriptForClip(transcript, startSec, endSec) {
  if (!Array.isArray(transcript) || transcript.length === 0) return [];
  const clipDur = Math.max(2, endSec - startSec);
  const inWindow = transcript
    .filter((cue) => cue.end > startSec + 0.05 && cue.start < endSec - 0.05 && cue.text?.trim())
    .map((cue) => {
      const relWords = Array.isArray(cue.words)
        ? cue.words
            .map((w) => ({
              word: String(w.word || '').trim(),
              start: Math.max(0, Math.round((Number(w.start) - startSec) * 100) / 100),
              end: Math.min(clipDur, Math.round((Number(w.end) - startSec) * 100) / 100),
            }))
            .filter((w) => w.word && w.end > w.start + 0.02 && w.start < clipDur)
        : undefined;
      return {
        start: Math.max(0, cue.start - startSec),
        end: Math.min(clipDur, cue.end - startSec),
        text: cue.text.trim(),
        words: relWords && relWords.length > 0 ? relWords : undefined,
      };
    });

  // Pastikan bebas overlap sebelum dipecah
  const normalized = normalizeTimelineCues(inWindow);

  // Pecah baris panjang (> 4 kata) jadi potongan pendek 3 kata terurut rapi sambil mempertahankan words[]!
  const chunked = [];
  let idCounter = 1;
  for (const cue of normalized) {
    const words = cue.text.split(/\s+/).filter(Boolean);
    if (words.length <= 4) {
      chunked.push({
        id: `sub_${idCounter++}`,
        start: cue.start,
        end: cue.end,
        text: cue.text,
        words: cue.words,
      });
      continue;
    }
    if (Array.isArray(cue.words) && cue.words.length === words.length) {
      for (let i = 0; i < cue.words.length; i += 3) {
        const grp = cue.words.slice(i, i + 3);
        if (grp.length === 0) continue;
        chunked.push({
          id: `sub_${idCounter++}`,
          start: grp[0].start,
          end: Math.max(grp[0].start + 0.15, grp[grp.length - 1].end),
          text: grp.map((g) => g.word).join(' '),
          words: grp,
        });
      }
      continue;
    }
    const numParts = Math.ceil(words.length / 3);
    const partDur = (cue.end - cue.start) / numParts;
    for (let p = 0; p < numParts; p++) {
      const sliceWords = words.slice(p * 3, (p + 1) * 3);
      if (sliceWords.length === 0) continue;
      const pStart = cue.start + p * partDur;
      const pEnd = p === numParts - 1 ? cue.end : cue.start + (p + 1) * partDur - 0.03;
      if (pEnd > pStart + 0.1) {
        chunked.push({
          id: `sub_${idCounter++}`,
          start: Math.round(pStart * 100) / 100,
          end: Math.round(pEnd * 100) / 100,
          text: sliceWords.join(' '),
        });
      }
    }
  }
  return normalizeTimelineCues(chunked).slice(0, 260);
}

/**
 * Otomatis menggeser start_sec & end_sec ke batas awal/akhir kalimat yang bersih (jeda >= 0.35d atau [.!?])
 * agar klip TIDAK pernah mulai di tengah kata terakhir kalimat sebelumnya (misal "matang." / "ya.")!
 */
function snapClipBoundsToTranscript(transcript, rawStart, rawEnd, durationSec, minSec, maxSec) {
  if (!Array.isArray(transcript) || transcript.length < 3) {
    return { start: rawStart, end: rawEnd };
  }
  let bestStart = rawStart;
  let bestStartDist = Infinity;
  for (let i = 0; i < transcript.length; i++) {
    const c = transcript[i];
    if (c.start < rawStart - 3.5 || c.start > rawStart + 4.5) continue;
    const prev = i > 0 ? transcript[i - 1] : null;
    const isSentenceStart =
      !prev || c.start - prev.end >= 0.32 || /[.!?]$/.test(String(prev.text || '').trim());
    if (isSentenceStart) {
      const dist = Math.abs(c.start - rawStart);
      if (dist < bestStartDist) {
        bestStartDist = dist;
        bestStart = c.start;
      }
    }
  }

  let bestEnd = rawEnd;
  let bestEndDist = Infinity;
  for (let i = 0; i < transcript.length; i++) {
    const c = transcript[i];
    if (c.end < rawEnd - 4.0 || c.end > rawEnd + 4.5) continue;
    const next = i + 1 < transcript.length ? transcript[i + 1] : null;
    const isSentenceEnd =
      !next || next.start - c.end >= 0.32 || /[.!?]$/.test(String(c.text || '').trim());
    if (isSentenceEnd && c.end - bestStart >= minSec - 2 && c.end - bestStart <= maxSec + 10) {
      const dist = Math.abs(c.end - rawEnd);
      if (dist < bestEndDist) {
        bestEndDist = dist;
        bestEnd = c.end;
      }
    }
  }

  return {
    start: Math.max(0, Math.round(bestStart * 10) / 10),
    end: Math.min(durationSec, Math.max(bestStart + 8, Math.round(bestEnd * 10) / 10)),
  };
}

/**
 * Untuk video super panjang (1–5 jam livestream!), pilih 12 jendela 90-detik TERBAIK tersebar di seluruh durasi
 * berdasarkan heatmap + kepadatan tawa/reaksi/kata kunci agar AI Director membaca momen terbaik dari AWAL s.d. AKHIR!
 */
function resolveLengthRange(clipLength, totalDur) {
  const isLongForm = totalDur >= 900;
  const ranges = {
    short: { minSec: 12, maxSec: 30, targetSec: 22, label: '12–30 detik (singkat & padat)' },
    medium: { minSec: 30, maxSec: 60, targetSec: 45, label: '30–60 detik (standar TikTok/Reels/Shorts)' },
    long: { minSec: 60, maxSec: 90, targetSec: 75, label: '60–90 detik (1–1,5 menit, cocok monetisasi >1 menit)' },
    xl: { minSec: 90, maxSec: 180, targetSec: 130, label: '90–180 detik (1,5–3 menit cerita/podcast mendalam)' },
    auto: isLongForm
      ? { minSec: 35, maxSec: 165, targetSec: 80, label: '35–165 detik (adaptif: 40–60d untuk punchline cepat, 90–165d untuk cerita/podcast utuh sampai reveal)' }
      : { minSec: 20, maxSec: 65, targetSec: 40, label: '20–65 detik (otomatis sesuai alur momen)' },
  };
  const chosen = ranges[clipLength] || ranges.auto;
  const maxSafe = Math.max(8, Math.min(chosen.maxSec, totalDur));
  const minSafe = Math.max(5, Math.min(chosen.minSec, maxSafe - 2));
  const targetSafe = Math.max(minSafe, Math.min(maxSafe, chosen.targetSec));
  return { minSec: minSafe, maxSec: maxSafe, targetSec: targetSafe, label: chosen.label };
}

function buildSmartTranscriptDigest(transcript, heatmap, durationSec, clipFocus, customPrompt, maxClipSec = 60) {
  const fullTextLines = transcript
    .filter((c) => c.text || c.hasReaction)
    .map((c) => `[${Math.floor(c.start)}s] ${c.hasReaction ? '(TAWA/REAKSI) ' : ''}${c.text}`);
  const joined = fullTextLines.join('\n');

  if (joined.length <= 38000) {
    return joined;
  }

  const bucketSec = maxClipSec >= 90 ? 180 : maxClipSec >= 60 ? 110 : 75;
  const numBuckets = Math.ceil(durationSec / bucketSec);
  const buckets = [];
  const promptWords = String(customPrompt || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  for (let b = 0; b < numBuckets; b++) {
    const bStart = b * bucketSec;
    const bEnd = Math.min(durationSec, (b + 1) * bucketSec);
    const cues = transcript.filter((c) => c.start >= bStart && c.start < bEnd);
    if (cues.length < 3) continue;
    const text = cues.map((c) => c.text).join(' ').toLowerCase();

    let score = 0;
    const reactions = cues.filter((c) => c.hasReaction).length;
    score += reactions * 20;

    // Heatmap overlap
    for (const h of heatmap || []) {
      if (Number(h.end_time) > bStart && Number(h.start_time) < bEnd) {
        score += Number(h.value || 0) * 35;
      }
    }
    const kwPool =
      clipFocus === 'funny'
        ? FUNNY_KEYWORDS
        : clipFocus === 'informative'
          ? INFORMATIVE_KEYWORDS
          : clipFocus === 'debate'
            ? DEBATE_KEYWORDS
            : [...FUNNY_KEYWORDS, ...INFORMATIVE_KEYWORDS, ...DEBATE_KEYWORDS];

    for (const kw of kwPool) if (text.includes(kw)) score += 6;
    for (const pw of promptWords) if (text.includes(pw)) score += 25;
    // Bonus kepadatan percakapan (seru / cepat)
    score += Math.min(18, cues.length * 0.45);
    // Hindari menit awal/akhir intro/outro
    if (b === 0 || b === numBuckets - 1) score -= 12;

    buckets.push({ bStart, bEnd, cues, score });
  }

  buckets.sort((a, b) => b.score - a.score);
  const topBuckets = buckets.slice(0, 14).sort((a, b) => a.bStart - b.bStart);

  return topBuckets
    .map((bk) => {
      const header = `--- SEGMEN ${Math.floor(bk.bStart)}s s/d ${Math.floor(bk.bEnd)}s ---`;
      const body = bk.cues
        .map((c) => `[${Math.floor(c.start)}s] ${c.hasReaction ? '(TAWA/REAKSI) ' : ''}${c.text}`)
        .join('\n');
      return `${header}\n${body}`;
    })
    .join('\n\n')
    .slice(0, 38000);
}

function getPresetEditConfig(presetName) {
  switch (presetName) {
    case 'podcast_pro':
      return {
        // Default aman untuk semua podcast multi-cam (campuran 1-shot close-up + 2-shot lebar seperti Raditya Dika / Deddy):
        // 9:16 Blur BG Penuh tidak pernah memotong wajah speaker di tengah! User tetap bisa 1-klik Split 2 / Close-Up di Studio.
        cropMode: 'fit',
        subtitleStyle: 'podcast_clean',
        edit_config: {
          colorPreset: 'cinema',
          speed: 1,
          subScale: 1,
          subPosition: 'bottom',
          subOffsetSec: 0,
          highlightColor: 'white',
          karaokeMode: false,
          titlePosition: 'hidden',
          titleTiming: 'hidden',
          cameraStyle: 'static',
          vignette: true,
          progressBar: false,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
    case 'podcast_closeup':
      return {
        cropMode: 'center',
        subtitleStyle: 'podcast_clean',
        edit_config: {
          colorPreset: 'crisp',
          speed: 1,
          subScale: 1.05,
          subPosition: 'middle',
          subOffsetSec: 0,
          highlightColor: 'green',
          karaokeMode: false,
          titlePosition: 'hidden',
          titleTiming: 'hidden',
          cameraStyle: 'auto_track',
          vignette: false,
          progressBar: false,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
    case 'story_edukasi':
      return {
        cropMode: 'fit',
        subtitleStyle: 'hormozi',
        edit_config: {
          colorPreset: 'crisp',
          speed: 1.05,
          subScale: 1,
          subPosition: 'bottom',
          subOffsetSec: 0,
          highlightColor: 'yellow',
          karaokeMode: true,
          titlePosition: 'auto',
          titleTiming: 'hook3s',
          cameraStyle: 'static',
          vignette: false,
          progressBar: true,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
    case 'debat_opini':
      return {
        cropMode: 'fit',
        subtitleStyle: 'podcast',
        edit_config: {
          colorPreset: 'crisp',
          speed: 1.05,
          subScale: 1,
          subPosition: 'bottom',
          subOffsetSec: 0,
          highlightColor: 'yellow',
          karaokeMode: false,
          titlePosition: 'auto',
          titleTiming: 'hook3s',
          cameraStyle: 'static',
          vignette: true,
          progressBar: true,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
    case 'raw_clean':
      return {
        cropMode: 'center',
        subtitleStyle: 'none',
        edit_config: {
          colorPreset: 'natural',
          speed: 1,
          subScale: 1,
          subPosition: 'bottom',
          subOffsetSec: 0,
          highlightColor: 'white',
          titlePosition: 'hidden',
          titleTiming: 'hidden',
          cameraStyle: 'static',
          vignette: false,
          progressBar: false,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
    case 'gaming_pov':
    default:
      return {
        cropMode: 'fit',
        subtitleStyle: 'pov',
        edit_config: {
          colorPreset: 'vivid',
          speed: 1,
          subScale: 1,
          subPosition: 'bottom',
          subOffsetSec: 0,
          highlightColor: 'yellow',
          titlePosition: 'auto',
          titleTiming: 'full',
          cameraStyle: 'static',
          vignette: false,
          progressBar: false,
          letterbox: false,
          creatorHandle: '',
          mirror: false,
          fadeInOut: true,
          voiceBoost: true,
        },
      };
  }
}

function inferLocalContentProfile({ videoTitle, channelName, description, tags, ytCategory, engine }) {
  const blob = `${channelName} ${videoTitle} ${ytCategory} ${(tags || []).join(' ')} ${(description || '').slice(0, 400)}`.toLowerCase();

  let contentType = 'Hiburan & Sorotan';
  let creatorStyle = 'Konten kreator YouTube dengan segmen utama yang cocok dipotong menjadi klip pendek.';
  let clipStrategy = 'Mengambil puncak Most-Replayed dan segmen percakapan paling padat dari transkrip.';
  let editPreset = 'gaming_pov';

  if (/(windah|miawaug|gaming|game|horror|horor|minecraft|gta|valorant|mobile legends|mlbb|stream|live|malam sama|bocil|roblox)/i.test(blob)) {
    contentType = 'Gaming & Livestream';
    creatorStyle = `${channelName || 'Streamer ini'} dikenal dengan konten gameplay interaktif, reaksi spontan, dan momen tak terduga bersama penonton.`;
    clipStrategy = 'Prioritaskan momen kaget/jumpscare lucu, reaksi absurd, salah paham kocak, dan puncak Most-Replayed dengan format 9:16 Blur BG + judul POV.';
    editPreset = 'gaming_pov';
  } else if (/(podcast|podhub|close the door|pwk|raditya|raymond|timothy|deddy|vindes|obrolan|bincang|wawancara|bisnis|saham|investasi|keuangan|ft\.|pasangan)/i.test(blob)) {
    contentType = 'Podcast & Diskusi';
    creatorStyle = `${channelName || 'Kreator ini'} menyajikan obrolan mendalam, argumen kuat, cerita pengalaman, dan punchline cerdas.`;
    clipStrategy = 'Prioritaskan argumen tajam atau momen reaksi antar pembicara menggunakan Multi-Cam Podcast (Split + Close-Up), vignette studio, dan subtitle Podcast Clean tanpa judul atas mengganggu.';
    editPreset = 'podcast_pro';
  } else if (/(marvel|avengers|film|movie|anime|review|sinopsis|alur cerita|ending|teori|penjelasan)/i.test(blob)) {
    contentType = 'Review & Analisis Pop Culture';
    creatorStyle = `${channelName || 'Kreator ini'} membahas teori, detail tersembunyi, dan bedah alur cerita secara terstruktur.`;
    clipStrategy = 'Prioritaskan plot twist & fakta menarik dengan Hook 3 detik awal, Slow Zoom, dan Progress Bar retensi.';
    editPreset = 'story_edukasi';
  } else if (/(tutorial|cara|tips|belajar|coding|edukasi|fisika|sejarah|sains|dokter|kesehatan|produktif)/i.test(blob)) {
    contentType = 'Edukasi & Tutorial';
    creatorStyle = `${channelName || 'Kreator ini'} fokus membagikan pengetahuan praktis, langkah konkret, dan wawasan bernilai tinggi.`;
    clipStrategy = 'Prioritaskan poin actionable & rangkuman tuntas dengan kecepatan 1.08x, Hook 3 detik awal, dan Progress Bar.';
    editPreset = 'story_edukasi';
  }

  const presetObj = getPresetEditConfig(editPreset);

  return {
    creator_name: channelName || 'Kreator YouTube',
    creator_style: creatorStyle,
    content_type: contentType,
    video_summary: `Video "${videoTitle}" (${contentType}). Aktifkan AI Director di Pengaturan untuk ringkasan mendalam berbasis AI.`,
    clip_strategy: clipStrategy,
    editPreset,
    defaultStyle: presetObj.subtitleStyle,
    defaultCrop: presetObj.cropMode,
    defaultEditConfig: presetObj.edit_config,
    engine,
  };
}

async function analyzeClipsWithLLM({
  videoTitle,
  channelName = '',
  description = '',
  tags = [],
  ytCategory = '',
  chapters = [],
  durationSec,
  transcript,
  heatmap,
  clipFocus = 'auto',
  clipLength = 'auto',
  customPrompt = '',
  apiKey,
  provider = 'gemini',
}) {
  if (!apiKey) return null;
  const hasTranscript = Array.isArray(transcript) && transcript.length >= 3;
  const hasSignals = hasTranscript || (Array.isArray(heatmap) && heatmap.length > 0) || (Array.isArray(chapters) && chapters.length > 0);
  if (!hasSignals) return null;

  const lenRange = resolveLengthRange(clipLength, durationSec);
  const transcriptDigest = hasTranscript
    ? buildSmartTranscriptDigest(transcript, heatmap, durationSec, clipFocus, customPrompt, lenRange.maxSec)
    : '(Transkrip publik tidak tersedia untuk video ini. Gunakan metadata kreator, deskripsi, chapters, dan puncak Most-Replayed untuk memilih momen terbaik.)';
  const peaks = findDistinctHeatmapPeaks(heatmap, 25);
  const peaksSummary =
    peaks.length > 0
      ? peaks.map((p) => `${Math.round(p.start)}s (${Math.round(p.value * 100)}%)`).join(', ')
      : 'Tidak tersedia';
  const chaptersSummary =
    Array.isArray(chapters) && chapters.length > 0
      ? chapters
          .slice(0, 20)
          .map((ch) => `[${Math.round(Number(ch.start_time || 0))}s] ${ch.title}`)
          .join(' | ')
      : 'Tidak ada';

  const focusMap = {
    auto: 'OTOMATIS BERDASARKAN KREATOR & KONTEN: Identifikasi dulu siapa YouTuber/kreator ini dan gaya khas kontennya! Misal: jika Windah Basudara / streamer gaming horor-komedi -> cari momen paling kocak, kaget/jumpscare lucu, interaksi chat absurd, atau plot twist kocak. Jika Raditya Dika / Raymond Chin / podcast bisnis -> cari insight tajam, punchline cerdas, atau opini berani. Jika review film/anime -> cari teori/fakta paling bikin penasaran.',
    funny: 'PRIORITAS UTAMA: Cari momen paling LUCU, absurd, kaget, salah paham, roasting, atau setup-punchline yang benar-benar bikin ketawa!',
    informative: 'PRIORITAS UTAMA: Cari momen paling INFORMATIF, edukatif, tips konkret, fakta mengejutkan, atau penjelasan daging yang layak di-save.',
    debate: 'PRIORITAS UTAMA: Cari opini paling BERANI, fakta pahit, atau argumen tajam yang memancing diskusi di komentar.',
  };

  const targetClipRange = durationSec >= 1800 ? '8–10' : durationSec >= 600 ? '6–8' : '4–6';
  const prompt = `Kamu adalah Senior Clipper & Creative Director TikTok/Reels/Shorts profesional di Indonesia (berpengalaman memotong klip kreator besar seperti Windah Basudara, Raditya Dika, Raymond Chin, Deddy Corbuzier, Podhub, PWK, dan channel review/edukasi).

TUGAS 2 TAHAP:
TAHAP 1 — KENALI KREATOR & KONTEKS VIDEO ("content_profile"):
Baca nama channel, judul, kategori, tags, deskripsi, dan transkrip. Tentukan:
- Siapa YouTuber/kreator ini dan rata-rata jenis konten + ciri khas mereka (gaya bicara, humor, audiens).
- Video spesifik ini tentang apa (game apa / topik apa / bintang tamu siapa / konflik utama apa).
- Berdasarkan profil kreator & isi video itu, strategi klip jenis apa yang PALING dicari penonton TikTok/Reels/Shorts mereka.

TAHAP 2 — PILIH ${targetClipRange} KLIP TERBAIK SESUAI STRATEGI TAHAP 1 ("clips"):
Jangan pernah mengambil potongan random! Pastikan memilih minimal ${durationSec >= 1200 ? 7 : 4} klip berbeda yang tersebar di seluruh video. Setiap klip wajib memiliki setup -> klimaks/punchline/kesimpulan yang utuh.

=== METADATA VIDEO ===
Channel / YouTuber: "${channelName || 'Tidak diketahui'}"
Judul Video: "${videoTitle}"
Kategori YouTube: "${ytCategory || 'Umum'}"
Tags / Kata Kunci: ${tags.length > 0 ? tags.slice(0, 12).join(', ') : 'Tidak ada'}
Deskripsi Singkat: "${String(description || '').replace(/\s+/g, ' ').slice(0, 650)}"
Chapters: ${chaptersSummary}
Durasi Total: ${Math.round(durationSec)} detik
Target Durasi Setiap Klip: WAJIB sekitar ${lenRange.label} (end_sec - start_sec antara ${lenRange.minSec} sampai ${lenRange.maxSec} detik!)
Puncak Most-Replayed YouTube: ${peaksSummary}
Fokus Pilihan User: ${focusMap[clipFocus] || focusMap.auto}
${customPrompt ? `Permintaan Khusus User: "${customPrompt}"` : ''}

ATURAN KETAT CLIPPER PROFESIONAL (STANDAR FYP TIKTOK/REELS INDONESIA):
1. KRITERIA MOMEN VIRAL WAJIB — Pilih HANYA momen yang punya minimal 2 dari 4 pemicu ini:
   a) OPEN LOOP / CURIOSITY GAP di 5–10 detik awal (misal: "ini aku sebut judul lah...", "pertama kali seumur hidup aku...", "ada satu hal yang bikin gua kaget...") sehingga penonton wajib nonton sampai reveal di akhir!
   b) PENGAKUAN BLAK-BLAKAN / NAMEDROP / KONTROVERSI (berani menyebut nama/judul/kasus spesifik, pengakuan jujur ekstrem, cerita pengalaman nyata yang tak terduga).
   c) TEORI / INSIGHT MIND-BLOWING / OPINI TAJAM (argumen cerdas atau teori segar yang bikin penonton mikir & komen).
   d) REAKSI SPONTAN / KOMEDI / PLOT TWIST (tawa pecah, tebak-tebakan seru, atau punchline cerdas antar host).
   DILARANG mengambil intro basa-basi, iklan/sponsor, salam pembuka, atau obrolan datar tanpa konflik/reveal!
2. ATURAN CERITA UTUH (ANTI-POTONG TENGAH JALAN): Jika sebuah cerita/argumen baru sampai ke reveal atau punchline setelah 90–160 detik (selama masih dalam batas target durasi ${lenRange.minSec}–${lenRange.maxSec} detik), BIARKAN klip berjalan utuh sampai punchline selesai! Jangan potong paksa di 40 detik saat ceritanya belum klimaks.
3. Pilih "edit_preset" yang PALING SESUAI dengan gaya kamera & konten video ini:
   - "podcast_pro": Untuk podcast 2-shot lebar (2 orang duduk kiri-kanan bersamaan). Otomatis Split 2 Pembicara + subtitle Podcast Clean putih di tengah.
   - "podcast_closeup": Untuk podcast multi-cam dengan sudut kamera close-up 1 pembicara bergantian (seperti Close The Door / Deddy Corbuzier). Otomatis 9:16 Penuh (center), tanpa zoom, dan subtitle Neon Hijau tegas di tengah dada!
   - "gaming_pov": Untuk gaming / livestream / komedi reaksi (seperti Windah Basudara, MiawAug). Otomatis pakai 9:16 Blur BG Penuh, warna Vivid, judul atas POV sepanjang klip, dan subtitle rapi di bawah!
   - "story_edukasi": Untuk review film, teori, tutorial, edukasi, dan storytelling. Otomatis judul Hook 3 detik awal, Progress Bar retensi, dan subtitle Hormozi!
   - "debat_opini": Untuk opini tajam, bisnis, finansial, atau debat. Otomatis judul Hook 3 detik awal, Podcast Kinetic, dan Progress Bar!
4. Buatkan "top_title" (4–8 kata menarik TANPA emoji seperti 😭😂🔥). Untuk "podcast_pro" dan "podcast_closeup" tetap isi "top_title" sebagai opsi cadangan, meski secara default disembunyikan agar frame bersih seperti clipper podcast pro.
5. Durasi setiap klip HARUS mengikuti target user: ${lenRange.minSec} sampai ${lenRange.maxSec} detik, dan antar klip TIDAK boleh tumpang tindih.
6. start_sec HARUS mulai tepat di awal kalimat pemicu (hook/setup), dan end_sec HARUS selesai tepat setelah reveal/punchline/reaksi tuntas.
7. Di "viral_reason", jelaskan SECARA SPESIFIK: (a) Hook pembukanya apa, (b) Reveal/klimaksnya apa, dan (c) Kenapa audiens ${channelName || 'kreator ini'} bakal nonton sampai habis / komen / share.

Balas HANYA JSON valid:
{
  "content_profile": {
    "creator_name": "Nama YouTuber / Channel",
    "creator_style": "1 kalimat tentang ciri khas & rata-rata konten kreator ini",
    "content_type": "Kategori spesifik (misal: Gaming Horor & Komedi / Podcast Bisnis / Review Film)",
    "video_summary": "1-2 kalimat ringkas tentang isi video ini",
    "clip_strategy": "1-2 kalimat strategi momen & gaya editan (multi-cam/zoom/POV) yang paling tepat untuk kreator ini"
  },
  "clips": [
    {
      "title": "Judul spesifik dan menarik dalam Bahasa Indonesia",
      "top_title": "Judul atas singkat 4-8 kata TANPA emoji",
      "category": "Lucu | Informatif | Opini & Debat | Jumpscare | Plot Twist | Cerita",
      "edit_preset": "podcast_pro | podcast_closeup | gaming_pov | story_edukasi | debat_opini",
      "start_sec": 120,
      "end_sec": 155,
      "viral_score": 95,
      "hook_score": 96,
      "retention_score": 93,
      "share_score": 94,
      "social_caption": "Caption singkat siap posting untuk TikTok/Reels + 4 hashtag relevan",
      "viral_reason": "Penjelasan spesifik isi momen & kenapa audiens kreator ini bakal suka/share"
    }
  ]
}

TRANSKRIP VIDEO:
${transcriptDigest}`;

  const { text: rawJsonText, modelUsed } = await callLLMJson({ apiKey, provider, prompt, timeoutMs: 45000 });
  const parsed = safeParseJsonObject(rawJsonText);
  const items = Array.isArray(parsed?.clips) ? parsed.clips : [];
  if (items.length === 0) return null;

  const rawProfile = parsed?.content_profile || {};
  const analysis = {
    creator_name: stripEmoji(String(rawProfile.creator_name || channelName || 'Kreator YouTube')).slice(0, 80),
    creator_style: stripEmoji(String(rawProfile.creator_style || '')).slice(0, 220),
    content_type: stripEmoji(String(rawProfile.content_type || ytCategory || 'Konten YouTube')).slice(0, 60),
    video_summary: stripEmoji(String(rawProfile.video_summary || '')).slice(0, 320),
    clip_strategy: stripEmoji(String(rawProfile.clip_strategy || '')).slice(0, 320),
    engine: modelUsed,
  };

  const clips = items
    .map((item) => {
      const rawS = Math.max(0, Math.min(durationSec - lenRange.minSec, Number(item.start_sec) || 0));
      const rawEnd = Number(item.end_sec) || rawS + lenRange.targetSec;
      const clampedE = Math.min(durationSec, Math.max(rawS + lenRange.minSec, Math.min(rawS + lenRange.maxSec + 5, rawEnd)));
      const snapped = snapClipBoundsToTranscript(transcript, rawS, clampedE, durationSec, lenRange.minSec, lenRange.maxSec);
      const s = snapped.start;
      const e = snapped.end;
      const subs = sliceTranscriptForClip(transcript, s, e);
      const presetKey = ['podcast_pro', 'podcast_closeup', 'gaming_pov', 'story_edukasi', 'debat_opini', 'raw_clean'].includes(item.edit_preset)
        ? item.edit_preset
        : item.category === 'Lucu' || item.category === 'Jumpscare'
          ? 'gaming_pov'
          : item.category === 'Opini & Debat'
            ? 'debat_opini'
            : 'story_edukasi';
      const preset = getPresetEditConfig(presetKey);

      const topTitle = stripEmoji(String(item.top_title || item.pov_caption || item.title || '').trim()).slice(0, 62);
      const vScore = Math.max(76, Math.min(99, Math.round(Number(item.viral_score) || 91)));
      const scoreBreakdown = {
        hook: Math.max(70, Math.min(99, Math.round(Number(item.hook_score) || vScore))),
        retention: Math.max(70, Math.min(99, Math.round(Number(item.retention_score) || vScore - 2))),
        shareability: Math.max(70, Math.min(99, Math.round(Number(item.share_score) || vScore - 1))),
      };

      return {
        title: stripEmoji(String(item.title || 'Klip AI Pilihan')).slice(0, 72),
        hook_text: topTitle,
        category: String(item.category || 'Sorotan'),
        start_sec: Math.round(s * 10) / 10,
        end_sec: Math.round(e * 10) / 10,
        aspect_ratio: '9:16',
        crop_mode: preset.cropMode,
        subtitle_style: preset.subtitleStyle,
        enable_zoom: preset.edit_config.cameraStyle === 'punch_zoom' ? 1 : 0,
        edit_config: preset.edit_config,
        subtitles: subs,
        viral_score: vScore,
        score_breakdown: scoreBreakdown,
        social_caption: String(item.social_caption || `${topTitle} #cobaklip #fyp #shorts`).slice(0, 260),
        viral_reason: `${modelUsed} • ${String(item.viral_reason || 'Momen pilihan AI dengan alur lengkap.')}`,
      };
    })
    .slice(0, 12);

  return { clips, analysis, modelUsed };
}

async function analyzeYoutubeDirectWithGemini({
  videoUrl,
  videoTitle,
  channelName = '',
  durationSec = 0,
  heatmap = [],
  clipFocus = 'auto',
  clipLength = 'auto',
  customPrompt = '',
  scanStartSec = 0,
  scanEndSec = 0,
  apiKey,
}) {
  if (!apiKey || !videoUrl || apiKey.startsWith('gsk_') || apiKey.startsWith('sk-')) return null;

  const lenRange = resolveLengthRange(clipLength, Math.max(durationSec || 600, 60));
  const focusNote =
    clipFocus === 'funny'
      ? 'PRIORITAS UTAMA: Cari momen paling LUCU, absurd, kaget, salah paham, roasting, atau blunder kocak!'
      : clipFocus === 'informative'
        ? 'PRIORITAS UTAMA: Cari momen paling INFORMATIF, edukatif, tips konkret, fakta mengejutkan, atau penjelasan daging.'
        : clipFocus === 'debate'
          ? 'PRIORITAS UTAMA: Cari opini paling BERANI, fakta pahit, atau argumen tajam yang memancing komentar.'
          : 'OTOMATIS SESUAI KREATOR: Kenali siapa kreator/YouTuber-nya dan ambil momen yang paling dicari audiens mereka (misal Windah = momen lucu/kaget/absurd; Podcast = pengakuan blak-blakan/namedrop/open loop penasaran/argumen tajam/cerita kocak; Review = plot twist/fakta unik).';

  const makePrompt = (winNote = '') => `Kamu adalah Senior Clipper TikTok/Reels/Shorts profesional di Indonesia.
TONTON & DENGARKAN video YouTube yang dilampirkan ini secara langsung!
${winNote}

Metadata awal:
- Channel / YouTuber: "${channelName || 'Kenali dari video'}"
- Judul Video: "${videoTitle}"
- Target durasi tiap klip: sekitar ${lenRange.minSec}–${lenRange.maxSec} detik (boleh 90–165 detik jika sebuah cerita/pengakuan butuh alur utuh sampai reveal/punchline!)
- Fokus user: ${focusNote}
${customPrompt ? `- Permintaan khusus user: "${customPrompt}"` : ''}

TUGAS WAJIB (STANDAR VIRAL FYP INDONESIA):
1. Tentukan durasi asli video ini dalam detik ("video_duration_sec").
2. Buat "content_profile" berisi: siapa YouTuber/kreator-nya, gaya khas kontennya, kategori konten, ringkasan isi video ini, dan strategi klip terbaik.
3. Pilih 4–6 momen TERBAIK yang benar-benar terjadi di jendela video ini (usahakan minimal 4 klip berbeda, tersebar, tidak tumpang tindih!) — WAJIB memiliki minimal 2 pemicu viral:
   - Open Loop / Rasa Penasaran di 5–10 detik awal (contoh: "ini aku sebut judul lah...", "pertama kali seumur hidup...", "ada satu fakta mengejutkan...").
   - Pengakuan jujur/ekstrem, berani sebut nama/judul/kasus spesifik (namedrop), teori mind-blowing, debat tajam, atau punchline tawa spontan.
   - CERITA UTUH: Mulai tepat di kalimat pemicu (hook) dan akhiri tepat setelah reveal/punchline tuntas — JANGAN potong di tengah cerita sebelum klimaks!
   - DILARANG memilih intro basa-basi, iklan/sponsor, atau memberi judul generik seperti "Sorotan #1"!
4. Untuk SETIAP klip:
   - Tulis "title" & "top_title" spesifik (4–8 kata natural TANPA emoji) sesuai kejadian nyata di menit tersebut.
   - Pilih "edit_preset" sesuai sudut kamera yang kamu LIHAT di video:
     * "podcast_closeup" jika kamera podcast menyorot 1 pembicara close-up bergantian di tengah layar (seperti Close The Door / Deddy Corbuzier) -> otomatis 9:16 Penuh + subtitle Hijau Neon di tengah dada tanpa zoom!
     * "podcast_pro" jika kamera podcast adalah 2-shot lebar (2 orang duduk kiri & kanan bersamaan) -> otomatis Split 2 Pembicara atas-bawah + subtitle putih bersih di tengah!
     * "gaming_pov" (gaming/livestream), "story_edukasi" (review/edukasi/cerita), atau "debat_opini" (opini/bisnis).
   - Sertakan "subtitles" hasil transkripsi AKURAT ucapan di dalam klip tersebut yang MENCAKUP SELURUH DURASI KLIP (1 baris setiap 2–3 detik, timestamp start & end relatif mulai dari 0.0 sampai akhir klip, 2–5 kata per baris, sinkron tepat dengan suara, tidak tumpang tindih!).

Balas HANYA JSON valid:
{
  "video_duration_sec": 1200,
  "content_profile": {
    "creator_name": "Nama YouTuber",
    "creator_style": "1 kalimat ciri khas kreator ini",
    "content_type": "Kategori spesifik",
    "video_summary": "1-2 kalimat isi video ini",
    "clip_strategy": "1-2 kalimat strategi klip terbaik"
  },
  "clips": [
    {
      "title": "Judul spesifik dan menarik dalam Bahasa Indonesia",
      "top_title": "Judul atas singkat 4-8 kata TANPA emoji",
      "category": "Lucu | Informatif | Opini & Debat | Jumpscare | Plot Twist | Cerita",
      "edit_preset": "podcast_pro | podcast_closeup | gaming_pov | story_edukasi | debat_opini",
      "start_sec": 120,
      "end_sec": 215,
      "viral_score": 95,
      "hook_score": 96,
      "retention_score": 93,
      "share_score": 94,
      "social_caption": "Caption siap posting + 4 hashtag relevan",
      "viral_reason": "Hook pembuka + reveal/klimaks + alasan spesifik layak FYP",
      "subtitles": [
        { "start": 0.2, "end": 2.4, "text": "Teks ucapan pertama di klip" }
      ]
    }
  ]
}`;

  const hasCustomWindow = Number(scanEndSec) > Number(scanStartSec) + 15;
  const shouldTripleScan = !hasCustomWindow && durationSec >= 2400;
  const shouldDualScan = !hasCustomWindow && !shouldTripleScan && durationSec >= 1350;
  const scanJobs = [];

  if (shouldTripleScan) {
    // 3 Jendela Paralel (Awal, Tengah, Akhir) untuk podcast/livestream >= 40 menit -> menghasilkan 8–10 klip viral tersebar merata!
    const midStart = Math.floor(durationSec * 0.36);
    const midEnd = Math.min(Math.ceil(durationSec), midStart + 1100);
    const endStart = Math.max(midEnd - 60, Math.floor(durationSec - 1150));
    const endEnd = Math.ceil(durationSec);
    scanJobs.push(
      { s: 0, e: 1150, note: 'Jendela scan 1 (Awal): detik 0s sampai 1150s.' },
      { s: midStart, e: midEnd, note: `Jendela scan 2 (Tengah): detik ${midStart}s sampai ${midEnd}s (kembalikan start_sec/end_sec absolut antara ${midStart} dan ${midEnd}).` },
      { s: endStart, e: endEnd, note: `Jendela scan 3 (Akhir): detik ${endStart}s sampai ${endEnd}s (kembalikan start_sec/end_sec absolut antara ${endStart} dan ${endEnd}).` }
    );
  } else if (shouldDualScan) {
    scanJobs.push({
      s: 0,
      e: 1150,
      note: 'Jendela scan 1 (Awal): menit 0:00 sampai 19:10.',
    });
    const latePeaks = findDistinctHeatmapPeaks(
      (heatmap || []).filter((h) => Number(h.start_time || 0) >= 1150),
      60
    );
    let win2Start = Math.max(1150, Math.floor(durationSec - 1150));
    let win2End = Math.ceil(durationSec);
    if (latePeaks.length > 0) {
      const peakSec = Math.floor(latePeaks[0].start);
      win2Start = Math.max(1150, peakSec - 540);
      win2End = Math.min(Math.ceil(durationSec), win2Start + 1150);
    }
    scanJobs.push({
      s: win2Start,
      e: win2End,
      note: `Jendela scan 2 (Akhir): detik ${win2Start}s sampai ${win2End}s (kembalikan start_sec/end_sec absolut antara ${win2Start} dan ${win2End}).`,
    });
  } else {
    scanJobs.push({
      s: Number(scanStartSec) || 0,
      e: Number(scanEndSec) || 0,
      note: '',
    });
  }

  const settled = await Promise.allSettled(
    scanJobs.map((job) =>
      callGeminiYoutubeVideoJson({
        apiKey,
        videoUrl,
        prompt: makePrompt(job.note),
        durationSec,
        scanStartSec: job.s,
        scanEndSec: job.e,
        timeoutMs: 36000,
      }).then((res) => ({ ...res, job }))
    )
  );

  const succeeded = settled.filter((r) => r.status === 'fulfilled' && r.value?.text).map((r) => r.value);
  if (succeeded.length === 0) {
    const firstErr = settled.find((r) => r.status === 'rejected');
    if (firstErr && firstErr.status === 'rejected') throw firstErr.reason;
    return null;
  }

  let detectedDuration = Math.max(durationSec || 0, 60);
  let primaryProfile = {};
  let modelUsed = succeeded[0].modelUsed;
  const mergedItems = [];

  for (const okRes of succeeded) {
    const parsed = safeParseJsonObject(okRes.text);
    if (!parsed) continue;
    detectedDuration = Math.max(detectedDuration, Number(parsed?.video_duration_sec) || 0);
    if (!primaryProfile.creator_name && parsed?.content_profile) {
      primaryProfile = parsed.content_profile;
    }
    const items = Array.isArray(parsed?.clips) ? parsed.clips : [];
    for (const item of items) {
      let s = Number(item.start_sec) || 0;
      let e = Number(item.end_sec) || s + lenRange.targetSec;
      // Jika Gemini mengembalikan timestamp relatif untuk jendela ke-2/ke-3, konversi otomatis ke absolut
      if (okRes.job.s >= 600 && s < okRes.job.s - 60 && e <= 1260) {
        s += okRes.job.s;
        e += okRes.job.s;
      }
      mergedItems.push({ ...item, start_sec: s, end_sec: e });
    }
  }

  if (mergedItems.length === 0) return null;

  // Urutkan berdasarkan viral_score tertinggi & buang klip yang tumpang tindih (hingga 10 klip!)
  const maxDirectClips = shouldTripleScan ? 10 : shouldDualScan ? 8 : 6;
  mergedItems.sort((a, b) => (Number(b.viral_score) || 90) - (Number(a.viral_score) || 90));
  const uniqueItems = [];
  for (const it of mergedItems) {
    if (uniqueItems.length >= maxDirectClips) break;
    if (!uniqueItems.some((u) => Math.min(u.end_sec, it.end_sec) - Math.max(u.start_sec, it.start_sec) > 12)) {
      uniqueItems.push(it);
    }
  }

  const rawProfile = primaryProfile || {};
  const analysis = {
    creator_name: stripEmoji(String(rawProfile.creator_name || channelName || 'Kreator YouTube')).slice(0, 80),
    creator_style: stripEmoji(String(rawProfile.creator_style || '')).slice(0, 220),
    content_type: stripEmoji(String(rawProfile.content_type || 'Konten YouTube')).slice(0, 60),
    video_summary: stripEmoji(String(rawProfile.video_summary || '')).slice(0, 320),
    clip_strategy: stripEmoji(String(rawProfile.clip_strategy || '')).slice(0, 320),
    engine: succeeded.length > 1 ? `${modelUsed} (${succeeded.length}-Window Full Scan)` : modelUsed,
  };

  const clips = uniqueItems
    .map((item) => {
      const s = Math.max(0, Math.min(detectedDuration - 8, Number(item.start_sec) || 0));
      const rawEnd = Number(item.end_sec) || s + lenRange.targetSec;
      const e = Math.min(detectedDuration, Math.max(s + 8, Math.min(s + lenRange.maxSec + 15, rawEnd)));
      const presetKey = ['podcast_pro', 'podcast_closeup', 'gaming_pov', 'story_edukasi', 'debat_opini', 'raw_clean'].includes(item.edit_preset)
        ? item.edit_preset
        : 'gaming_pov';
      const preset = getPresetEditConfig(presetKey);
      const topTitle = stripEmoji(String(item.top_title || item.title || '').trim()).slice(0, 62);
      const vScore = Math.max(76, Math.min(99, Math.round(Number(item.viral_score) || 91)));
      const cleanSubs = refineAiSubtitlesForRealtime(Array.isArray(item.subtitles) ? item.subtitles : [], {
        clipDuration: Math.max(2, e - s),
        clipStartAbs: s,
        idPrefix: 'gem_sub',
        leadSec: 0.14,
      });

      return {
        title: stripEmoji(String(item.title || 'Momen Pilihan AI')).slice(0, 72),
        hook_text: topTitle,
        category: String(item.category || 'Sorotan'),
        start_sec: Math.round(s * 10) / 10,
        end_sec: Math.round(e * 10) / 10,
        aspect_ratio: '9:16',
        crop_mode: preset.cropMode,
        subtitle_style: preset.subtitleStyle,
        enable_zoom: preset.edit_config.cameraStyle === 'punch_zoom' ? 1 : 0,
        edit_config: preset.edit_config,
        subtitles: cleanSubs,
        viral_score: vScore,
        score_breakdown: {
          hook: Math.max(70, Math.min(99, Math.round(Number(item.hook_score) || vScore))),
          retention: Math.max(70, Math.min(99, Math.round(Number(item.retention_score) || vScore - 2))),
          shareability: Math.max(70, Math.min(99, Math.round(Number(item.share_score) || vScore - 1))),
        },
        social_caption: String(item.social_caption || `${topTitle} #cobaklip #fyp #shorts`).slice(0, 260),
        viral_reason: `${analysis.engine} • ${String(item.viral_reason || 'Momen pilihan AI multimodal.')}`,
      };
    })
    .slice(0, 10);

  // Auto-sinkronisasi presisi 6 detik untuk 2 klip teratas agar begitu Studio dibuka,
  // subtitle langsung terkunci real-time tanpa drift dari scan 20 menit!
  await Promise.allSettled(
    clips.slice(0, 2).map(async (cl) => {
      if (cl.end_sec - cl.start_sec > 165) return;
      const synced = await transcribeYoutubeClipWithGemini({
        videoUrl,
        apiKey,
        startSec: cl.start_sec,
        endSec: cl.end_sec,
        language: 'id',
      });
      if (synced.lines.length >= 2) {
        cl.subtitles = synced.lines;
      }
    })
  );

  return { clips, analysis, detectedDurationSec: detectedDuration, modelUsed: analysis.engine };
}

async function buildYoutubeClipsPlanRaw({
  videoUrl = '',
  videoTitle = '',
  channelName = '',
  description = '',
  tags = [],
  ytCategory = '',
  durationSec,
  chapters = [],
  heatmap = [],
  transcript = [],
  clipFocus = 'auto',
  clipLength = 'auto',
  customPrompt = '',
  scanStartSec = 0,
  scanEndSec = 0,
  aiApiKey = '',
  aiProvider = 'gemini',
}) {
  const effectiveKey = aiApiKey || process.env.GEMINI_API_KEY || '';
  const hasScanWindow = Number(scanEndSec) > Number(scanStartSec) + 15;
  const scopedTranscript = hasScanWindow
    ? (transcript || []).filter((c) => c.end > Number(scanStartSec) && c.start < Number(scanEndSec))
    : transcript || [];
  const scopedHeatmap = hasScanWindow
    ? (heatmap || []).filter((h) => Number(h.end_time) > Number(scanStartSec) && Number(h.start_time) < Number(scanEndSec))
    : heatmap || [];
  const lenRange = resolveLengthRange(clipLength, durationSec);
  let aiError = null;

  // Jalur 1: Jika transkrip ada -> analisa teks transkrip penuh + heatmap (super cepat, tahan video 4-5 jam!)
  if (effectiveKey && scopedTranscript.length >= 3) {
    try {
      const aiRes = await analyzeClipsWithLLM({
        videoTitle,
        channelName,
        description,
        tags,
        ytCategory,
        chapters,
        durationSec,
        transcript: scopedTranscript,
        heatmap: scopedHeatmap,
        clipFocus,
        clipLength,
        customPrompt: hasScanWindow
          ? `${customPrompt ? `${customPrompt}. ` : ''}Fokus HANYA pada rentang detik ${Math.floor(scanStartSec)}s sampai ${Math.ceil(scanEndSec)}s.`
          : customPrompt,
        apiKey: effectiveKey,
        provider: aiApiKey ? aiProvider : 'gemini',
      });
      if (aiRes && aiRes.clips.length > 0) {
        return { clips: aiRes.clips, analysis: aiRes.analysis, engine: aiRes.modelUsed, aiError: null };
      }
    } catch (err) {
      aiError = err.message;
      console.warn('[CobaKlip AI Director error]:', err.message);
    }
  }

  // Jalur 2 (ANTI-BLOKIR VERCEL!): Jika transkrip kosong (YouTube blokir IP cloud / tanpa CC) ->
  // Gemini langsung MENONTON & MENDENGARKAN URL YouTube di server Google!
  if (effectiveKey && videoUrl && scopedTranscript.length < 3) {
    try {
      const directRes = await analyzeYoutubeDirectWithGemini({
        videoUrl,
        videoTitle,
        channelName,
        durationSec,
        heatmap: scopedHeatmap,
        clipFocus,
        clipLength,
        customPrompt,
        scanStartSec,
        scanEndSec,
        apiKey: effectiveKey,
      });
      if (directRes && directRes.clips.length > 0) {
        return {
          clips: directRes.clips,
          analysis: directRes.analysis,
          detectedDurationSec: directRes.detectedDurationSec,
          engine: directRes.modelUsed,
          aiError: null,
        };
      }
    } catch (err) {
      aiError = err.message;
      console.warn('[CobaKlip Gemini Direct Video error]:', err.message);
    }

    // Jalur 3 (RESCUE AUDIO LOKAL / DOCKER): Jika YouTube tidak punya CC & fileUri 503/timeout,
    // unduh audio ringan 6 menit (dipusatkan ke puncak Most-Replayed tertinggi jika ada!) lalu analisa + transkrip langsung lewat Gemini Inline Audio!
    if (!process.env.VERCEL && !effectiveKey.startsWith('gsk_') && !effectiveKey.startsWith('sk-')) {
      const topHeatmapPeaks = findDistinctHeatmapPeaks(scopedHeatmap, 60);
      const winStart = hasScanWindow
        ? Math.max(0, Math.floor(Number(scanStartSec)))
        : topHeatmapPeaks.length > 0 && durationSec > 420
          ? Math.max(0, Math.min(Math.max(0, Math.floor(durationSec - 360)), Math.floor(topHeatmapPeaks[0].start - 90)))
          : durationSec > 480
            ? 60
            : 0;
      const winDur = Math.min(360, Math.max(45, (hasScanWindow ? Number(scanEndSec) : durationSec || 360) - winStart));
      const rawAudioPath = path.join(SUBS_DIR, `yta_${crypto.randomBytes(6).toString('hex')}.m4a`);
      const mp3Path = path.join(SUBS_DIR, `yta_${crypto.randomBytes(6).toString('hex')}.mp3`);
      try {
        const downloaded = await downloadYoutubeAudioSlice(videoUrl, rawAudioPath, winStart, winStart + winDur);
        if (downloaded && fs.existsSync(downloaded)) {
          await runProcess(FFMPEG_BIN, ['-y', '-i', downloaded, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '24k', mp3Path], {
            timeoutMs: 60000,
          });
          if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 1000 && fs.statSync(mp3Path).size < 16 * 1024 * 1024) {
            const b64 = fs.readFileSync(mp3Path).toString('base64');
            const audioPrompt = `Kamu adalah Senior Clipper TikTok/Reels/Shorts profesional di Indonesia.
DENGARKAN audio video "${videoTitle}" (Channel: "${channelName || 'Kreator YouTube'}") ini!
Audio ini adalah potongan ${Math.round(winDur)} detik (dimulai dari detik ${winStart}s video asli; jadi semua timestamp start_sec/end_sec yang kamu kembalikan HARUS dalam detik relatif audio ini 0 s/d ${Math.round(winDur)}).
Target durasi tiap klip: ${lenRange.minSec}–${lenRange.maxSec} detik (boleh 90–165 detik jika cerita/pengakuan butuh alur utuh sampai reveal/punchline!).
${customPrompt ? `Permintaan khusus user: "${customPrompt}"` : ''}

TUGAS WAJIB (STANDAR VIRAL FYP INDONESIA):
1. Buat "content_profile" berisi nama kreator, ciri khasnya, kategori konten, ringkasan isi audio ini, dan strategi klip.
2. Pilih 3–4 klip TERBAIK yang punya open loop penasaran, pengakuan jujur/namedrop/kontroversi, teori menarik, atau punchline tawa dengan alur UTUH dari setup sampai klimaks (DILARANG judul generik atau intro basa-basi!).
3. Pilih "edit_preset": "podcast_pro" (Split 2 Pembicara + subtitle putih bersih), "podcast_closeup" (9:16 Penuh close-up pembicara + subtitle Hijau Neon tengah gaya Close The Door), "gaming_pov", "story_edukasi", atau "debat_opini".
4. Sertakan "subtitles" hasil transkripsi AKURAT ucapan di dalam klip (1 baris setiap 2–3 detik, timestamp start/end relatif mulai dari 0.0 sampai durasi klip, 2–5 kata per baris, tidak tumpang tindih!).

Balas HANYA JSON valid:
{
  "content_profile": { "creator_name": "...", "creator_style": "...", "content_type": "...", "video_summary": "...", "clip_strategy": "..." },
  "clips": [
    {
      "title": "Judul spesifik menarik",
      "top_title": "Judul atas singkat 4-8 kata TANPA emoji",
      "category": "Lucu | Informatif | Opini & Debat | Cerita",
      "edit_preset": "podcast_pro | podcast_closeup | gaming_pov | story_edukasi | debat_opini",
      "start_sec": 15,
      "end_sec": 52,
      "viral_score": 94,
      "hook_score": 95,
      "retention_score": 92,
      "share_score": 93,
      "social_caption": "Caption siap posting + 4 hashtag",
      "viral_reason": "Alasan spesifik kejadian di momen ini",
      "subtitles": [{ "start": 0.2, "end": 2.3, "text": "Ucapan pertama di klip" }]
    }
  ]
}`;
            for (const m of ['gemini-flash-latest', 'gemini-3.1-flash-lite']) {
              const r = await fetchGeminiUrl(
                `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(effectiveKey)}`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/mp3', data: b64 } }, { text: audioPrompt }] }],
                    generationConfig: { responseMimeType: 'application/json', temperature: 0.25 },
                  }),
                  signal: AbortSignal.timeout(45000),
                }
              );
              if (!r.ok) continue;
              const data = await r.json();
              const parsed = safeParseJsonObject(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
              const items = Array.isArray(parsed?.clips) ? parsed.clips : [];
              if (items.length > 0) {
                const rawProf = parsed?.content_profile || {};
                const audioAnalysis = {
                  creator_name: stripEmoji(String(rawProf.creator_name || channelName || 'Kreator YouTube')).slice(0, 80),
                  creator_style: stripEmoji(String(rawProf.creator_style || '')).slice(0, 220),
                  content_type: stripEmoji(String(rawProf.content_type || 'Konten YouTube')).slice(0, 60),
                  video_summary: stripEmoji(String(rawProf.video_summary || '')).slice(0, 320),
                  clip_strategy: stripEmoji(String(rawProf.clip_strategy || '')).slice(0, 320),
                  engine: `Gemini Audio (${m})`,
                };
                const audioClips = items.slice(0, 5).map((item) => {
                  const relS = Math.max(0, Math.min(winDur - 8, Number(item.start_sec) || 0));
                  const relE = Math.min(winDur, Math.max(relS + 8, Math.min(relS + lenRange.maxSec + 10, Number(item.end_sec) || relS + lenRange.targetSec)));
                  const absS = Math.round((winStart + relS) * 10) / 10;
                  const absE = Math.round((winStart + relE) * 10) / 10;
                  const presetKey = ['podcast_pro', 'podcast_closeup', 'gaming_pov', 'story_edukasi', 'debat_opini', 'raw_clean'].includes(item.edit_preset)
                    ? item.edit_preset
                    : 'podcast_pro';
                  const preset = getPresetEditConfig(presetKey);
                  const topTitle = stripEmoji(String(item.top_title || item.title || '').trim()).slice(0, 62);
                  const vScore = Math.max(76, Math.min(99, Math.round(Number(item.viral_score) || 91)));
                  const rawSubs = Array.isArray(item.subtitles)
                    ? item.subtitles.map((sub, idx) => ({
                        id: `ga_sub_${idx + 1}`,
                        start: Math.max(0, Number(sub.start) || 0),
                        end: Math.min(relE - relS, Math.max((Number(sub.start) || 0) + 0.4, Number(sub.end) || (Number(sub.start) || 0) + 2)),
                        text: cleanSubtitleDisplayText(sub.text),
                      }))
                    : [];
                  const cleanSubs = normalizeTimelineCues(rawSubs).map((sub, idx) => ({ ...sub, id: `ga_sub_${idx + 1}` }));
                  return {
                    title: stripEmoji(String(item.title || 'Momen Pilihan AI')).slice(0, 72),
                    hook_text: topTitle,
                    category: String(item.category || 'Sorotan'),
                    start_sec: absS,
                    end_sec: absE,
                    aspect_ratio: '9:16',
                    crop_mode: preset.cropMode,
                    subtitle_style: preset.subtitleStyle,
                    enable_zoom: 0,
                    edit_config: preset.edit_config,
                    subtitles: cleanSubs,
                    viral_score: vScore,
                    score_breakdown: {
                      hook: Math.max(70, Math.min(99, Math.round(Number(item.hook_score) || vScore))),
                      retention: Math.max(70, Math.min(99, Math.round(Number(item.retention_score) || vScore - 2))),
                      shareability: Math.max(70, Math.min(99, Math.round(Number(item.share_score) || vScore - 1))),
                    },
                    social_caption: String(item.social_caption || `${topTitle} #cobaklip #fyp #shorts`).slice(0, 260),
                    viral_reason: `Gemini Audio (${m}) • ${String(item.viral_reason || 'Momen pilihan AI dari audio asli.')}`,
                  };
                });
                return { clips: audioClips, analysis: audioAnalysis, engine: `Gemini Audio (${m})`, aiError: null };
              }
            }
          }
        }
      } catch (audioErr) {
        console.warn('[CobaKlip Gemini Audio Rescue error]:', audioErr.message);
      } finally {
        for (const p of [rawAudioPath, mp3Path]) {
          if (fs.existsSync(p)) {
            try { fs.unlinkSync(p); } catch { /* ignore */ }
          }
        }
      }
    }
  }

  // ===== FALLBACK LOKAL (Heatmap Local-Maxima + Pause-Snapped Multi-Category Scorer) =====
  const total = Math.max(10, durationSec);
  const candidates = [];

  const pauseStarts = [];
  for (let i = 0; i < transcript.length; i++) {
    const prev = i > 0 ? transcript[i - 1] : null;
    const gap = prev ? transcript[i].start - prev.end : 1;
    if (i === 0 || gap >= 0.45 || (prev && /[.!?]$/.test(prev.text))) {
      pauseStarts.push(i);
    }
  }

  function snapWindow(rawStart, rawEnd) {
    if (transcript.length < 3) return { start: rawStart, end: rawEnd };
    let start = rawStart;
    for (const idx of pauseStarts) {
      const ts = transcript[idx].start;
      if (ts >= rawStart - 5 && ts <= rawStart + 5) {
        start = ts;
        break;
      }
    }
    let end = rawEnd;
    for (let i = transcript.length - 1; i >= 0; i--) {
      const te = transcript[i].end;
      if (te >= start + 14 && te <= rawEnd + 6) {
        end = te;
        break;
      }
    }
    return {
      start: Math.max(0, Math.round(start * 10) / 10),
      end: Math.min(total, Math.max(start + 8, Math.round(end * 10) / 10)),
    };
  }

  const distinctPeaks = findDistinctHeatmapPeaks(heatmap, Math.max(25, lenRange.minSec));
  for (const peak of distinctPeaks) {
    const pre = Math.min(10, Math.round(lenRange.targetSec * 0.25));
    const snapped = snapWindow(Math.max(0, peak.start - pre), Math.min(total, peak.start - pre + lenRange.targetSec));
    candidates.push({ ...snapped, peakVal: peak.value, chapterTitle: null });
  }

  if (pauseStarts.length >= 2) {
    const stride = Math.max(1, Math.floor(pauseStarts.length / 45));
    for (let p = 0; p < pauseStarts.length; p += stride) {
      const s = transcript[pauseStarts[p]].start;
      if (s > total - lenRange.minSec) break;
      const snapped = snapWindow(s, Math.min(total, s + lenRange.targetSec));
      if (snapped.end - snapped.start >= lenRange.minSec - 2) {
        candidates.push({ ...snapped, peakVal: 0, chapterTitle: null });
      }
    }
  }

  for (const ch of chapters) {
    const chTitle = String(ch.title || '').trim();
    if (/^(intro|opening|outro|closing|penutup|sponsor)/i.test(chTitle)) continue;
    const s = Math.max(0, Number(ch.start_time || 0));
    const e = Math.min(total, Math.min(s + lenRange.maxSec, Math.max(s + lenRange.minSec, Number(ch.end_time || s + lenRange.targetSec))));
    candidates.push({ start: s, end: e, peakVal: 0, chapterTitle: chTitle });
  }

  const promptWords = String(customPrompt || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const scored = candidates.map((cand) => {
    const windowCues = transcript.filter((c) => c.end > cand.start && c.start < cand.end);
    const fullText = windowCues.map((c) => c.text).join(' ');
    const lower = fullText.toLowerCase();
    const firstFive = windowCues
      .filter((c) => c.start - cand.start <= 5.5)
      .map((c) => c.text)
      .join(' ')
      .toLowerCase();
    const reactionCount = windowCues.filter((c) => c.hasReaction).length;
    const wps = fullText.split(/\s+/).filter(Boolean).length / Math.max(1, cand.end - cand.start);

    let funnyScore = reactionCount * 16;
    for (const kw of FUNNY_KEYWORDS) if (lower.includes(kw)) funnyScore += 8;

    let infoScore = 0;
    for (const kw of INFORMATIVE_KEYWORDS) if (lower.includes(kw)) infoScore += 8;
    if (/\b\d+[.,]?\d*\s*(%|persen|juta|miliar|ribu|kali|langkah|cara)\b/i.test(lower)) infoScore += 10;

    let debateScore = 0;
    for (const kw of DEBATE_KEYWORDS) if (lower.includes(kw)) debateScore += 9;
    if (fullText.includes('?')) debateScore += 5;

    const cats = [
      { name: 'Lucu', val: funnyScore },
      { name: 'Informatif', val: infoScore },
      { name: 'Opini & Debat', val: debateScore },
    ].sort((a, b) => b.val - a.val);

    let bestCat = cats[0].val >= 8 ? cats[0].name : cand.peakVal >= 0.55 ? 'Most Replayed' : 'Sorotan';
    let totalScore = 56;
    const reasons = [];

    if (cand.peakVal >= 0.6) {
      totalScore += 22;
      reasons.push(`Puncak Most-Replayed (${Math.round(cand.peakVal * 100)}%)`);
    }

    if (clipFocus === 'funny') totalScore += Math.min(30, funnyScore * 1.4);
    else if (clipFocus === 'informative') totalScore += Math.min(30, infoScore * 1.4);
    else if (clipFocus === 'debate') totalScore += Math.min(30, debateScore * 1.4);
    else totalScore += Math.min(24, cats[0].val);

    if (promptWords.length > 0) {
      let hits = 0;
      for (const pw of promptWords) if (lower.includes(pw)) hits++;
      if (hits > 0) {
        totalScore += Math.min(25, hits * 12);
        reasons.unshift(`Cocok dengan topik "${customPrompt}"`);
      }
    }

    if (wps >= 2.0 && wps <= 4.3) {
      totalScore += 6;
      reasons.push(`Tempo padat (${wps.toFixed(1)} kata/dtk)`);
    }
    for (const b of BORING_KEYWORDS) if (firstFive.includes(b)) totalScore -= 20;

    const subs = sliceTranscriptForClip(transcript, cand.start, cand.end);
    const titleBase = cand.chapterTitle || `${bestCat} (${Math.floor(cand.start / 60)}:${String(Math.floor(cand.start % 60)).padStart(2, '0')})`;

    return {
      ...cand,
      subs,
      category: bestCat,
      score: Math.max(68, Math.min(96, Math.round(totalScore))),
      reason: reasons.slice(0, 2).join(' • ') || 'Mode lokal (pasangkan AI Director di Pengaturan untuk pemahaman konteks penuh).',
      title: titleBase.slice(0, 68),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const desiredCount = total < 30 ? 2 : total < 120 ? 3 : total < 600 ? 5 : 8;
  const picked = [];
  for (const item of scored) {
    if (picked.length >= desiredCount) break;
    if (!picked.some((p) => Math.min(p.end, item.end) - Math.max(p.start, item.start) > 8)) {
      picked.push(item);
    }
  }

  if (picked.length === 0) {
    const segLabels = ['Momen Pembuka', 'Bagian Seru Tengah', 'Momen Klimaks', 'Penutup Menarik'];
    const fallbackCount = total >= 180 ? 4 : total >= 70 ? 3 : 2;
    const step = total / (fallbackCount + 1);
    for (let i = 1; i <= fallbackCount; i++) {
      const s = Math.max(0, Math.round((step * i - lenRange.targetSec * 0.3) * 10) / 10);
      const e = Math.min(total, Math.round((s + lenRange.targetSec) * 10) / 10);
      if (e - s >= 8) {
        const label = segLabels[i - 1] || `Bagian #${i}`;
        picked.push({
          start: s,
          end: e,
          subs: sliceTranscriptForClip(transcript, s, e),
          category: 'Draft Lokal',
          score: Math.max(74, 84 - i * 2),
          reason:
            'Mode Lokal (AI Director belum aktif atau transkrip dibatasi YouTube). Aktifkan API Key Gemini di Pengaturan agar AI menonton video langsung dan memilih momen terbaik.',
          title: `${label} (${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')})`,
        });
      }
    }
  }

  const localEngine = distinctPeaks.length > 0 ? 'Heatmap + NLP Lokal' : 'NLP Lokal';
  const localProfile = inferLocalContentProfile({
    videoTitle,
    channelName,
    description,
    tags,
    ytCategory,
    engine: localEngine,
  });

  return {
    engine: localEngine,
    aiError,
    analysis: {
      creator_name: localProfile.creator_name,
      creator_style: localProfile.creator_style,
      content_type: localProfile.content_type,
      video_summary: localProfile.video_summary,
      clip_strategy: localProfile.clip_strategy,
      engine: localEngine,
      ai_error: aiError || (!effectiveKey ? 'API Key AI belum diatur. Aktifkan di Pengaturan agar AI menonton video secara langsung.' : null),
    },
    clips: picked.map((p) => ({
      title: p.title,
      hook_text: p.title,
      category: p.category,
      start_sec: Math.round(p.start * 10) / 10,
      end_sec: Math.round(p.end * 10) / 10,
      aspect_ratio: '9:16',
      crop_mode: localProfile.defaultCrop,
      subtitle_style: p.category === 'Lucu' && localProfile.editPreset === 'gaming_pov' ? 'pov' : localProfile.defaultStyle,
      enable_zoom: localProfile.defaultEditConfig?.cameraStyle === 'punch_zoom' ? 1 : 0,
      edit_config: localProfile.defaultEditConfig,
      subtitles: p.subs,
      viral_score: p.score,
      score_breakdown: {
        hook: Math.min(98, p.score + 1),
        retention: Math.max(70, p.score - 2),
        shareability: Math.max(70, p.score - 1),
      },
      social_caption: `${p.title}. Menurut kamu gimana? Tulis di komentar! #fyp #reels #shorts #cobaklip`,
      viral_reason: p.reason,
    })),
  };
}

/**
 * Lapisan pengaman untuk SEMUA mesin analisa (Gemini, LLM, heatmap, lokal):
 * - durasi klip minimal sesuai target (klip 8 detik di mode Auto diperpanjang)
 * - klip yang tumpang-tindih > 40% dibuang (simpan yang skornya lebih tinggi)
 * - batas akhir tidak melewati durasi video
 */
export function normalizeClipDrafts(clips, { durationSec = 0, clipLength = 'auto' } = {}) {
  const total = Number(durationSec) > 0 ? Number(durationSec) : 0;
  const range = resolveLengthRange(clipLength, Math.max(total || 600, 30));
  const minLen = Math.min(range.minSec, total > 0 ? Math.max(5, total - 1) : range.minSec);
  const cleaned = (Array.isArray(clips) ? clips : [])
    .map((c) => {
      let start = Math.max(0, Number(c.start_sec) || 0);
      let end = Math.max(start + 1, Number(c.end_sec) || start + range.targetSec);
      if (end - start < minLen) {
        end = start + minLen;
        if (total > 0 && end > total) {
          end = total;
          start = Math.max(0, end - minLen);
        }
      }
      if (total > 0) end = Math.min(end, total);
      return { ...c, start_sec: Math.round(start * 10) / 10, end_sec: Math.round(end * 10) / 10 };
    })
    .filter((c) => c.end_sec - c.start_sec >= 2)
    .sort((a, b) => (Number(b.viral_score) || 0) - (Number(a.viral_score) || 0));

  const kept = [];
  for (const c of cleaned) {
    const dup = kept.some((k) => {
      const inter = Math.max(0, Math.min(k.end_sec, c.end_sec) - Math.max(k.start_sec, c.start_sec));
      const shorter = Math.min(k.end_sec - k.start_sec, c.end_sec - c.start_sec);
      return shorter > 0 && inter / shorter > 0.4;
    });
    if (!dup) kept.push(c);
  }
  return kept;
}

export async function buildYoutubeClipsPlan(opts = {}) {
  const result = await buildYoutubeClipsPlanRaw(opts);
  if (result && Array.isArray(result.clips)) {
    const dur = Math.max(Number(opts.durationSec) || 0, Number(result.detectedDurationSec) || 0);
    const normalized = normalizeClipDrafts(result.clips, { durationSec: dur, clipLength: opts.clipLength || 'auto' });
    if (normalized.length > 0) result.clips = normalized;
  }
  return result;
}


export async function analyzeVideoForClips(videoPath, durationSec, clipLength = 'auto') {
  const activeSegments = [];
  try {
    const { stderr } = await runProcess(
      FFMPEG_BIN,
      ['-i', videoPath, '-af', 'silencedetect=noise=-28dB:d=0.45', '-f', 'null', '-'],
      { timeoutMs: 45000 }
    );
    const starts = [...stderr.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    const ends = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    let cursor = 0;
    for (let i = 0; i < starts.length; i++) {
      if (starts[i] - cursor >= 2) activeSegments.push({ start: cursor, end: starts[i] });
      cursor = ends[i] ?? durationSec;
    }
    if (durationSec - cursor >= 2) activeSegments.push({ start: cursor, end: durationSec });
  } catch {
    // ignore
  }

  const total = Math.max(5, durationSec);
  const lenRange = resolveLengthRange(clipLength, total);
  const targetCount = total < 22 ? 2 : total < 75 ? 3 : 4;
  const clipLen = lenRange.targetSec;

  const windows = [];
  const step = Math.max(3, Math.floor(total / 16));
  for (let s = total > 45 ? 3 : 0; s <= Math.max(0, total - clipLen); s += step) {
    const e = Math.min(total, s + clipLen);
    let speechSec = 0;
    for (const seg of activeSegments) {
      const ov = Math.min(e, seg.end) - Math.max(s, seg.start);
      if (ov > 0) speechSec += ov;
    }
    const density = activeSegments.length > 0 ? speechSec / Math.max(1, e - s) : 0.7;
    windows.push({ start: Math.round(s * 10) / 10, end: Math.round(e * 10) / 10, density });
  }

  windows.sort((a, b) => b.density - a.density);
  const picked = [];
  for (const w of windows) {
    if (picked.length >= targetCount) break;
    if (!picked.some((p) => Math.min(p.end, w.end) - Math.max(p.start, w.start) > 4)) picked.push(w);
  }
  if (picked.length === 0) picked.push({ start: 0, end: Math.min(total, 15), density: 0.75 });

  return picked.map((w, i) => ({
    title: `Sorotan Audio Aktif #${i + 1}`,
    hook_text: '',
    category: 'Sorotan',
    start_sec: w.start,
    end_sec: w.end,
    aspect_ratio: '9:16',
    crop_mode: 'fit',
    subtitle_style: 'podcast',
    enable_zoom: 0,
    subtitles: [],
    viral_score: Math.max(80, Math.min(95, Math.round(76 + w.density * 18 - i * 2))),
    viral_reason: `Kepadatan suara aktif ${Math.round(w.density * 100)}%, minim jeda kosong.`,
  }));
}

// ======================= PRO CLIPPER .ASS & FFMPEG RENDER ENGINE =======================

function formatAssTime(sec) {
  const clamped = Math.max(0, sec);
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = Math.floor(clamped % 60);
  const centis = Math.floor((clamped - Math.floor(clamped)) * 100);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

function stripEmoji(text) {
  return String(text || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSubtitleDisplayText(text) {
  let s = stripEmoji(stripEmphasisMarks(text))
    .replace(/^[,.;:!? ]+/, '')
    .replace(/[,;]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Bagi kalimat panjang menjadi 2 baris yang SEIMBANG jumlah karakternya
 * (tidak lagi 6 kata di atas + 1 kata pincang di bawah!)
 */
function balanceWrapLines(text, maxCharsPerLine = 22) {
  const clean = stripEmoji(text);
  if (clean.length <= maxCharsPerLine) return clean;
  const words = clean.split(' ');
  if (words.length <= 2) return clean;

  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).join(' ');
    const l2 = words.slice(i).join(' ');
    const diff = Math.abs(l1.length - l2.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return `${words.slice(0, bestSplit).join(' ')}\\N${words.slice(bestSplit).join(' ')}`;
}

/**
 * AI Subtitle Polisher (Gemini 3.5 / Groq / OpenAI):
 * Merapikan typo transkrip otomatis YouTube, membuang tanda baca acak, dan menyusun frasa alami 2–4 kata.
 */
export async function polishSubtitlesWithAI({ subtitles, videoTitle = '', clipTitle = '', apiKey, provider = 'gemini' }) {
  const safeSubs = normalizeTimelineCues(subtitles || []);
  if (!apiKey || safeSubs.length === 0) {
    return safeSubs.map((s, idx) => ({
      id: s.id || `sub_${idx + 1}`,
      start: s.start,
      end: s.end,
      text: cleanSubtitleDisplayText(s.text),
    }));
  }

  const linesText = safeSubs.map((s, i) => `${i}|${s.start}|${s.end}|${s.text}`).join('\n');
  const prompt = `Kamu adalah editor subtitle CapCut profesional Indonesia.
Rapikan daftar subtitle hasil auto-caption YouTube berikut untuk klip "${clipTitle}" (dari video "${videoTitle}").

ATURAN WAJIB:
1. Perbaiki typo speech-to-text YouTube menjadi bahasa Indonesia/slang gamer/podcast yang benar dan alami sesuai konteks (misal "grinch grua" -> "cringe gua", "loros" -> "boros", "n scop" -> "no scope").
2. Rapikan kapitalisasi dan buang tanda baca acak yang mengganggu di tengah kalimat. JANGAN pakai emoji!
3. Buat setiap baris pendek, padat, dan enak dibaca (maksimal 4–5 kata per baris).
4. PERTAHANKAN timestamp start dan end yang ketat (tidak boleh tumpang tindih: baris i end <= baris i+1 start).

Balas HANYA JSON valid:
{
  "subtitles": [
    { "start": 0.0, "end": 1.8, "text": "Teks rapi di sini" }
  ]
}

INPUT SUBTITLE (index|start|end|teks):
${linesText}`;

  try {
    const { text } = await callLLMJson({ apiKey, provider, prompt, timeoutMs: 30000 });
    const parsed = safeParseJsonObject(text);
    const items = Array.isArray(parsed?.subtitles) ? parsed.subtitles : [];
    if (items.length === 0) throw new Error('Empty AI subtitle response');
    const cleaned = normalizeTimelineCues(
      items.map((item, idx) => {
        const s = Math.max(0, Number(item.start) || 0);
        const e = Math.max(s + 0.25, Number(item.end) || s + 1.5);
        const txt = cleanSubtitleDisplayText(item.text);
        const aligned = alignTextToAcousticBurst(txt, s, e, `ai_sub_${idx}`);
        const rebuiltWords = aligned.flatMap((a) => a.words || []);
        return {
          id: `ai_sub_${idx + 1}`,
          start: s,
          end: e,
          text: txt,
          words: rebuiltWords.length > 0 ? rebuiltWords : undefined,
        };
      })
    );
    return cleaned.length > 0 ? cleaned : safeSubs;
  } catch (err) {
    console.warn('[KlipKilat Subtitle Polish fallback]:', err.message);
    return safeSubs.map((s, idx) => ({
      id: s.id || `sub_${idx + 1}`,
      start: s.start,
      end: s.end,
      text: cleanSubtitleDisplayText(s.text),
    }));
  }
}

export async function translateSubtitlesWithAI({
  subtitles = [],
  targetLang = 'en',
  apiKey,
  provider = 'gemini',
}) {
  const safeSubs = normalizeTimelineCues(subtitles || []);
  if (!apiKey) {
    throw new Error('API Key AI belum diatur di Pengaturan untuk menerjemahkan subtitle.');
  }
  if (safeSubs.length === 0) return [];

  const langLabel = targetLang === 'en' ? 'Bahasa Inggris natural & kasual (English)' : 'Bahasa Indonesia natural & santai';
  const linesText = safeSubs.map((s, i) => `${i}|${s.text}`).join('\n');
  const prompt = `Terjemahkan setiap baris subtitle berikut ke ${langLabel}.
ATURAN WAJIB:
1. Pertahankan jumlah baris dan index SAMA PERSIS (0 sampai ${safeSubs.length - 1}).
2. Jaga agar setiap baris singkat, punchy, dan cocok untuk subtitle TikTok/Reels/Shorts.
3. Jangan mengubah makna, tetap natural sesuai konteks percakapan.

Balas HANYA JSON valid:
{ "lines": ["terjemahan baris 0", "terjemahan baris 1"] }

INPUT:
${linesText}`;

  const { text } = await callLLMJson({ apiKey, provider, prompt, timeoutMs: 30000 });
  const parsed = safeParseJsonObject(text);
  const translated = Array.isArray(parsed?.lines) ? parsed.lines : [];
  if (translated.length === 0) throw new Error('Respon terjemahan kosong dari AI.');

  return safeSubs.map((s, idx) => {
    const txt = cleanSubtitleDisplayText(translated[idx] || s.text);
    const aligned = alignTextToAcousticBurst(txt, s.start, s.end, `tr_${idx}`);
    const rebuiltWords = aligned.flatMap((a) => a.words || []);
    return {
      id: s.id || `tr_${idx + 1}`,
      start: s.start,
      end: s.end,
      text: txt,
      words: rebuiltWords.length > 0 ? rebuiltWords : undefined,
    };
  });
}

export async function generateSocialCaptionWithAI({
  videoTitle = '',
  clipTitle = '',
  subtitles = [],
  apiKey,
  provider = 'gemini',
}) {
  const snippet = (subtitles || []).map((s) => s.text).join(' ').slice(0, 1200);
  if (!apiKey) {
    return `${clipTitle}. Tonton sampai habis! Menurut kamu gimana? #fyp #reels #shorts #viral #cobaklip`;
  }
  const prompt = `Tulis 1 caption TikTok/Reels/Shorts Bahasa Indonesia yang natural, singkat (1–2 kalimat), memancing komentar, dan akhiri dengan 5 hashtag relevan untuk klip berjudul "${clipTitle}" dari video "${videoTitle}".
Isi klip: "${snippet}"
Balas HANYA JSON: {"caption": "..."}`;
  try {
    const { text } = await callLLMJson({ apiKey, provider, prompt, timeoutMs: 20000 });
    const parsed = safeParseJsonObject(text);
    if (parsed?.caption) return String(parsed.caption).trim().slice(0, 320);
  } catch {
    // fallback
  }
  return `${clipTitle}. Tonton sampai habis! #fyp #reels #shorts #cobaklip`;
}

function formatSrtTime(sec) {
  const clamped = Math.max(0, Number(sec) || 0);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.floor((clamped - Math.floor(clamped)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function buildSrtContent(subtitles = [], speed = 1, offsetSec = 0) {
  const safeSpeed = Math.max(0.5, Math.min(2, Number(speed) || 1));
  const safeOffset = Math.max(-5, Math.min(5, Number(offsetSec) || 0));
  const clean = normalizeTimelineCues(subtitles);
  return clean
    .map((cue, idx) => {
      const st = formatSrtTime(Math.max(0, (cue.start + safeOffset) / safeSpeed));
      const en = formatSrtTime(Math.max(0.1, (cue.end + safeOffset) / safeSpeed));
      return `${idx + 1}\n${st} --> ${en}\n${cleanSubtitleDisplayText(cue.text)}\n`;
    })
    .join('\n');
}

function watermarkLabel() {
  const custom = String(process.env.WATERMARK_TEXT || '').trim();
  if (custom) return custom.slice(0, 40);
  try {
    return new URL(String(process.env.APP_URL || '')).host || 'cobaklip';
  } catch {
    return 'cobaklip';
  }
}

function escapeAssText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r?\n/g, '\\N');
}

function escapeFfmpegFilterPath(filePath) {
  return filePath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'");
}

function getTargetDimensions(aspectRatio) {
  switch (aspectRatio) {
    case '1:1':
      return { w: 1080, h: 1080 };
    case '4:5':
      return { w: 1080, h: 1350 };
    case '4:3':
      return { w: 960, h: 720 };
    case '16:9':
      return { w: 1280, h: 720 };
    case '9:16':
    default:
      return { w: 1080, h: 1920 };
  }
}

function buildProClipperAssFile({
  subtitles,
  subtitleStyle,
  hookText,
  cropMode,
  watermark,
  editConfig = {},
  width,
  height,
  clipDuration,
  teaserDuration = 0,
  teaserLabel = '',
  emphasis = null,
}) {
  const isVertical = height > width;
  const cardWins = Array.isArray(emphasis?.windows?.cards) ? emphasis.windows.cards : [];
  const keywordSet = new Set((emphasis?.moments || []).map((m) => normalizeWord(m.word)).filter(Boolean));
  const subScale = Math.max(0.75, Math.min(1.35, Number(editConfig.subScale) || 1));
  const titleFontSize = Math.round(width * (isVertical ? 0.056 : 0.044));
  const subFontSize = Math.round(width * (isVertical ? 0.058 : 0.046) * subScale);
  const boldSubSize = Math.round(width * (isVertical ? 0.072 : 0.054) * subScale);
  const wmFontSize = Math.round(Math.min(width, height) * 0.024);
  const camRatio = Math.max(0.28, Math.min(0.48, Number(editConfig.facecamBox?.camRatio) || 0.38));

  const titlePos = editConfig.titlePosition || 'auto'; // 'auto' | 'near' | 'hidden'
  const titleTiming = editConfig.titleTiming || (titlePos === 'hidden' ? 'hidden' : 'full'); // 'full' | 'hook3s' | 'hidden'
  const titleY = isVertical
    ? cropMode === 'gaming_split'
      ? Math.round(height * 0.09)
      : titlePos === 'near'
        ? Math.round(height * 0.27)
        : cropMode === 'fit'
          ? Math.round(height * 0.19)
          : Math.round(height * 0.135)
    : Math.round(height * 0.13);

  // Koordinat 1-to-1 sinkron dengan Live Preview Studio (bebas tabrakan judul, @handle, dan UI TikTok/Reels!)
  const subPos = editConfig.subPosition || 'bottom'; // 'top' | 'middle' | 'bottom'
  const subY =
    subPos === 'top'
      ? Math.round(height * (isVertical ? (cropMode === 'gaming_split' ? camRatio + 0.08 : cropMode === 'fit' ? 0.39 : 0.26) : 0.2))
      : subPos === 'middle'
        ? Math.round(
            height *
              (isVertical ? (cropMode === 'gaming_split' ? 0.62 : cropMode === 'split' ? 0.51 : 0.57) : 0.5)
          )
        : isVertical
          ? cropMode === 'gaming_split'
            ? Math.round(height * 0.78)
            : cropMode === 'fit'
              ? Math.round(height * 0.76)
              : Math.round(height * 0.74)
          : Math.round(height * 0.85);

  const highlightHexMap = {
    yellow: '&H0000E6FF&',
    white: '&H00FFFFFF&',
    green: '&H0026FF26&',
    red: '&H004444EF&',
    cyan: '&H00F8BD38&',
  };
  const chosenHighlightHex =
    highlightHexMap[editConfig.highlightColor] ||
    (subtitleStyle === 'neon' ? '&H0026FF26&' : '&H0000E6FF&');

  const boldFont = process.platform === 'win32' ? 'Swis721 Blk BT' : 'DejaVu Sans';
  const cleanFont = process.platform === 'win32' ? 'Futura Md BT' : 'Liberation Sans';
  // Pilihan font pengguna (dibundel di public/fonts). Bold=0 karena berat huruf sudah ada di nama keluarga.
  const FONT_CHOICES = {
    poppins: { name: 'Poppins ExtraBold', bold: 0, scale: 0.92 },
    anton: { name: 'Anton', bold: 0, scale: 1.08 },
    bebas: { name: 'Bebas Neue', bold: 0, scale: 1.22 },
    classic: { name: boldFont, bold: -1, scale: 1 },
  };
  const fontPick = FONT_CHOICES[editConfig.subFont] || null;
  const sizedFont = (style, size) => {
    if (!fontPick || style === 'keyword' || style === 'cinematic') return null;
    return { name: fontPick.name, bold: fontPick.bold, size: Math.round(size * fontPick.scale) };
  };
  const applyFont = (line, size) => {
    const f = sizedFont(subtitleStyle, size);
    if (!f) return line;
    const parts = line.split(',');
    parts[1] = f.name;
    parts[2] = String(f.size);
    parts[7] = String(f.bold);
    return parts.join(',');
  };

  let mainStyleLine = '';
  if (subtitleStyle === 'podcast_clean') {
    const cleanPodSize = Math.round(width * (isVertical ? 0.058 : 0.044) * subScale);
    const podCleanPrimary = highlightHexMap[editConfig.highlightColor]
      ? highlightHexMap[editConfig.highlightColor].replace(/&$/, '')
      : '&H00FFFFFF';
    mainStyleLine = `Style: Main,${boldFont},${cleanPodSize},${podCleanPrimary},${podCleanPrimary},&H00000000,&HAA000000,-1,0,0,0,94,104,0.4,0,1,4.4,2.8,5,64,64,0,1`;
  } else if (subtitleStyle === 'podcast') {
    mainStyleLine = `Style: Main,${boldFont},${boldSubSize},&H00FFFFFF,&H00FFFFFF,&H66000000,&H99000000,-1,0,0,0,100,100,0.5,0,1,1.8,4,5,80,80,0,1`;
  } else if (subtitleStyle === 'pov' || subtitleStyle === 'minimal') {
    mainStyleLine = `Style: Main,${cleanFont},${subFontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H88000000,-1,0,0,0,100,100,0.4,0,1,2.6,3,5,76,76,0,1`;
  } else if (subtitleStyle === 'bounce') {
    mainStyleLine = `Style: Main,Anton,${Math.round(width * (isVertical ? 0.118 : 0.075) * subScale)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,0,0,0,0,100,100,1,0,1,7,5,5,60,60,0,1`;
  } else if (subtitleStyle === 'cinematic') {
    mainStyleLine = `Style: Main,Poppins SemiBold,${Math.round(width * (isVertical ? 0.047 : 0.036) * subScale)},&H00FFFFFF,&H00FFFFFF,&H00000000,&H8A000000,0,0,0,0,100,100,0.6,0,1,0,2.2,5,80,80,0,1`;
  } else if (subtitleStyle === 'keyword') {
    mainStyleLine = `Style: Main,Poppins SemiBold,${Math.round(width * (isVertical ? 0.05 : 0.036) * subScale)},&H00FFFFFF,&H00FFFFFF,&H64000000,&H70000000,0,0,0,0,100,100,0.2,0,1,1.2,2.4,2,70,70,0,1`;
  } else {
    mainStyleLine = `Style: Main,${boldFont},${boldSubSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H99000000,-1,0,0,0,100,100,0.5,0,1,5.5,3.5,5,70,70,0,1`;
  }
  mainStyleLine = applyFont(mainStyleLine, Number(mainStyleLine.split(',')[2]) || boldSubSize);

  // Gaya tambahan: kata kunci besar & kartu sorotan
  const kwBigSize = Math.round(width * (isVertical ? 0.104 : 0.07) * subScale);
  const hlPrimary = chosenHighlightHex.replace(/&$/, '');
  const kwBigStyleLine = `Style: KwBig,Poppins ExtraBold,${kwBigSize},${hlPrimary},${hlPrimary},&H50000000,&H70000000,0,0,0,0,100,100,0,0,1,1.6,3,8,60,60,0,1`;
  const darkCard = emphasis?.cardTheme === 'dark';
  const cardInk = darkCard ? '&H00FFFFFF' : '&H00383A2F';
  const cardSub = darkCard ? '&H00B4B4B4' : '&H00555555';
  const cardSmallStyleLine = `Style: CardSmall,Poppins SemiBold,${Math.round(width * 0.047)},${cardSub},${cardSub},&H00000000,&H00000000,0,0,0,0,100,100,0.3,0,1,0,0,2,80,80,0,1`;
  const cardBigStyleLine = `Style: CardBig,Poppins ExtraBold,${Math.round(width * 0.1)},${cardInk},${cardInk},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,8,60,60,0,1`;
  const ringStyleLine = `Style: Ring,Poppins SemiBold,20,&HFF000000,&HFF000000,${darkCard ? '&H00303030' : '&H00E6E6E6'},&H00000000,0,0,0,0,100,100,0,0,1,6,0,5,0,0,0,1`;

  const povStyleLine = `Style: TopTitle,${cleanFont},${titleFontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H88000000,-1,0,0,0,100,100,0.3,0,1,2.8,3.5,5,76,76,0,1`;
  const handleStyleLine = `Style: Handle,${boldFont},${Math.round(wmFontSize * 1.32)},&H22FFFFFF,&H22FFFFFF,&H00000000,&H88000000,-1,0,0,0,100,100,0.8,0,1,2.4,1.8,5,32,32,0,1`;
  const wmStyleLine = `Style: Watermark,${cleanFont},${wmFontSize},&H77FFFFFF,&H77FFFFFF,&H44000000,&H66000000,0,0,0,0,100,100,0,0,1,1.5,1,9,32,32,32,1`;
  const teaserStyleLine = `Style: TeaserTag,${boldFont},${Math.round(wmFontSize * 1.25)},&H00FFFFFF,&H00FFFFFF,&H000C58EA,&HAA000000,-1,0,0,0,100,100,1.5,0,3,6,0,5,32,32,0,1`;

  const events = [];
  const centerX = Math.round(width / 2);

  // Teks biasa disembunyikan selama kartu sorotan tampil (kartu punya teksnya sendiri)
  const pushTimed = (layer, st, en, style, text) => {
    let segs = [{ start: st, end: en }];
    for (const w of cardWins) {
      const next = [];
      for (const sg of segs) {
        if (w.end <= sg.start || w.start >= sg.end) next.push(sg);
        else {
          if (w.start - sg.start > 0.06) next.push({ start: sg.start, end: w.start });
          if (sg.end - w.end > 0.06) next.push({ start: w.end, end: sg.end });
        }
      }
      segs = next;
    }
    for (const sg of segs) {
      events.push(`Dialogue: ${layer},${formatAssTime(sg.start)},${formatAssTime(sg.end)},${style},,0,0,0,,${text}`);
    }
  };
  const pushSub = (st, en, text) => pushTimed(1, st, en, 'Main', text);

  // 0) Tag Teaser Hook (jika aktif)
  if (teaserDuration > 0.5) {
    const badgeText = escapeAssText(stripEmoji(teaserLabel || 'CUPLIKAN').toUpperCase().slice(0, 22));
    const badgeY = Math.round(height * (isVertical ? 0.08 : 0.1));
    events.push(
      `Dialogue: 3,${formatAssTime(0)},${formatAssTime(teaserDuration)},TeaserTag,,0,0,0,,{\\an5\\pos(${centerX},${badgeY})\\fad(120,180)} ${badgeText} `
    );
  }

  // 1) Judul Atas (mendukung Sepanjang Klip, Hook 3.5 Detik Awal Saja, atau Disembunyikan)
  const cleanHook = stripEmoji(hookText);
  if (cleanHook && subtitleStyle !== 'none' && titlePos !== 'hidden' && titleTiming !== 'hidden') {
    const balancedTitle = balanceWrapLines(cleanHook, isVertical ? 24 : 36);
    const escapedTitle = balancedTitle
      .split('\\N')
      .map((part) => escapeAssText(part))
      .join('\\N');
    const titleStartSec = teaserDuration > 0.5 ? teaserDuration : 0;
    const titleEndSec = titleTiming === 'hook3s' ? Math.min(clipDuration, titleStartSec + 3.6) : clipDuration;
    pushTimed(2, titleStartSec, titleEndSec, 'TopTitle', `{\\an5\\pos(${centerX},${titleY})\\blur0.7\\fad(160,280)}${escapedTitle}`);
  }

  // 2) Custom Creator Handle / Top CTA Header — bebas dari tabrakan subtitle di semua layout!
  const cleanHandle = stripEmoji(editConfig.creatorHandle || '').slice(0, 44);
  if (cleanHandle) {
    const handleY = isVertical
      ? cropMode === 'gaming_split'
        ? Math.round(height * (camRatio + 0.04))
        : cropMode === 'fit'
          ? Math.round(height * 0.68)
          : Math.round(height * 0.075)
      : Math.round(height * 0.93);
    pushTimed(2, 0, clipDuration, 'Handle', `{\\an5\\pos(${centerX},${handleY})\\blur0.4}${escapeAssText(cleanHandle)}`);
  }

  // 3) Subtitles (mendukung Karaoke Word-by-Word dari Whisper / auto-distribute!)
  const safeSubs = subtitleStyle !== 'none' ? normalizeTimelineCues(subtitles || []) : [];
  const useKaraoke = Boolean(editConfig.karaokeMode) || subtitleStyle === 'hormozi' || subtitleStyle === 'neon';

  for (const sub of safeSubs) {
    const start = sub.start;
    const end = sub.end;
    const rawText = cleanSubtitleDisplayText(sub.text);
    if (!rawText || end <= start + 0.08) continue;

    // === Gaya baru: Kata Kunci / Pop 1 Kata / Sinematik ===
    if (subtitleStyle === 'keyword' || subtitleStyle === 'bounce' || subtitleStyle === 'cinematic') {
      const tw = timedWordsOf(sub)
        .map((wd) => ({ ...wd, word: stripEmoji(wd.word).replace(/^[,.;:]+|[,;:]+$/g, '') }))
        .filter((wd) => wd.word);
      if (tw.length === 0) continue;
      for (let i = 1; i < tw.length; i++) {
        if (tw[i].start <= tw[i - 1].start) tw[i].start = tw[i - 1].start + 0.05;
      }
      const kIdx = keywordIndexOfLine(sub);

      if (subtitleStyle === 'bounce') {
        for (let i = 0; i < tw.length; i++) {
          const st = tw[i].start;
          const nx = i === tw.length - 1 ? end : tw[i + 1].start;
          const en = Math.max(st + 0.12, Math.min(nx, st + 1.3));
          const isKey = i === kIdx || keywordSet.has(normalizeWord(tw[i].word));
          const col = isKey ? `\\1c${chosenHighlightHex}` : '';
          const tilt = isKey ? (i % 2 === 0 ? '\\frz-3' : '\\frz3') : '';
          pushSub(
            st,
            en,
            `{\\an5\\pos(${centerX},${subY})${col}${tilt}\\fscx62\\fscy62\\t(0,85,\\fscx114\\fscy114)\\t(85,150,\\fscx100\\fscy100)}${escapeAssText(tw[i].word.toUpperCase())}`
          );
        }
        continue;
      }

      if (subtitleStyle === 'cinematic') {
        const parts = tw.map((wd, i) =>
          i === kIdx ? `{\\1c${chosenHighlightHex}}${escapeAssText(wd.word.toLowerCase())}{\\1c&H00FFFFFF&}` : escapeAssText(wd.word.toLowerCase())
        );
        // Bungkus 2 baris seimbang berdasarkan panjang kata
        const plain = tw.map((wd) => wd.word.toLowerCase()).join(' ');
        const wrapped = balanceWrapLines(plain, isVertical ? 26 : 40);
        let lineBreakAt = -1;
        if (wrapped.includes('\\N')) lineBreakAt = wrapped.split('\\N')[0].split(' ').length;
        const txt = parts.map((p, i) => (i === lineBreakAt ? `\\N${p}` : i === 0 ? p : ` ${p}`)).join('').replace(/ \\N/g, '\\N');
        pushSub(start, end, `{\\an5\\pos(${centerX},${subY})\\blur0.8\\fad(140,160)}${txt}`);
        continue;
      }

      // keyword: kata biasa kecil muncul bertahap, kata kunci tampil BESAR di bawahnya
      const smallY = subY - Math.round(kwBigSize * 0.15);
      const bigY = subY - Math.round(kwBigSize * 0.08);
      const kStart = kIdx >= 0 ? tw[kIdx].start : Infinity;
      const marks = [...new Set([start, ...tw.map((wd) => wd.start)])].filter((t) => t >= start && t < end).sort((x, y) => x - y);
      for (let m = 0; m < marks.length; m++) {
        const a = marks[m];
        const b = m === marks.length - 1 ? end : marks[m + 1];
        if (b - a < 0.03) continue;
        const shown = tw.filter((wd, i) => i !== kIdx && wd.start <= a + 0.01).map((wd) => wd.word.toLowerCase());
        if (shown.length === 0) continue;
        const smallTxt = balanceWrapLines(shown.join(' '), isVertical ? 28 : 44)
          .split('\\N')
          .map((x) => escapeAssText(x))
          .join('\\N');
        pushSub(a, b, `{\\an2\\pos(${centerX},${smallY})\\blur0.4}${smallTxt}`);
      }
      if (kIdx >= 0 && kStart < end) {
        pushTimed(
          1,
          kStart,
          end,
          'KwBig',
          `{\\an8\\pos(${centerX},${bigY})\\fscx70\\fscy70\\t(0,110,\\fscx106\\fscy106)\\t(110,190,\\fscx100\\fscy100)}${escapeAssText(tw[kIdx].word.toLowerCase())}`
        );
      }
      continue;
    }

    if (subtitleStyle === 'podcast') {
      const allWords = rawText.split(/\s+/).filter(Boolean);
      const lines = [];
      for (let i = 0; i < allWords.length; i += 2) {
        lines.push(allWords.slice(i, i + 2).join(' ').toUpperCase());
      }
      const lineDur = (end - start) / Math.max(1, lines.length);
      const podY = isVertical ? subY : subPos === 'middle' ? Math.round(height * 0.45) : Math.round(height * 0.36);

      for (let lIdx = 0; lIdx < lines.length; lIdx++) {
        const lStart = start + lIdx * lineDur;
        const lEnd = lIdx === lines.length - 1 ? end : start + (lIdx + 1) * lineDur;
        const stacked = lines
          .map((ln, idx) => {
            const safe = escapeAssText(ln);
            if (idx === lIdx) return `{\\1c&H00FFFFFF&\\alpha&H00&\\fscx105\\fscy105\\t(0,75,\\fscx100\\fscy100)}${safe}{\\r}`;
            if (idx < lIdx) return `{\\1c&H00D4D4D8&\\alpha&H48&}${safe}{\\r}`;
            return `{\\1c&H00A1A1AA&\\alpha&H7A&}${safe}{\\r}`;
          })
          .join('\\N');

        pushSub(lStart, lEnd, `{\\an5\\pos(${centerX},${podY})\\blur0.6}${stacked}`);
      }
      continue;
    }

    // Jika karaoke aktif (atau gaya hormozi/neon), sorot kata-demi-kata dengan timestamp asli Whisper atau distribusi rata!
    if (useKaraoke) {
      const isUpper = subtitleStyle !== 'pov' && subtitleStyle !== 'minimal';
      const timedWords =
        Array.isArray(sub.words) && sub.words.length > 0
          ? sub.words
              .map((w) => ({
                word: stripEmoji(stripEmphasisMarks(String(w.word || ''))),
                start: Math.max(start, Number(w.start) || start),
                end: Math.min(end, Math.max((Number(w.start) || start) + 0.06, Number(w.end) || end)),
              }))
              .filter((w) => w.word)
          : (() => {
              const splitW = rawText.split(/\s+/).filter(Boolean);
              const wDur = (end - start) / Math.max(1, splitW.length);
              return splitW.map((w, i) => ({
                word: w,
                start: start + i * wDur,
                end: i === splitW.length - 1 ? end : start + (i + 1) * wDur,
              }));
            })();

      // Pastikan timestamp per-kata ketat monotonik tanpa tumpang tindih 1ms pun!
      for (let i = 1; i < timedWords.length; i++) {
        if (timedWords[i].start <= timedWords[i - 1].start) {
          timedWords[i].start = timedWords[i - 1].start + 0.06;
        }
        if (timedWords[i - 1].end > timedWords[i].start) {
          timedWords[i - 1].end = timedWords[i].start;
        }
      }

      const groupSize = timedWords.length <= 4 ? timedWords.length : 3;
      for (let g = 0; g < timedWords.length; g += groupSize) {
        const grp = timedWords.slice(g, g + groupSize);
        for (let wIdx = 0; wIdx < grp.length; wIdx++) {
          const wStart = grp[wIdx].start;
          const nextWStart =
            wIdx === grp.length - 1 ? (timedWords[g + groupSize]?.start ?? end) : grp[wIdx + 1].start;
          const safeEnd = Math.max(wStart + 0.05, Math.min(end, nextWStart));
          if (safeEnd <= wStart + 0.02) continue;
          const renderedLine = grp
            .map((item, idx) => {
              const displayWord = isUpper ? item.word.toUpperCase() : item.word;
              const safeWord = escapeAssText(displayWord);
              if (idx === wIdx) {
                return `{\\1c${chosenHighlightHex}\\fscx110\\fscy110\\t(0,65,\\fscx100\\fscy100)}${safeWord}{\\r}`;
              }
              return safeWord;
            })
            .join(' ');
          pushSub(wStart, safeEnd, `{\\an5\\pos(${centerX},${subY})\\blur0.5}${renderedLine}`);
        }
      }
      continue;
    }

    if (subtitleStyle === 'podcast_clean') {
      const balanced = balanceWrapLines(rawText.toUpperCase(), isVertical ? 20 : 34)
        .split('\\N')
        .map((part) => escapeAssText(part))
        .join('\\N');
      pushSub(start, end, `{\\an5\\pos(${centerX},${subY})\\blur0.4\\fscx97\\fscy97\\t(0,55,\\fscx100\\fscy100)}${balanced}`);
      continue;
    }

    const balanced = balanceWrapLines(rawText, isVertical ? 22 : 34)
      .split('\\N')
      .map((part) => escapeAssText(part))
      .join('\\N');
    pushSub(start, end, `{\\an5\\pos(${centerX},${subY})\\blur0.6\\fscx95\\fscy95\\t(0,65,\\fscx100\\fscy100)}${balanced}`);
  }

  // Kartu sorotan: teks konteks di atas lingkaran wajah, kata kunci besar di bawahnya
  if (cardWins.length > 0) {
    const geo = emphasis.cardGeometry;
    const r = Math.round(geo.d / 2);
    const k = Math.round(r * 0.5523);
    // Lingkaran dengan koordinat positif (0..2r) lalu ditempatkan dari sudut kiri-atas agar presisi
    const P = (x, y) => `${x + r} ${y + r}`;
    const ring = `m ${P(0, -r)} b ${P(k, -r)} ${P(r, -k)} ${P(r, 0)} b ${P(r, k)} ${P(k, r)} ${P(0, r)} b ${P(-k, r)} ${P(-r, k)} ${P(-r, 0)} b ${P(-r, -k)} ${P(-k, -r)} ${P(0, -r)}`;
    for (const cw of cardWins) {
      const kw = escapeAssText(stripEmoji(String(cw.word || '')).toLowerCase().slice(0, 24));
      const lineWords = stripEmoji(String(cw.line || '')).toLowerCase().split(/\s+/).filter(Boolean);
      const ki = lineWords.findIndex((x) => normalizeWord(x) === normalizeWord(cw.word));
      const ctxWords = (ki > 0 ? lineWords.slice(Math.max(0, ki - 6), ki) : lineWords.filter((x) => normalizeWord(x) !== normalizeWord(cw.word)).slice(0, 6));
      const ctx = escapeAssText(ctxWords.join(' ').slice(0, 42));
      const a = formatAssTime(cw.start);
      const b = formatAssTime(cw.end);
      events.push(`Dialogue: 4,${a},${b},Ring,,0,0,0,,{\\an7\\pos(${centerX - r},${geo.cy - r})\\p1}${ring}{\\p0}`);
      if (ctx) {
        events.push(
          `Dialogue: 4,${a},${b},CardSmall,,0,0,0,,{\\an2\\pos(${centerX},${geo.cy - r - Math.round(height * 0.028)})\\fad(90,0)}${ctx}`
        );
      }
      events.push(
        `Dialogue: 4,${a},${b},CardBig,,0,0,0,,{\\an8\\pos(${centerX},${geo.cy + r + Math.round(height * 0.022)})\\fscx78\\fscy78\\t(0,120,\\fscx104\\fscy104)\\t(120,200,\\fscx100\\fscy100)}${kw}`
      );
    }
  }

  if (watermark) {
    events.push(
      `Dialogue: 3,${formatAssTime(0)},${formatAssTime(Math.max(1, clipDuration))},Watermark,,0,0,0,,${escapeAssText(watermarkLabel())}`
    );
  }

  if (events.length === 0) return null;

  return `[Script Info]
Title: CobaKlip Export
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${mainStyleLine}
${povStyleLine}
${handleStyleLine}
${wmStyleLine}
${teaserStyleLine}
${kwBigStyleLine}
${cardSmallStyleLine}
${cardBigStyleLine}
${ringStyleLine}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}

function getColorFilterExpr(preset) {
  switch (preset) {
    case 'vivid':
      return 'eq=contrast=1.08:saturation=1.22:brightness=0.02,unsharp=5:5:0.5';
    case 'cinema':
      return 'eq=contrast=1.12:saturation=0.92:brightness=-0.02,colorbalance=rs=0.03:bs=-0.03,unsharp=5:5:0.35';
    case 'crisp':
      return 'eq=contrast=1.05:saturation=1.08:brightness=0.01,unsharp=5:5:0.55';
    case 'bw':
      return 'hue=s=0,eq=contrast=1.15';
    case 'teal':
      // Teal & orange: bayangan kehijauan-biru, kulit tetap hangat (gaya editor sinematik TikTok)
      return 'colorbalance=rs=-0.08:gs=0.02:bs=0.07:rm=-0.02:bm=0.02:rh=0.07:gh=0.01:bh=-0.05,eq=contrast=1.1:saturation=1.06:brightness=-0.02,unsharp=5:5:0.4';
    case 'moody':
      return 'eq=contrast=1.16:saturation=0.74:brightness=-0.05:gamma=0.96,colorbalance=bs=0.04:bm=0.02:rh=0.02,unsharp=5:5:0.35';
    case 'warm':
      return 'colorbalance=rs=0.06:gs=0.01:bs=-0.05:rm=0.04:bm=-0.04:rh=0.03:bh=-0.03,eq=contrast=1.04:saturation=1.12:brightness=0.01';
    case 'film':
      return "eq=contrast=0.94:saturation=0.82:brightness=0.02,curves=all='0/0.07 0.5/0.52 1/0.93',colorbalance=rs=0.03:bs=-0.02:rh=0.02";
    case 'natural':
    default:
      return 'eq=contrast=1.02:saturation=1.04';
  }
}

/**
 * Membuat sumber baru yang bagian-bagiannya sudah dibuang:
 * - jeda hening (bila removeSilence)
 * - rentang yang dipilih pengguna lewat transkrip (cutRanges, detik relatif terhadap awal klip)
 * Mengembalikan mapTime() untuk memetakan waktu lama -> waktu baru (subtitle & keyframe ikut bergeser).
 */
async function buildMagicCutSource({ inputPath, startSec, durationSec, alreadySliced, hasAudio, removeSilence = true, cutRanges = [] }) {
  if (durationSec < 2) return null;
  const removals = [];

  if (removeSilence && hasAudio && durationSec >= 5) {
    const detectArgs = ['-y'];
    if (!alreadySliced) detectArgs.push('-ss', String(startSec), '-t', String(durationSec));
    else detectArgs.push('-t', String(durationSec));
    detectArgs.push('-i', inputPath, '-vn', '-af', 'silencedetect=noise=-32dB:d=0.65', '-f', 'null', '-');
    const { stderr } = await runProcess(FFMPEG_BIN, detectArgs, { timeoutMs: 60000 });
    const silStarts = [...stderr.matchAll(/silence_start:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    const silEnds = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    const pad = 0.12;
    for (let i = 0; i < silStarts.length; i++) {
      const sStart = Math.max(0, silStarts[i] + pad);
      const sEnd = Math.min(durationSec, (silEnds[i] ?? durationSec) - pad);
      if (sEnd - sStart > 0.3) removals.push({ start: sStart, end: sEnd });
    }
  }

  for (const r of Array.isArray(cutRanges) ? cutRanges : []) {
    const st = Math.max(0, Number(r?.start) || 0);
    const en = Math.min(durationSec, Number(r?.end) || 0);
    if (en - st > 0.1) removals.push({ start: st, end: en });
  }
  if (removals.length === 0) return null;

  removals.sort((x, y) => x.start - y.start);
  const keep = [];
  let cursor = 0;
  for (const r of removals) {
    if (r.start > cursor + 0.2) keep.push({ start: cursor, end: r.start });
    cursor = Math.max(cursor, r.end);
  }
  if (durationSec - cursor > 0.2) keep.push({ start: cursor, end: durationSec });

  const merged = [];
  for (const seg of keep) {
    const prev = merged[merged.length - 1];
    if (prev && seg.start <= prev.end + 0.15) prev.end = Math.max(prev.end, seg.end);
    else merged.push({ ...seg });
  }
  if (merged.length === 0 || merged.length > 40) return null;
  const keptDur = merged.reduce((acc, sg) => acc + (sg.end - sg.start), 0);
  if (durationSec - keptDur < 0.3 || keptDur < 1.5) return null;

  const tempOut = path.join(SUBS_DIR, `mcut_${crypto.randomBytes(6).toString('hex')}.mp4`);
  const fParts = [];
  const concatInputs = [];
  merged.forEach((seg, idx) => {
    const a = seg.start.toFixed(3);
    const b = seg.end.toFixed(3);
    fParts.push(`[0:v]trim=start=${a}:end=${b},setpts=PTS-STARTPTS[v${idx}]`);
    if (hasAudio) fParts.push(`[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS[a${idx}]`);
    concatInputs.push(hasAudio ? `[v${idx}][a${idx}]` : `[v${idx}]`);
  });
  fParts.push(`${concatInputs.join('')}concat=n=${merged.length}:v=1:a=${hasAudio ? 1 : 0}${hasAudio ? '[vout][aout]' : '[vout]'}`);

  // Seek di input (bukan decode dari detik 0) -> jauh lebih cepat untuk video unggahan panjang
  const inArgs = alreadySliced ? ['-t', String(durationSec)] : ['-ss', String(startSec), '-t', String(durationSec)];
  await runProcess(
    FFMPEG_BIN,
    [
      '-y',
      ...inArgs,
      '-i',
      inputPath,
      '-filter_complex',
      fParts.join(';'),
      '-map',
      '[vout]',
      ...(hasAudio ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '192k'] : ['-an']),
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '16',
      tempOut,
    ],
    { timeoutMs: Math.max(180000, Math.round(durationSec * 6000)) }
  );

  const mapTime = (t) => {
    let acc = 0;
    for (const seg of merged) {
      if (t <= seg.start) return acc;
      if (t <= seg.end) return acc + (t - seg.start);
      acc += seg.end - seg.start;
    }
    return acc;
  };

  return { tempPath: tempOut, keptDuration: keptDur, mapTime };
}

async function buildTeaserPrependedSource({ inputPath, startSec, durationSec, alreadySliced, hasAudio, teaserStart, teaserDur }) {
  const tempOut = path.join(SUBS_DIR, `teaser_${crypto.randomBytes(6).toString('hex')}.mp4`);
  const base = alreadySliced ? 0 : startSec;
  const tStart = Math.max(0, Math.min(durationSec - teaserDur, teaserStart));
  const tA = (base + tStart).toFixed(3);
  const tB = (base + tStart + teaserDur).toFixed(3);
  const mA = base.toFixed(3);
  const mB = (base + durationSec).toFixed(3);

  const fParts = [
    `[0:v]trim=start=${tA}:end=${tB},setpts=PTS-STARTPTS[tv]`,
    `[0:v]trim=start=${mA}:end=${mB},setpts=PTS-STARTPTS[mv]`,
  ];
  const args = ['-y', '-i', inputPath];

  if (hasAudio) {
    fParts.push(
      `[0:a]atrim=start=${tA}:end=${tB},asetpts=PTS-STARTPTS[ta]`,
      `[0:a]atrim=start=${mA}:end=${mB},asetpts=PTS-STARTPTS[ma]`,
      `[tv][ta][mv][ma]concat=n=2:v=1:a=1[vout][aout]`
    );
    args.push('-filter_complex', fParts.join(';'), '-map', '[vout]', '-map', '[aout]');
  } else {
    fParts.push(`[tv][mv]concat=n=2:v=1:a=0[vout]`);
    args.push('-filter_complex', fParts.join(';'), '-map', '[vout]');
  }

  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18');
  if (hasAudio) args.push('-c:a', 'aac', '-b:a', '160k');
  args.push(tempOut);

  await runProcess(FFMPEG_BIN, args, { timeoutMs: 120000 });
  return tempOut;
}

/**
 * Kalibrasi otomatis offset konstan antara subtitle (misal dari YouTube json3/vtt) dan gelombang suara aktual MP4.
 * Hanya menggeser jika terdeteksi offset konsisten (median 0.14–1.10d dengan sebaran rapat <= 0.40d) pada >= 3 transisi jeda!
 */
async function autoCalibrateSubtitlesToAudio(inputPath, startSec, durationSec, subtitles) {
  if (!Array.isArray(subtitles) || subtitles.length < 4 || durationSec < 4) return subtitles;
  try {
    const args = [];
    if (startSec > 0) args.push('-ss', String(startSec.toFixed(3)));
    args.push('-t', String(durationSec.toFixed(3)), '-i', inputPath, '-vn', '-af', 'silencedetect=noise=-28dB:d=0.22', '-f', 'null', '-');
    const { stderr } = await runProcess(FFMPEG_BIN, args, { timeoutMs: 25000 });
    const silEnds = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => parseFloat(m[1]));
    if (silEnds.length < 3) return subtitles;

    // Cari baris subtitle yang muncul setelah jeda diam (>= 0.28s) lalu ukur jaraknya ke onset suara terdekat
    const deltas = [];
    for (let i = 1; i < subtitles.length; i++) {
      const gap = Number(subtitles[i].start) - Number(subtitles[i - 1].end);
      if (gap < 0.25) continue;
      const subStart = Number(subtitles[i].start);
      let bestDelta = Infinity;
      for (const onset of silEnds) {
        const d = onset - subStart;
        if (Math.abs(d) < Math.abs(bestDelta)) bestDelta = d;
      }
      if (Math.abs(bestDelta) <= 1.2) {
        deltas.push(bestDelta);
      }
    }
    if (deltas.length < 3) return subtitles;
    deltas.sort((a, b) => a - b);
    const median = deltas[Math.floor(deltas.length / 2)];
    const q1 = deltas[Math.floor(deltas.length * 0.25)];
    const q3 = deltas[Math.floor(deltas.length * 0.75)];
    const iqr = q3 - q1;

    // Hanya geser jika sebaran sangat konsisten (iqr <= 0.38s) dan offset signifikan (0.14s..1.10s)
    if (iqr <= 0.38 && Math.abs(median) >= 0.14 && Math.abs(median) <= 1.1) {
      const shift = Math.round(median * 100) / 100;
      return subtitles.map((s) => ({
        ...s,
        start: Math.max(0, Math.round((Number(s.start) + shift) * 100) / 100),
        end: Math.min(durationSec, Math.max(0.1, Math.round((Number(s.end) + shift) * 100) / 100)),
        words: Array.isArray(s.words)
          ? s.words.map((wd) => ({
              ...wd,
              start: Math.max(0, Math.round((Number(wd.start) + shift) * 100) / 100),
              end: Math.min(durationSec, Math.max(0.06, Math.round((Number(wd.end) + shift) * 100) / 100)),
            }))
          : undefined,
      }));
    }
  } catch {
    // abaikan jika gagal
  }
  return subtitles;
}

/**
 * AI Active-Speaker Face Tracking (Lokal/Docker dengan FFmpeg):
 * 1. Deteksi semua pergantian sudut kamera (scene cuts) via FFmpeg `select='gt(scene,0.16)'`.
 * 2. Pecah shot panjang (>7.5d) agar bisa mengikuti pergantian pembicara di dalam 2-shot/4-shot lebar.
 * 3. Ekstrak thumbnail mikro 320x180 berpanduan garis skala (20/35/50/65/80%) secara paralel.
 * 4. Satu panggilan Gemini Vision mengembalikan koordinat X% (14..86) TEPAT di wajah/hidung pembicara aktif setiap shot!
 */
export async function detectActiveSpeakerKeyframes({
  inputPath,
  startSec = 0,
  durationSec = 30,
  alreadySliced = false,
  subtitles = [],
  apiKey = '',
}) {
  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key || key.startsWith('gsk_') || key.startsWith('sk-')) {
    throw new Error('Auto-Track Wajah Pembicara AI membutuhkan API Key Google Gemini di Pengaturan.');
  }
  const safeStart = Math.max(0, Number(startSec) || 0);
  const dur = Math.max(2, Number(durationSec) || 30);
  const tempDir = path.join(SUBS_DIR, `track_${crypto.randomBytes(5).toString('hex')}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    // 1) Deteksi potongan kamera cepat (~1-2 detik; threshold 0.12 menangkap cut halus studio podcast gelap!)
    const scArgs = [];
    if (!alreadySliced && safeStart > 0) scArgs.push('-ss', String(safeStart.toFixed(3)));
    scArgs.push('-t', String(dur.toFixed(3)), '-i', inputPath, '-vf', "select='gt(scene,0.12)',showinfo", '-f', 'null', '-');
    const scRes = await runProcess(FFMPEG_BIN, scArgs, { timeoutMs: 45000 }).catch(() => ({ stderr: '' }));
    const rawCuts = [...String(scRes.stderr || '').matchAll(/pts_time:([\d.]+)/g)]
      .map((m) => Math.round(parseFloat(m[1]) * 100) / 100)
      .filter((t) => Number.isFinite(t) && t > 0.5 && t < dur - 0.5);

    const cleanCuts = [0];
    for (const ct of rawCuts) {
      if (ct - cleanCuts[cleanCuts.length - 1] >= 0.7) cleanCuts.push(ct);
    }
    cleanCuts.push(Math.round(dur * 100) / 100);

    // 2) Bangun segmen shot (shot > 7d dipecah tiap ~4.5d agar bisa pan antar pembicara dalam 2-shot/4-shot!)
    const segments = [];
    for (let i = 0; i < cleanCuts.length - 1; i++) {
      const s = cleanCuts[i];
      const e = cleanCuts[i + 1];
      const segDur = e - s;
      if (segDur > 7.0) {
        const partsCount = Math.ceil(segDur / 4.5);
        const step = segDur / partsCount;
        for (let p = 0; p < partsCount; p++) {
          segments.push({
            start: Math.round((s + p * step) * 100) / 100,
            end: Math.round((s + (p + 1) * step) * 100) / 100,
            isCut: p === 0,
          });
        }
      } else {
        segments.push({ start: s, end: e, isCut: true });
      }
    }

    // Batasi maksimal 20 segmen (gabungkan segmen terpendek) agar cepat & presisi
    while (segments.length > 20) {
      let minIdx = 0;
      let minDur = Infinity;
      for (let i = 0; i < segments.length; i++) {
        const d = segments[i].end - segments[i].start;
        if (d < minDur) {
          minDur = d;
          minIdx = i;
        }
      }
      if (minIdx > 0) {
        segments[minIdx - 1].end = segments[minIdx].end;
        segments.splice(minIdx, 1);
      } else {
        segments[1].start = segments[0].start;
        segments.splice(0, 1);
      }
    }

    // 3) Ekstrak thumbnail bersih 480x270 (tanpa garis pengganggu!) untuk deteksi bounding-box wajah native Gemini box_2d
    const extracted = new Array(segments.length).fill(null);
    const concurrency = 4;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, segments.length) }, async () => {
      while (cursor < segments.length) {
        const idx = cursor++;
        const seg = segments[idx];
        const midRel = Math.round(((seg.start + seg.end) / 2) * 100) / 100;
        const seekAt = alreadySliced ? midRel : safeStart + midRel;
        const jpgPath = path.join(tempDir, `s_${idx}.jpg`);
        try {
          await runProcess(
            FFMPEG_BIN,
            ['-y', '-ss', String(seekAt.toFixed(3)), '-i', inputPath, '-vframes', '1', '-vf', 'scale=480:270', '-q:v', '5', jpgPath],
            { timeoutMs: 15000 }
          );
          if (fs.existsSync(jpgPath)) {
            extracted[idx] = fs.readFileSync(jpgPath).toString('base64');
          }
        } catch {
          extracted[idx] = null;
        }
      }
    });
    await Promise.all(workers);

    const validIndices = segments.map((_, i) => i).filter((i) => Boolean(extracted[i]));
    if (validIndices.length === 0) {
      throw new Error('Gagal mengekstrak frame untuk pelacakan wajah.');
    }

    // 4) Kirim dalam mini-batch paralel berisi 5 gambar agar ZERO attention-drift & akurasi box_2d ±1%!
    const batchSize = 5;
    const batches = [];
    for (let i = 0; i < validIndices.length; i += batchSize) {
      batches.push(validIndices.slice(i, i + batchSize));
    }

    const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
    let modelUsed = models[0];
    let lastErr = null;

    const detectBatch = async (batchIndices) => {
      const parts = [];
      for (const idx of batchIndices) {
        const seg = segments[idx];
        const segSubs = (Array.isArray(subtitles) ? subtitles : [])
          .filter((s) => Number(s.end) > seg.start && Number(s.start) < seg.end)
          .map((s) => String(s.text || '').trim())
          .filter(Boolean)
          .join(' ')
          .slice(0, 90);
        parts.push({
          text: `SHOT_${idx} (${seg.start}s–${seg.end}s${segSubs ? ` | speech: "${segSubs}"` : ''})`,
        });
        parts.push({ inlineData: { mimeType: 'image/jpeg', data: extracted[idx] } });
      }

      parts.push({
        text: `For each image (${batchIndices.map((i) => `SHOT_${i}`).join(', ')}), detect the exact 2D bounding box of the ACTIVE SPEAKER'S FACE (head/face region only, NOT body).
Rules:
- If only 1 person is visible, return that person's face box_2d accurately (even if off-center!).
- If 2 or more people are visible, choose ONLY the ONE person who is actively speaking (open mouth, gesturing, leaning into mic) — NEVER return an empty box between two people.
- Use normalized [ymin, xmin, ymax, xmax] coordinates on a 0 to 1000 scale (0=top/left edge, 1000=bottom/right edge).
- If no human face exists in a shot, use [300, 420, 700, 580].
Return ONLY valid JSON:
{"detections":[{"idx":${batchIndices[0]},"box_2d":[220,510,490,660],"speaker":"short label"}]}`,
      });

      for (const model of models) {
        try {
          const resp = await fetchGeminiUrl(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts }],
                generationConfig: { responseMimeType: 'application/json', temperature: 0.05 },
              }),
              signal: AbortSignal.timeout(25000),
            }
          );
          if (!resp.ok) {
            const errTxt = await resp.text().catch(() => '');
            lastErr = new Error(`Gemini Vision ${resp.status}: ${errTxt.slice(0, 160)}`);
            continue;
          }
          const json = await resp.json();
          const rawText = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
          let items = [];
          try {
            const direct = JSON.parse(rawText);
            if (Array.isArray(direct)) items = direct;
            else if (Array.isArray(direct?.detections)) items = direct.detections;
            else if (Array.isArray(direct?.shots)) items = direct.shots;
          } catch {
            const obj = safeParseJsonObject(rawText);
            if (Array.isArray(obj?.detections)) items = obj.detections;
            else if (Array.isArray(obj?.shots)) items = obj.shots;
          }
          if (items.length > 0) {
            modelUsed = model;
            return items;
          }
        } catch (err) {
          lastErr = err;
        }
      }
      return [];
    };

    const batchResults = await Promise.all(batches.map((b) => detectBatch(b)));
    const allItems = batchResults.flat();
    if (allItems.length === 0) {
      throw lastErr || new Error('Gemini Vision tidak mengembalikan data pelacakan wajah.');
    }

    const shotMap = new Map();
    for (const item of allItems) {
      const idx = Number(item?.idx);
      const box = item?.box_2d || item?.box || item?.face_box;
      let faceX = null;
      if (Array.isArray(box) && box.length === 4 && box.every((v) => Number.isFinite(Number(v)))) {
        const xmin = Number(box[1]);
        const xmax = Number(box[3]);
        const scale = Math.max(xmin, xmax) <= 1.05 ? 100 : 0.1;
        faceX = Math.round(((xmin + xmax) / 2) * scale);
      } else if (Number.isFinite(Number(item?.face_x))) {
        faceX = Math.round(Number(item.face_x));
      }
      if (Number.isInteger(idx) && idx >= 0 && idx < segments.length && Number.isFinite(faceX)) {
        shotMap.set(idx, {
          faceX: Math.max(14, Math.min(86, faceX)),
          speaker: String(item.speaker || item.label || '').trim().slice(0, 32),
        });
      }
    }

    const keyframes = segments.map((seg, i) => {
      const hit = shotMap.get(i);
      const prevFx = i > 0 ? shotMap.get(i - 1)?.faceX ?? 50 : 50;
      return {
        start: seg.start,
        end: seg.end,
        faceX: hit ? hit.faceX : prevFx,
        isCut: Boolean(seg.isCut),
        speaker: hit?.speaker || '',
      };
    });

    return { keyframes, shotCount: keyframes.length, modelUsed };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Fallback Active-Speaker Face Tracking untuk Serverless / Vercel (TANPA FFmpeg):
 * Menganalisa langsung segmen video YouTube melalui Gemini Multimodal Vision (fps=0.5).
 */
export async function detectYoutubeSpeakerKeyframesWithGemini({
  videoUrl,
  startSec = 0,
  endSec = 30,
  subtitles = [],
  apiKey = '',
}) {
  const key = String(apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key || key.startsWith('gsk_') || key.startsWith('sk-')) {
    throw new Error('Auto-Track Wajah Pembicara AI membutuhkan API Key Google Gemini di Pengaturan.');
  }
  const safeStart = Math.max(0, Number(startSec) || 0);
  const safeEnd = Math.max(safeStart + 2, Number(endSec) || safeStart + 30);
  const clipDur = Math.round((safeEnd - safeStart) * 100) / 100;
  const subHint = (Array.isArray(subtitles) ? subtitles : [])
    .slice(0, 24)
    .map((s) => `[${Number(s.start || 0).toFixed(1)}s] ${String(s.text || '').trim()}`)
    .join('\n')
    .slice(0, 1400);

  const prompt = `Kamu adalah AI Active-Speaker Face Tracker untuk crop video 16:9 ke 9:16 pada potongan video berdurasi ${clipDur} detik (t=0.0 s/d t=${clipDur}).
Konteks ucapan:
${subHint || '(gunakan audio & gerakan bibir langsung di video)'}

TUGAS:
Catat setiap perubahan sudut kamera ATAU perpindahan posisi pembicara aktif dari detik 0.0 sampai ${clipDur}.
Untuk setiap segmen, tentukan:
- "start" & "end" (detik relatif 0.0..${clipDur}, saling menyambung tanpa celah)
- "face_x" (angka bulat 14..86): posisi horizontal TEPAT di tengah hidung/mata pembicara yang sedang berbicara (0=tepi kiri, 50=tengah, 100=tepi kanan). JANGAN menaruh di ruang kosong tengah antara 2 orang!
- "is_cut": true jika pergantian kamera (hard cut), false jika perpindahan dalam 1 shot yang sama.
- "speaker": label singkat pembicara.

Balas HANYA JSON valid:
{"shots":[{"start":0,"end":4.5,"face_x":62,"is_cut":true,"speaker":"Pembicara kanan"}]}`;

  const models = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'];
  let parsed = null;
  let modelUsed = models[0];
  let lastErr = null;

  for (const model of models) {
    try {
      const resp = await fetchGeminiUrl(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    fileData: { fileUri: videoUrl, mimeType: 'video/mp4' },
                    videoMetadata: {
                      startOffset: `${Math.floor(safeStart)}s`,
                      endOffset: `${Math.ceil(safeEnd)}s`,
                      fps: 0.5,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(28000),
        }
      );
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => '');
        lastErr = new Error(`Gemini Vision ${resp.status}: ${errTxt.slice(0, 160)}`);
        continue;
      }
      const json = await resp.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      parsed = safeParseJsonObject(rawText);
      if (parsed && Array.isArray(parsed.shots) && parsed.shots.length > 0) {
        modelUsed = model;
        break;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (!parsed || !Array.isArray(parsed.shots) || parsed.shots.length === 0) {
    throw lastErr || new Error('Gagal melacak wajah pembicara dari video YouTube.');
  }

  const normalized = parsed.shots
    .map((sh) => ({
      start: Math.max(0, Math.min(clipDur, Math.round((Number(sh.start) || 0) * 100) / 100)),
      end: Math.max(0, Math.min(clipDur, Math.round((Number(sh.end) || clipDur) * 100) / 100)),
      faceX: Math.max(14, Math.min(86, Math.round(Number(sh.face_x) || 50))),
      isCut: sh.is_cut !== false,
      speaker: String(sh.speaker || '').trim().slice(0, 32),
    }))
    .filter((k) => k.end > k.start + 0.15)
    .sort((a, b) => a.start - b.start)
    .slice(0, 20);

  if (normalized.length === 0) {
    return {
      keyframes: [{ start: 0, end: clipDur, faceX: 50, isCut: true, speaker: '' }],
      shotCount: 1,
      modelUsed,
    };
  }

  // Pastikan keyframe saling sambung penuh dari 0 sampai clipDur
  normalized[0].start = 0;
  for (let i = 1; i < normalized.length; i++) {
    normalized[i].start = normalized[i - 1].end;
  }
  normalized[normalized.length - 1].end = clipDur;

  return { keyframes: normalized, shotCount: normalized.length, modelUsed };
}

/**
 * Bangun ekspresi FFmpeg `crop` dinamis per-frame dengan centering geometris presisi:
 *   x = clip(iw * faceX(t) - ow/2, 0, iw - ow)
 * - Pada hard cut (isCut=true): langsung SNAP seketika tanpa blur/wobble.
 * - Di dalam shot panjang (isCut=false): transisi pan linear mulus 0.45 detik!
 */
function buildDynamicCropExpr(keyframes, targetW, targetH) {
  const clean = (Array.isArray(keyframes) ? keyframes : [])
    .filter((k) => Number.isFinite(Number(k?.start)) && Number.isFinite(Number(k?.end)) && Number.isFinite(Number(k?.faceX)))
    .map((k) => ({
      start: Math.max(0, Number(k.start)),
      end: Math.max(0, Number(k.end)),
      faceX: Math.max(14, Math.min(86, Number(k.faceX))),
      isCut: k.isCut !== false,
    }))
    .filter((k) => k.end > k.start + 0.05)
    .sort((a, b) => a.start - b.start)
    .slice(0, 22);

  if (clean.length === 0) return null;

  const valExprs = clean.map((seg, i) => {
    const fx = seg.faceX / 100;
    if (i > 0 && !seg.isCut) {
      const prevFx = clean[i - 1].faceX / 100;
      const diff = fx - prevFx;
      if (Math.abs(diff) >= 0.025) {
        const sign = diff >= 0 ? '+' : '';
        return `(${prevFx.toFixed(4)}${sign}${diff.toFixed(4)}*min(1,(t-${seg.start.toFixed(2)})/0.45))`;
      }
    }
    return fx.toFixed(4);
  });

  let faceXExpr = valExprs[valExprs.length - 1];
  for (let i = clean.length - 2; i >= 0; i--) {
    faceXExpr = `if(lt(t,${clean[i].end.toFixed(2)}),${valExprs[i]},${faceXExpr})`;
  }

  // Potong langsung di resolusi sumber (posisi wajah dalam persen lebar, jadi hasilnya sama persis)
  const ar = (targetW / targetH).toFixed(6);
  return `crop=w='trunc(min(iw,ih*${ar})/2)*2':h='trunc(min(ih,iw/${ar})/2)*2':x='clip(iw*(${faceXExpr})-ow/2,0,iw-ow)':y='(ih-oh)/2'`;
}

/** Topeng lingkaran (putih di dalam, hitam di luar) untuk wajah di kartu sorotan. Dibuat sekali lalu dipakai ulang. */
async function ensureCircleMask(d) {
  const p = path.join(SUBS_DIR, `circle_mask_${d}.png`);
  if (fs.existsSync(p)) return p;
  const r = d / 2;
  const tmp = `${p}.${crypto.randomBytes(3).toString('hex')}.png`;
  // Tepi sedikit lembut (anti-alias 1.5 px)
  await runProcess(FFMPEG_BIN, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=${d}x${d}:d=1`,
    '-vf',
    `format=gray,geq=lum='255*clip((${(r - 1).toFixed(1)}-hypot(X-${r},Y-${r}))/1.5+0.5,0,1)'`,
    '-frames:v',
    '1',
    tmp,
  ]);
  fs.renameSync(tmp, p);
  return p;
}

export async function renderClipVideo({
  clipId,
  inputPath,
  outputPath,
  startSec,
  endSec,
  aspectRatio = '9:16',
  cropMode = 'fit',
  subtitleStyle = 'podcast',
  subtitles = [],
  hookText = '',
  enableZoom = false,
  editConfig = {},
  watermark = false,
  alreadySliced = false,
  onProgress = null,
  previewLowRes = false,
}) {
  const safeStart = Math.max(0, Number(startSec) || 0);
  let rawDuration = Math.max(1, (Number(endSec) || safeStart + 5) - safeStart);
  const speed = Math.max(0.75, Math.min(1.5, Number(editConfig.speed) || 1));
  const { w, h } = getTargetDimensions(aspectRatio);

  let hasAudio = true;
  let srcW = 1920;
  let srcH = 1080;
  try {
    const meta = await probeVideo(inputPath);
    hasAudio = meta.hasAudio;
    srcW = meta.width || srcW;
    srcH = meta.height || srcH;
  } catch {
    hasAudio = true;
  }

  const tempFiles = [];
  let effectiveInput = inputPath;
  let effectiveSliced = alreadySliced;
  let workingSubs = Array.isArray(subtitles) ? subtitles : [];
  let workingKeyframes = Array.isArray(editConfig.cameraKeyframes) ? editConfig.cameraKeyframes.map((k) => ({ ...k })) : [];
  let teaserDurationOut = 0;

  try {
    // 1) Magic Cut (hapus jeda hening) + bagian yang dibuang pengguna lewat transkrip
    const userCuts = Array.isArray(editConfig.cutRanges) ? editConfig.cutRanges : [];
    if (editConfig.removeSilence || userCuts.length > 0) {
      try {
        const mc = await buildMagicCutSource({
          inputPath: effectiveInput,
          startSec: safeStart,
          durationSec: rawDuration,
          alreadySliced: effectiveSliced,
          hasAudio,
          removeSilence: Boolean(editConfig.removeSilence),
          cutRanges: userCuts,
        });
        if (mc) {
          tempFiles.push(mc.tempPath);
          effectiveInput = mc.tempPath;
          effectiveSliced = true;
          rawDuration = mc.keptDuration;
          workingSubs = workingSubs.map((s) => {
            const mapped = {
              ...s,
              start: Math.round(mc.mapTime(Number(s.start) || 0) * 100) / 100,
              end: Math.round(mc.mapTime(Number(s.end) || 0) * 100) / 100,
            };
            if (!Array.isArray(s.words) || s.words.length === 0) return { ...mapped, words: undefined };
            // Kata yang ikut terbuang (durasinya jadi ~0) dihapus dari teks baris juga
            const keptWords = s.words
              .map((wd) => ({
                ...wd,
                start: Math.round(mc.mapTime(Number(wd.start) || 0) * 100) / 100,
                end: Math.round(mc.mapTime(Number(wd.end) || 0) * 100) / 100,
              }))
              .filter((wd) => wd.end - wd.start >= 0.03);
            if (keptWords.length === 0) return { ...mapped, end: mapped.start };
            return {
              ...mapped,
              start: keptWords[0].start,
              end: Math.max(keptWords[0].start + 0.1, keptWords[keptWords.length - 1].end),
              text: keptWords.length === s.words.length ? s.text : keptWords.map((wd) => wd.word).join(' '),
              words: keptWords,
            };
          });
          if (workingKeyframes.length > 0) {
            workingKeyframes = workingKeyframes
              .map((k) => ({
                ...k,
                start: Math.round(mc.mapTime(Number(k.start) || 0) * 100) / 100,
                end: Math.round(mc.mapTime(Number(k.end) || 0) * 100) / 100,
              }))
              .filter((k) => k.end > k.start + 0.05);
          }
        }
      } catch (err) {
        console.warn('[CobaKlip Magic Cut skipped]:', err.message);
      }
    }

    // 2) Teaser Hook 3–5 Detik di Depan (Cuplikan Klimaks)
    const ht = editConfig.hookTeaser;
    if (ht?.enabled && rawDuration >= 8) {
      const tDur = Math.max(2, Math.min(5, Number(ht.durationSec) || 3.5));
      const tStart = Math.max(0, Math.min(rawDuration - tDur, Number(ht.startSec) || rawDuration * 0.55));
      try {
        const mergedPath = await buildTeaserPrependedSource({
          inputPath: effectiveInput,
          startSec: safeStart,
          durationSec: rawDuration,
          alreadySliced: effectiveSliced,
          hasAudio,
          teaserStart: tStart,
          teaserDur: tDur,
        });
        tempFiles.push(mergedPath);
        effectiveInput = mergedPath;
        effectiveSliced = true;
        rawDuration = rawDuration + tDur;
        teaserDurationOut = tDur / speed;
        workingSubs = workingSubs.map((s) => ({
          ...s,
          start: (Number(s.start) || 0) + tDur,
          end: (Number(s.end) || 0) + tDur,
          words: Array.isArray(s.words)
            ? s.words.map((wd) => ({
                ...wd,
                start: (Number(wd.start) || 0) + tDur,
                end: (Number(wd.end) || 0) + tDur,
              }))
            : undefined,
        }));
        if (workingKeyframes.length > 0) {
          const teaserHit =
            workingKeyframes.find((k) => k.end > tStart && k.start < tStart + tDur) || workingKeyframes[0];
          const shifted = workingKeyframes.map((k) => ({
            ...k,
            start: Math.round(((Number(k.start) || 0) + tDur) * 100) / 100,
            end: Math.round(((Number(k.end) || 0) + tDur) * 100) / 100,
          }));
          workingKeyframes = [
            { start: 0, end: Math.round(tDur * 100) / 100, faceX: teaserHit?.faceX ?? 50, isCut: true },
            ...shifted,
          ];
        }
      } catch (err) {
        console.warn('[CobaKlip Teaser Hook skipped]:', err.message);
      }
    }

    const outDuration = Math.max(0.8, rawDuration / speed);

    // Kalibrasi akustik otomatis jika user tidak mengatur offset manual (subOffsetSec === 0) dan bukan hasil Whisper/VAD!
    const manualOffsetSec = Math.max(-5, Math.min(5, Number(editConfig.subOffsetSec) || 0));
    const alreadyAcousticAligned =
      workingSubs.length > 0 &&
      (String(workingSubs[0]?.id || '').startsWith('wh_') || String(workingSubs[0]?.id || '').startsWith('gm_'));
    if (hasAudio && manualOffsetSec === 0 && !alreadyAcousticAligned && workingSubs.length >= 4 && !editConfig.removeSilence && userCuts.length === 0 && !ht?.enabled) {
      workingSubs = await autoCalibrateSubtitlesToAudio(
        effectiveInput,
        effectiveSliced ? 0 : safeStart,
        rawDuration,
        workingSubs
      );
    }

    // Sesuaikan timestamp subtitle dengan subOffsetSec + kecepatan video agar 100% sinkron!
    const subOffsetSec = manualOffsetSec;
    const speedSyncedSubs = workingSubs
      .map((s) => ({
        ...s,
        start: Math.max(0, Math.round(((Number(s.start || 0) + subOffsetSec) / speed) * 100) / 100),
        end: Math.max(0.1, Math.round(((Number(s.end || 0) + subOffsetSec) / speed) * 100) / 100),
        words: Array.isArray(s.words)
          ? s.words.map((wd) => ({
              ...wd,
              start: Math.max(0, Math.round(((Number(wd.start || 0) + subOffsetSec) / speed) * 100) / 100),
              end: Math.max(0.06, Math.round(((Number(wd.end || 0) + subOffsetSec) / speed) * 100) / 100),
            }))
          : undefined,
      }))
      .filter((s) => s.end > s.start + 0.08 && s.start < outDuration);

    // Momen Sorotan: zoom kata kunci, kartu kata kunci, kilat hitam-putih (ala editan CapCut manual)
    const wantZoom = editConfig.emphasisZoom === true || editConfig.cameraStyle === 'smart_zoom';
    const singleFrame = !['split', 'gaming_split'].includes(cropMode) && editConfig.cameraStyle !== 'auto_podcast';
    const wantCards = Boolean(editConfig.keywordCards) && singleFrame && h >= w;
    const wantBw = Boolean(editConfig.bwMoments);
    let emphasis = null;
    if ((wantZoom || wantCards || wantBw) && speedSyncedSubs.length > 0) {
      const moments = pickEmphasisMoments(speedSyncedSubs, {
        duration: outDuration,
        level: ['low', 'medium', 'high'].includes(editConfig.emphasisLevel) ? editConfig.emphasisLevel : 'medium',
        zoom: wantZoom,
        cards: wantCards,
        bw: wantBw,
        skipBefore: teaserDurationOut + 0.5,
      });
      if (moments.length > 0) {
        const d = Math.round((w * 0.5) / 2) * 2;
        emphasis = {
          moments,
          windows: emphasisWindows(moments),
          cardTheme: editConfig.cardTheme === 'dark' ? 'dark' : 'light',
          cardGeometry: { d, cy: Math.round(h * 0.46) },
        };
      }
    }

    const assContent = buildProClipperAssFile({
      subtitles: speedSyncedSubs,
      subtitleStyle,
      hookText,
      cropMode,
      watermark,
      editConfig,
      width: w,
      height: h,
      clipDuration: outDuration,
      teaserDuration: teaserDurationOut,
      teaserLabel: ht?.label || 'CUPLIKAN',
      emphasis,
    });

    let assFilePath = null;
    if (assContent) {
      // Nama unik per render: pratinjau & render penuh klip yang sama tidak saling menimpa
      assFilePath = path.join(SUBS_DIR, `${clipId}_${crypto.randomBytes(4).toString('hex')}.ass`);
      fs.writeFileSync(assFilePath, assContent, 'utf8');
      tempFiles.push(assFilePath);
    }

    const fontsOpt = fs.existsSync(FONTS_DIR) ? `:fontsdir='${escapeFfmpegFilterPath(FONTS_DIR)}'` : '';
    const assFilter = assFilePath ? `ass='${escapeFfmpegFilterPath(assFilePath)}'${fontsOpt}` : null;
    const colorGrade = getColorFilterExpr(editConfig.colorPreset || 'crisp');
    const mirrorFilter = editConfig.mirror ? ',hflip' : '';
    const speedFilter = speed !== 1 ? `,setpts=PTS/${speed.toFixed(3)}` : '';
    const vignetteFilter = editConfig.vignette ? ',vignette=PI/4.6' : '';
    const letterboxFilter = editConfig.letterbox
      ? `,drawbox=x=0:y=0:w=iw:h=ih*0.09:color=black@1:t=fill,drawbox=x=0:y=ih*0.91:w=iw:h=ih*0.09:color=black@1:t=fill`
      : '';
    const fadeFilter =
      editConfig.fadeInOut !== false
        ? `,fade=t=in:st=0:d=0.2,fade=t=out:st=${Math.max(0.3, outDuration - 0.25).toFixed(2)}:d=0.25`
        : '';

    const cameraStyle = editConfig.cameraStyle || (enableZoom ? 'punch_zoom' : 'static');
    const zoomWins = (emphasis?.windows.zoom || []).slice(0, 40);
    const zoomAmt = editConfig.emphasisLevel === 'high' ? 0.16 : editConfig.emphasisLevel === 'low' ? 0.09 : 0.12;
    // z(t) = 1 + amt * envelope; masuk cepat 0.08 dtk (punch), keluar halus 0.18 dtk
    const smartZoomFactor = zoomWins.length
      ? `(1+${zoomAmt}*(${zoomWins
          .map((z) => `between(t,${z.start.toFixed(2)},${z.end.toFixed(2)})*min(min(1,(t-${z.start.toFixed(2)})/0.08),min(1,(${z.end.toFixed(2)}-t)/0.18))`)
          .join('+')}))`
      : null;
    const motionZoomExpr = (tw, th) => {
      if (smartZoomFactor) {
        // Fokus sedikit di atas tengah agar wajah tetap di bingkai saat di-zoom
        return `,scale=w='trunc(iw*${smartZoomFactor}/2)*2':h='trunc(ih*${smartZoomFactor}/2)*2':eval=frame,crop=${tw}:${th}:(iw-${tw})/2:(ih-${th})*0.42`;
      }
      if (cameraStyle === 'ken_burns') {
        return `,scale=w='trunc(iw*(1+0.07*min(t/${outDuration.toFixed(2)},1))/2)*2':h='trunc(ih*(1+0.07*min(t/${outDuration.toFixed(2)},1))/2)*2':eval=frame,crop=${tw}:${th}`;
      }
      if (cameraStyle === 'punch_zoom' || enableZoom) {
        return `,scale=w='trunc(iw*if(lt(mod(t,8),4),1,1.06)/2)*2':h='trunc(ih*if(lt(mod(t,8),4),1,1.06)/2)*2':eval=frame,crop=${tw}:${th}`;
      }
      return '';
    };

    const barHexMap = {
      yellow: '0xFFE600',
      white: '0xFFFFFF',
      green: '0x8CF73E',
      red: '0xFF4D5E',
      cyan: '0x38BDF8',
    };
    const barColor = barHexMap[editConfig.highlightColor] || '0xEA580C';
    const grainFilter = editConfig.grain ? ',noise=alls=7:allf=t' : '';
    const postChain = `${speedFilter}${vignetteFilter}${grainFilter}${letterboxFilter}${fadeFilter}`;

    const args = ['-y'];
    if (!effectiveSliced) {
      args.push('-ss', String(safeStart), '-t', String(rawDuration));
    } else {
      args.push('-t', String(rawDuration));
    }
    args.push('-i', effectiveInput);
    let cardMaskPath = null;
    if (emphasis?.windows.cards.length) {
      cardMaskPath = await ensureCircleMask(emphasis.cardGeometry.d);
      args.push('-loop', '1', '-framerate', '30', '-t', outDuration.toFixed(2), '-i', cardMaskPath);
    }

    let baseGraph = '';
    if (cropMode === 'gaming_split' && h > w) {
      // GAMING MODE (Facecam Atas + Gameplay Bawah dengan kotak facecam custom!)
      const fb = editConfig.facecamBox || {};
      const bx = Math.max(0, Math.min(0.85, Number(fb.x ?? 0.72)));
      const by = Math.max(0, Math.min(0.85, Number(fb.y ?? 0.66)));
      const bw = Math.max(0.12, Math.min(1 - bx, Number(fb.w ?? 0.26)));
      const bh = Math.max(0.12, Math.min(1 - by, Number(fb.h ?? 0.30)));
      const camRatio = Math.max(0.28, Math.min(0.48, Number(fb.camRatio ?? 0.38)));
      const camH = Math.floor((h * camRatio) / 2) * 2;
      const gameH = h - camH;

      baseGraph = [
        `[0:v]split=2[vcam][vgame]`,
        `[vcam]crop=w='trunc(iw*${bw.toFixed(4)}/2)*2':h='trunc(ih*${bh.toFixed(4)}/2)*2':x='trunc(iw*${bx.toFixed(4)})':y='trunc(ih*${by.toFixed(4)})',${colorGrade}${mirrorFilter},scale=${w}:${camH}:force_original_aspect_ratio=increase,crop=${w}:${camH}[gcam]`,
        `[vgame]${colorGrade}${mirrorFilter},scale=${w}:${gameH}:force_original_aspect_ratio=increase,crop=${w}:${gameH}[ggame]`,
        `[gcam][ggame]vstack=inputs=2,drawbox=x=0:y=${camH - 2}:w=${w}:h=4:color=black@0.88:t=fill${postChain}[vpre]`,
      ].join(';');
    } else if (cameraStyle === 'auto_podcast' && h > w) {
      const halfH = Math.floor(h / 2);
      baseGraph = [
        `[0:v]split=4[vl][vr][cl][cr]`,
        `[vl]crop=iw/2:ih:0:0,scale=${w}:${halfH}:force_original_aspect_ratio=increase,crop=${w}:${halfH},${colorGrade}${mirrorFilter}[top]`,
        `[vr]crop=iw/2:ih:iw/2:0,scale=${w}:${halfH}:force_original_aspect_ratio=increase,crop=${w}:${halfH},${colorGrade}${mirrorFilter}[bot]`,
        `[top][bot]vstack=inputs=2[camsplit]`,
        `[cl]crop=iw/2:ih:0:0,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},${colorGrade}${mirrorFilter}[camleft]`,
        `[cr]crop=iw/2:ih:iw/2:0,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},${colorGrade}${mirrorFilter}[camright]`,
        `[camsplit][camleft]overlay=0:0:enable='between(mod(t,13.5),4.5,9.0)'[sw1]`,
        `[sw1][camright]overlay=0:0:enable='gte(mod(t,13.5),9.0)'${postChain}[vpre]`,
      ].join(';');
    } else if (cropMode === 'fit') {
      // Optimasi 10x lebih cepat: downscale BG ke 1/4 resolusi -> boxblur halus -> scale ke target (hasil visual identik!)
      const bgW = Math.max(120, Math.floor(w / 4 / 2) * 2);
      const bgH = Math.max(120, Math.floor(h / 4 / 2) * 2);
      baseGraph = `[0:v]split=2[bg][fg];[bg]scale=${bgW}:${bgH}:force_original_aspect_ratio=increase,crop=${bgW}:${bgH},boxblur=10:4,scale=${w}:${h}:flags=bilinear,eq=brightness=-0.10:saturation=0.90${mirrorFilter}[bgblur];[fg]scale=${w}:${h}:force_original_aspect_ratio=decrease,${colorGrade}${mirrorFilter}[fgcard];[bgblur][fgcard]overlay=(W-w)/2:(H-h)/2${motionZoomExpr(w, h)}${postChain}[vpre]`;
    } else if (cropMode === 'split' && h > w) {
      const halfH = Math.floor(h / 2 / 2) * 2;
      baseGraph = `[0:v]split=2[vleft][vright];[vleft]crop=iw/2:ih:0:0,${colorGrade}${mirrorFilter},scale=${w}:${halfH}:force_original_aspect_ratio=increase,crop=${w}:${halfH}${motionZoomExpr(w, halfH)}[top];[vright]crop=iw/2:ih:iw/2:0,${colorGrade}${mirrorFilter},scale=${w}:${halfH}:force_original_aspect_ratio=increase,crop=${w}:${halfH}${motionZoomExpr(w, halfH)}[bot];[top][bot]vstack=inputs=2,drawbox=x=0:y=${halfH - 2}:w=${w}:h=4:color=black@0.88:t=fill${postChain}[vpre]`;
    } else {
      const dynamicCropExpr =
        cameraStyle === 'auto_track' && workingKeyframes.length > 0
          ? buildDynamicCropExpr(workingKeyframes, w, h)
          : null;
      if (dynamicCropExpr) {
        baseGraph = `[0:v]${dynamicCropExpr},${colorGrade}${mirrorFilter},scale=${w}:${h},setsar=1${smartZoomFactor ? motionZoomExpr(w, h) : ''}${postChain}[vpre]`;
      } else {
        const hasCustomFocal = Number.isFinite(Number(editConfig.focalX));
        const focalPct = hasCustomFocal
          ? Math.max(0, Math.min(100, Number(editConfig.focalX))) / 100
          : cropMode === 'left'
            ? 0
            : cropMode === 'right'
              ? 1
              : 0.5;
        // Potong area sumber dulu baru diperbesar: warna diproses di resolusi asli (2–6x lebih sedikit piksel)
        const ar = (w / h).toFixed(6);
        const cropExpr = `crop=w='trunc(min(iw,ih*${ar})/2)*2':h='trunc(min(ih,iw/${ar})/2)*2':x='(iw-ow)*${focalPct.toFixed(4)}':y='(ih-oh)/2'`;
        baseGraph = `[0:v]${cropExpr},${colorGrade}${mirrorFilter},scale=${w}:${h},setsar=1${motionZoomExpr(w, h)}${postChain}[vpre]`;
      }
    }

    let graph = baseGraph;
    let outLabel = 'vpre';
    const betweenSum = (wins) => wins.map((x) => `between(t,${x.start.toFixed(2)},${x.end.toFixed(2)})`).join('+');

    // Sorotan hitam-putih sesaat
    const bwWins = (emphasis?.windows.bw || []).slice(0, 12);
    if (bwWins.length) {
      graph = `${graph};[${outLabel}]hue=s='if(${betweenSum(bwWins)},0,1)'[vbw]`;
      outLabel = 'vbw';
    }

    // Kartu kata kunci: latar polos + wajah dalam lingkaran (teks dari file .ass)
    const cardWins = (emphasis?.windows.cards || []).slice(0, 12);
    if (cardWins.length && cardMaskPath) {
      const { d, cy } = emphasis.cardGeometry;
      const fgH = cropMode === 'fit' ? Math.floor(Math.min(h, (w * srcH) / Math.max(1, srcW)) / 2) * 2 : h;
      const sq = Math.max(64, Math.floor(Math.min(w * 0.8, fgH * 0.92) / 2) * 2);
      const srcCy = cropMode === 'fit' ? Math.round(h / 2) : Math.round(h * 0.42);
      const cropY = Math.max(0, Math.min(h - sq, srcCy - sq / 2));
      const bg = emphasis.cardTheme === 'dark' ? '0x101012' : '0xF7F7F5';
      graph = [
        graph,
        `[${outLabel}]split=2[cm][cf]`,
        `[cf]crop=${sq}:${sq}:${Math.round((w - sq) / 2)}:${cropY},scale=${d}:${d},format=yuva420p[cface]`,
        `[1:v]scale=${d}:${d},format=gray[cmask]`,
        `[cface][cmask]alphamerge[ccirc]`,
        `color=c=${bg}:s=${w}x${h}:r=30:d=${outDuration.toFixed(2)}[cbg]`,
        `[cbg][ccirc]overlay=x=${Math.round((w - d) / 2)}:y=${Math.round(cy - d / 2)}:shortest=1[ccard]`,
        `[cm][ccard]overlay=0:0:enable='${betweenSum(cardWins)}'[vcard]`,
      ].join(';');
      outLabel = 'vcard';
      if (editConfig.flashTransition !== false) {
        const flashes = cardWins.flatMap((c) => [
          { start: c.start, end: c.start + 0.07 },
          { start: c.end, end: c.end + 0.06 },
        ]);
        graph = `${graph};[${outLabel}]drawbox=x=0:y=0:w=iw:h=ih:color=white@0.75:t=fill:enable='${betweenSum(flashes)}'[vflash]`;
        outLabel = 'vflash';
      }
    }

    if (editConfig.progressBar) {
      const barH = Math.max(6, Math.round(h * 0.005));
      graph = `${graph};color=c=${barColor}@0.92:s=${w}x${barH}:d=${outDuration.toFixed(2)}:r=30[pbar];[${outLabel}][pbar]overlay=x='-W+(W*min(t/${outDuration.toFixed(2)},1))':y=0:shortest=1[vout]`;
      outLabel = 'vout';
    }
    if (assFilter) {
      // Subtitle paling akhir agar selalu di atas kartu, bar, dan efek
      graph = `${graph};[${outLabel}]${assFilter}[vsub]`;
      outLabel = 'vsub';
    }
    if (previewLowRes) {
      // Pratinjau cepat: setengah resolusi, cukup untuk mengecek subtitle, bingkai & warna
      graph = `${graph};[${outLabel}]scale=trunc(iw/4)*2:trunc(ih/4)*2[vlow]`;
      outLabel = 'vlow';
    }
    args.push('-filter_complex', graph, '-map', `[${outLabel}]`);
    if (hasAudio) args.push('-map', '0:a?');
    args.push('-t', outDuration.toFixed(2));

    // Pengaturan encoder menyesuaikan mesin: RAM kecil -> thread dibatasi & preset tercepat agar tidak OOM.
    // FFMPEG_THREADS hanya dipakai bila diisi angka > 1; selain itu FFmpeg memakai semua inti.
    const lowMemContainer = os.totalmem() < 2.2 * 1024 * 1024 * 1024;
    const cores = Math.max(1, os.cpus().length);
    const envThreads = Number(process.env.FFMPEG_THREADS) || 0;
    if (envThreads > 1) {
      args.push('-threads', String(envThreads));
    } else if (lowMemContainer) {
      args.push('-threads', '2');
    }
    const preset = previewLowRes || lowMemContainer || cores <= 2 ? 'ultrafast' : cores <= 4 ? 'superfast' : 'veryfast';
    args.push('-r', '30', '-c:v', 'libx264', '-preset', preset, '-crf', previewLowRes ? '30' : '21', '-pix_fmt', 'yuv420p');

    if (hasAudio) {
      const afParts = [];
      if (speed !== 1) afParts.push(`atempo=${speed.toFixed(3)}`);
      if (editConfig.voiceBoost !== false) {
        afParts.push('highpass=f=70', 'acompressor=threshold=-18dB:ratio=2.8:attack=10:release=120', 'dynaudnorm=f=150:g=15:p=0.92');
      }
      if (editConfig.fadeInOut !== false) {
        afParts.push('afade=t=in:st=0:d=0.18', `afade=t=out:st=${Math.max(0.25, outDuration - 0.2).toFixed(2)}:d=0.2`);
      }
      if (afParts.length > 0) {
        args.push('-af', afParts.join(','));
      }
      args.push('-c:a', 'aac', '-b:a', '160k');
    } else {
      args.push('-an');
    }

    // Metadata MP4 Custom (Author / Copyright)
    const metaAuthor = stripEmoji(editConfig.metaAuthor || editConfig.creatorHandle || 'CobaKlip Creator').slice(0, 64);
    const metaCopyright = stripEmoji(editConfig.metaCopyright || '').slice(0, 80);
    args.push('-metadata', `artist=${metaAuthor}`);
    if (metaCopyright) args.push('-metadata', `copyright=${metaCopyright}`);
    args.push('-metadata', 'comment=Edited with CobaKlip Studio');

    args.push('-movflags', '+faststart', '-progress', 'pipe:1', '-nostats', outputPath);

    // Batas waktu mengikuti durasi klip & kekuatan mesin (dulu tetap 240 dtk -> klip panjang di VPS kecil gagal)
    const perSec = cores <= 1 ? 14 : cores <= 2 ? 9 : 5;
    const timeoutMs = Math.max(300000, Math.round(outDuration * perSec * 1000));
    const totalUs = outDuration * 1e6;
    let lastPct = -1;
    try {
      await runProcess(FFMPEG_BIN, args, {
        timeoutMs,
        onStdout: onProgress
          ? (txt) => {
              const m = [...txt.matchAll(/out_time_(?:us|ms)=(\d+)/g)].pop();
              if (!m) return;
              const pct = Math.min(99, Math.floor((Number(m[1]) / totalUs) * 100));
              if (pct > lastPct) {
                lastPct = pct;
                onProgress(pct);
              }
            }
          : null,
      });
    } catch (ffErr) {
      if (outputPath && fs.existsSync(outputPath)) {
        try { fs.unlinkSync(outputPath); } catch { /* ignore */ }
      }
      throw ffErr;
    }
    return outputPath;
  } finally {
    for (const tf of tempFiles) {
      if (tf && fs.existsSync(tf)) {
        try {
          fs.unlinkSync(tf);
        } catch {
          // ignore
        }
      }
    }
  }
}

/**
 * Kompilasi Gabung Multi-Klip: Menyatukan 2–10 MP4 hasil render menjadi 1 video kompilasi utuh!
 */
export async function compileClipsVideo({ inputPaths, outputPath, metaAuthor = '', metaCopyright = '' }) {
  const validPaths = (inputPaths || []).filter((p) => p && fs.existsSync(p));
  if (validPaths.length < 2) {
    throw new Error('Pilih minimal 2 klip yang sudah dirender untuk digabungkan.');
  }

  const args = ['-y'];
  for (const p of validPaths) {
    args.push('-i', p);
  }

  // Ukuran kompilasi mengikuti klip pertama (dulu selalu 1080x1920 -> klip 16:9 jadi berbingkai hitam tebal).
  // Klip tanpa trek audio diberi audio hening agar concat tidak gagal.
  const metas = await Promise.all(validPaths.map((p) => probeVideo(p).catch(() => null)));
  const outW = Math.floor((metas[0]?.width || 1080) / 2) * 2;
  const outH = Math.floor((metas[0]?.height || 1920) / 2) * 2;
  const fParts = [];
  const concatRefs = [];
  validPaths.forEach((_, idx) => {
    fParts.push(
      `[${idx}:v]scale=${outW}:${outH}:force_original_aspect_ratio=decrease,pad=${outW}:${outH}:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p,setsar=1[v${idx}]`
    );
    if (metas[idx]?.hasAudio === false) {
      fParts.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${Math.max(0.1, metas[idx]?.durationSec || 1).toFixed(2)}[a${idx}]`);
    } else {
      fParts.push(`[${idx}:a]aresample=48000,aformat=channel_layouts=stereo[a${idx}]`);
    }
    concatRefs.push(`[v${idx}][a${idx}]`);
  });
  fParts.push(`${concatRefs.join('')}concat=n=${validPaths.length}:v=1:a=1[vout][aout]`);

  args.push(
    '-filter_complex',
    fParts.join(';'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'fast',
    '-crf',
    '19',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '160k'
  );
  if (metaAuthor) args.push('-metadata', `artist=${stripEmoji(metaAuthor).slice(0, 64)}`);
  if (metaCopyright) args.push('-metadata', `copyright=${stripEmoji(metaCopyright).slice(0, 80)}`);
  args.push('-movflags', '+faststart', outputPath);

  await runProcess(FFMPEG_BIN, args, { timeoutMs: 300000 });
  return outputPath;
}
