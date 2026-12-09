import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronDown,
  ArrowLeft,
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Film,
  Focus,
  Gamepad2,
  Globe,
  Layers,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Save,
  Scissors,
  Search,
  Trash2,
  Volume2,
  VolumeX,
  Undo2,
  Redo2,
  Archive,
  ImageDown,
  Eye,
} from 'lucide-react';
import { api, formatDurationShort, formatTimecode } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { YoutubePreviewPlayer } from '../components/YoutubePreviewPlayer';
import { UserMenu } from '../components/UserMenu';
import { clipColor } from '../lib/clipColors';
import type { BrandKit, Clip, EditConfig, FacecamBox, HookTeaser, Project, SubtitleLine, TranscriptCue, User } from '../types';
import {
  emphasisWindows,
  keywordIndexOfLine,
  pickEmphasisMoments,
  stripEmphasisMarks,
  timedWordsOf,
  zoomAt,
} from '../../shared/emphasis.js';

const DEFAULT_FACECAM: FacecamBox = { x: 0.72, y: 0.66, w: 0.26, h: 0.3, camRatio: 0.38 };
const DEFAULT_TEASER: HookTeaser = { enabled: false, startSec: 12, durationSec: 3.5, label: 'CUPLIKAN' };

const DEFAULT_EDIT_CONFIG: EditConfig = {
  colorPreset: 'crisp',
  speed: 1,
  subScale: 1,
  subPosition: 'bottom',
  subOffsetSec: 0,
  highlightColor: 'yellow',
  karaokeMode: false,
  autoEmoji: false,
  titlePosition: 'auto',
  titleTiming: 'full',
  cameraStyle: 'static',
  facecamBox: DEFAULT_FACECAM,
  hookTeaser: DEFAULT_TEASER,
  removeSilence: false,
  vignette: false,
  progressBar: false,
  letterbox: false,
  creatorHandle: '',
  metaAuthor: '',
  metaCopyright: '',
  mirror: false,
  fadeInOut: true,
  voiceBoost: true,
  subFont: 'auto',
  emphasisZoom: false,
  keywordCards: false,
  bwMoments: false,
  flashTransition: true,
  emphasisLevel: 'medium',
  cardTheme: 'light',
  grain: false,
};

/** Efek yang dimatikan dulu setiap kali gaya cepat dipilih, agar sisa gaya sebelumnya tidak terbawa. */
const PRESET_EFFECT_RESET: Partial<EditConfig> = {
  emphasisZoom: false,
  keywordCards: false,
  bwMoments: false,
  grain: false,
  subFont: 'auto',
  karaokeMode: false,
};

/** Pengaturan yang hanya berlaku untuk satu klip (waktu relatif klip itu) — tidak ikut Brand Kit / salin gaya. */
const PER_CLIP_KEYS: (keyof EditConfig)[] = ['cameraKeyframes', 'cutRanges', 'subsEdited', 'subsStale', 'subOffsetSec', 'focalX'];
function styleOnly(cfg: Partial<EditConfig>): Partial<EditConfig> {
  const out: Partial<EditConfig> = { ...cfg };
  for (const k of PER_CLIP_KEYS) delete out[k];
  if (out.hookTeaser) {
    const { startSec: _drop, ...rest } = out.hookTeaser;
    out.hookTeaser = rest as HookTeaser;
  }
  return out;
}

const SMART_PRESETS: Array<{
  id: string;
  label: string;
  sub: string;
  badge?: string;
  patch: Partial<Clip>;
  edit: Partial<EditConfig>;
}> = [
  {
    id: 'sinematik_kata',
    label: 'Sinematik kata kunci',
    sub: 'Teal, kata besar, kartu wajah',
    badge: 'Baru',
    patch: { aspect_ratio: '9:16', crop_mode: 'center', subtitle_style: 'keyword', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hidden',
      titlePosition: 'hidden',
      subPosition: 'bottom',
      highlightColor: 'yellow',
      colorPreset: 'teal',
      vignette: true,
      progressBar: false,
      letterbox: false,
      emphasisZoom: true,
      keywordCards: true,
      bwMoments: true,
      cardTheme: 'light',
      emphasisLevel: 'medium',
      speed: 1,
    },
  },
  {
    id: 'explainer_kartu',
    label: 'Explainer edukasi',
    sub: 'Sorot merah, kartu putih',
    badge: 'Baru',
    patch: { aspect_ratio: '9:16', crop_mode: 'center', subtitle_style: 'keyword', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hook3s',
      titlePosition: 'auto',
      subPosition: 'middle',
      highlightColor: 'red',
      colorPreset: 'crisp',
      vignette: false,
      progressBar: true,
      letterbox: false,
      emphasisZoom: true,
      keywordCards: true,
      cardTheme: 'light',
      emphasisLevel: 'high',
      speed: 1.05,
    },
  },
  {
    id: 'pop_kata',
    label: 'Pop 1 kata',
    sub: 'Kata muncul satu-satu + zoom',
    badge: 'Baru',
    patch: { aspect_ratio: '9:16', crop_mode: 'center', subtitle_style: 'bounce', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hook3s',
      titlePosition: 'auto',
      subPosition: 'middle',
      highlightColor: 'yellow',
      colorPreset: 'vivid',
      vignette: false,
      progressBar: false,
      letterbox: false,
      emphasisZoom: true,
      emphasisLevel: 'high',
      speed: 1.05,
    },
  },
  {
    id: 'film_mood',
    label: 'Film / mood',
    sub: 'Teks halus, grain, bar hitam',
    badge: 'Baru',
    patch: { aspect_ratio: '9:16', crop_mode: 'center', subtitle_style: 'cinematic', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hidden',
      titlePosition: 'hidden',
      subPosition: 'bottom',
      highlightColor: 'yellow',
      colorPreset: 'film',
      vignette: true,
      progressBar: false,
      letterbox: true,
      grain: true,
      bwMoments: true,
      emphasisLevel: 'low',
      speed: 1,
    },
  },
  {
    id: 'podcast_pro',
    label: 'Podcast 2 orang',
    sub: 'Atas-bawah, teks putih',
    patch: { aspect_ratio: '9:16', crop_mode: 'split', subtitle_style: 'podcast_clean', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hidden',
      titlePosition: 'hidden',
      subPosition: 'middle',
      highlightColor: 'white',
      colorPreset: 'cinema',
      vignette: true,
      progressBar: false,
      letterbox: false,
      speed: 1,
    },
  },
  {
    id: 'podcast_closeup',
    label: 'Podcast 1 bingkai',
    sub: 'Ikuti pembicara',
    patch: { aspect_ratio: '9:16', crop_mode: 'center', subtitle_style: 'podcast_clean', enable_zoom: 0 },
    edit: {
      cameraStyle: 'auto_track',
      titleTiming: 'hidden',
      titlePosition: 'hidden',
      subPosition: 'middle',
      subScale: 1.05,
      highlightColor: 'green',
      colorPreset: 'crisp',
      vignette: false,
      progressBar: false,
      letterbox: false,
      speed: 1,
    },
  },
  {
    id: 'gaming_split',
    label: 'Streaming game',
    sub: 'Facecam + gameplay',
    patch: { aspect_ratio: '9:16', crop_mode: 'gaming_split', subtitle_style: 'hormozi', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      karaokeMode: true,
      titleTiming: 'hook3s',
      titlePosition: 'auto',
      subPosition: 'bottom',
      highlightColor: 'yellow',
      colorPreset: 'vivid',
      vignette: false,
      progressBar: false,
      letterbox: false,
      speed: 1,
    },
  },
  {
    id: 'gaming_pov',
    label: 'Gaming / POV',
    sub: 'Utuh + judul',
    patch: { aspect_ratio: '9:16', crop_mode: 'fit', subtitle_style: 'pov', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'full',
      titlePosition: 'auto',
      subPosition: 'bottom',
      colorPreset: 'vivid',
      vignette: false,
      progressBar: false,
      letterbox: false,
      speed: 1,
    },
  },
  {
    id: 'story_edukasi',
    label: 'Edukasi',
    sub: 'Cuplikan pembuka + bar',
    patch: { aspect_ratio: '9:16', crop_mode: 'fit', subtitle_style: 'hormozi', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hook3s',
      titlePosition: 'auto',
      subPosition: 'bottom',
      highlightColor: 'yellow',
      colorPreset: 'crisp',
      vignette: false,
      progressBar: true,
      letterbox: false,
      speed: 1.05,
    },
  },
  {
    id: 'debat_opini',
    label: 'Debat / opini',
    sub: 'Teks bergerak',
    patch: { aspect_ratio: '9:16', crop_mode: 'fit', subtitle_style: 'podcast', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hook3s',
      titlePosition: 'auto',
      subPosition: 'bottom',
      highlightColor: 'yellow',
      colorPreset: 'crisp',
      vignette: true,
      progressBar: true,
      letterbox: false,
      speed: 1.05,
    },
  },
  {
    id: 'raw_clean',
    label: 'Polos',
    sub: 'Tanpa teks',
    patch: { aspect_ratio: '4:3', crop_mode: 'center', subtitle_style: 'none', enable_zoom: 0 },
    edit: {
      cameraStyle: 'static',
      titleTiming: 'hidden',
      titlePosition: 'hidden',
      colorPreset: 'natural',
      vignette: false,
      progressBar: false,
      letterbox: false,
      speed: 1,
    },
  },
];

const COLOR_FILTERS: Record<EditConfig['colorPreset'], string> = {
  natural: 'none',
  crisp: 'contrast(1.06) saturate(1.08)',
  vivid: 'contrast(1.12) saturate(1.32) brightness(1.03)',
  cinema: 'contrast(1.16) saturate(0.88) brightness(0.97) sepia(0.08)',
  bw: 'grayscale(1) contrast(1.18)',
  teal: 'contrast(1.1) saturate(1.05) hue-rotate(-10deg) brightness(0.97)',
  moody: 'contrast(1.16) saturate(0.72) brightness(0.92)',
  warm: 'contrast(1.04) saturate(1.12) sepia(0.12)',
  film: 'contrast(0.92) saturate(0.82) sepia(0.1) brightness(1.03)',
};

const COLOR_OPTIONS: Array<{ id: EditConfig['colorPreset']; label: string }> = [
  { id: 'natural', label: 'Natural' },
  { id: 'crisp', label: 'Crisp' },
  { id: 'vivid', label: 'Vivid' },
  { id: 'cinema', label: 'Cinema' },
  { id: 'teal', label: 'Teal' },
  { id: 'moody', label: 'Moody' },
  { id: 'warm', label: 'Hangat' },
  { id: 'film', label: 'Film' },
  { id: 'bw', label: 'B&W' },
];

const SUBTITLE_STYLE_OPTIONS: Array<{ id: Clip['subtitle_style']; label: string; isNew?: boolean }> = [
  { id: 'keyword', label: 'Kata Kunci', isNew: true },
  { id: 'bounce', label: 'Pop 1 Kata', isNew: true },
  { id: 'cinematic', label: 'Sinematik', isNew: true },
  { id: 'podcast_clean', label: 'Podcast Clean' },
  { id: 'podcast', label: 'Podcast Kinetic' },
  { id: 'hormozi', label: 'Hormozi Bold' },
  { id: 'neon', label: 'CapCut Pop' },
  { id: 'pov', label: 'Meme / POV' },
  { id: 'minimal', label: 'Subtitle bersih' },
  { id: 'none', label: 'Tanpa teks' },
];

const FONT_OPTIONS: Array<{ id: NonNullable<EditConfig['subFont']>; label: string; family: string }> = [
  { id: 'auto', label: 'Bawaan', family: 'inherit' },
  { id: 'poppins', label: 'Poppins', family: "'Poppins ExtraBold', sans-serif" },
  { id: 'anton', label: 'Anton', family: "'Anton', sans-serif" },
  { id: 'bebas', label: 'Bebas', family: "'Bebas Neue', sans-serif" },
  { id: 'classic', label: 'Klasik', family: "'DejaVu Sans', Verdana, sans-serif" },
];

const HIGHLIGHT_HEX: Record<EditConfig['highlightColor'], string> = {
  yellow: '#FFE600',
  white: '#FFFFFF',
  green: '#26FF26',
  red: '#FF4D5E',
  cyan: '#38BDF8',
};

function mergeEditConfig(cfg?: Partial<EditConfig>): EditConfig {
  return {
    ...DEFAULT_EDIT_CONFIG,
    ...(cfg || {}),
  };
}

/**
 * Konversi posisi wajah pada frame asli 16:9 (faceX: 0..100%) ke persen pan CSS (0..100%)
 * sehingga preview 100% identik secara geometris dengan FFmpeg `clip(iw*faceX/100 - ow/2, 0, iw-ow)`.
 */
function faceXToPanPct(faceX: number, aspectRatio: Clip['aspect_ratio']): number {
  const scale =
    aspectRatio === '9:16'
      ? 3.1605
      : aspectRatio === '4:5'
        ? 2.2222
        : aspectRatio === '1:1'
          ? 1.7778
          : aspectRatio === '4:3'
            ? 1.3333
            : 1;
  if (scale <= 1.01) return 50;
  const r = 1 / scale;
  const pan = (faceX / 100 - r / 2) / (1 - r);
  return Math.max(0, Math.min(100, pan * 100));
}


type RenderResult = { clip: Clip; user?: User; creditCostMinutes?: number };
type RenderProgress = { stage: string; pct: number | null; queuePosition: number; elapsedSec: number } | null;
type RenderTick = (label: string, pct: number | null) => void;

const STAGE_LABEL: Record<string, string> = {
  queued: 'Menunggu giliran',
  preparing: 'Menyiapkan',
  downloading: 'Mengambil video',
  transcribing: 'Menyusun subtitle',
  tracking: 'Melacak wajah',
  encoding: 'Merender',
};

/** Ubah status render dari server menjadi teks singkat: tahap, persen, posisi antrean, perkiraan sisa waktu. */
function makeProgressFormatter() {
  let encStartAt = 0;
  let encStartPct = 0;
  return (p: RenderProgress): { label: string; pct: number | null } => {
    if (!p) return { label: 'Merender', pct: null };
    if (p.stage === 'queued') {
      return { label: p.queuePosition > 0 ? `Antre ke-${p.queuePosition}` : 'Menunggu giliran', pct: null };
    }
    if (p.stage === 'encoding' && typeof p.pct === 'number') {
      if (!encStartAt) {
        encStartAt = Date.now();
        encStartPct = p.pct;
      }
      const done = p.pct - encStartPct;
      let eta = '';
      if (done >= 3) {
        const secLeft = Math.round(((Date.now() - encStartAt) / 1000 / done) * (100 - p.pct));
        eta = secLeft >= 60 ? `, ±${Math.ceil(secLeft / 60)} mnt lagi` : `, ±${Math.max(3, secLeft)} dtk lagi`;
      }
      return { label: `Merender ${p.pct}%${eta}`, pct: p.pct };
    }
    return { label: STAGE_LABEL[p.stage] || 'Merender', pct: null };
  };
}

/** Pantau render yang sudah berjalan di server sampai selesai atau gagal. */
async function waitForRender(clipId: string, onTick?: RenderTick, creditCostMinutes?: number): Promise<RenderResult> {
  const started = Date.now();
  const fmt = makeProgressFormatter();
  // Maks 30 menit
  while (Date.now() - started < 30 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 2500));
    let res: { clip: Clip; user: User; progress?: RenderProgress };
    try {
      res = await api.get<{ clip: Clip; user: User; progress?: RenderProgress }>(`/api/clips/${clipId}`);
    } catch {
      continue; // jaringan putus sesaat, coba lagi
    }
    if (res.clip.status === 'rendered') return { ...res, creditCostMinutes };
    if (res.clip.status === 'failed') {
      throw new Error(res.clip.error_message || 'Render gagal.');
    }
    const f = fmt(res.progress ?? null);
    onTick?.(f.label, f.pct);
  }
  throw new Error('Render terlalu lama. Muat ulang halaman sebentar lagi untuk melihat hasilnya.');
}

/** Mulai render lalu pantau statusnya sampai MP4 selesai (render berjalan di latar belakang server). */
async function renderAndWait(clipId: string, onTick?: RenderTick): Promise<RenderResult> {
  const first = await api.post<RenderResult & { queued?: boolean; progress?: RenderProgress }>(`/api/clips/${clipId}/render`);
  if (!first.queued) return first;
  const f = makeProgressFormatter()(first.progress ?? null);
  onTick?.(f.label, f.pct);
  return waitForRender(clipId, onTick, first.creditCostMinutes);
}

/** Kelompok pengaturan yang bisa dibuka-tutup agar panel Edit tidak penuh sesak. */
function Group({
  title,
  hint,
  defaultOpen = true,
  children,
}: {
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details open={defaultOpen} className="group/g rounded-xl border border-zinc-800 bg-zinc-900/40">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
        <span>
          <span className="block text-[14px] font-semibold text-white">{title}</span>
          {hint && <span className="mt-0.5 block text-[12px] leading-snug text-zinc-400">{hint}</span>}
        </span>
        <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500 transition-transform group-open/g:rotate-180" />
      </summary>
      <div className="space-y-5 border-t border-zinc-800 px-4 pb-4 pt-4">{children}</div>
    </details>
  );
}

export function StudioPage() {
  const { projectId } = useParams();
  const { user, setUser } = useAuth();

  const videoRef = useRef<HTMLVideoElement>(null);

  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ck_studio_guide_done') !== '1';
    } catch {
      return true;
    }
  });
  const closeGuide = () => {
    setShowGuide(false);
    try {
      localStorage.setItem('ck_studio_guide_done', '1');
    } catch {
      // abaikan
    }
  };
  const [project, setProject] = useState<Project | null>(null);
  const [clips, setClips] = useState<Clip[]>([]);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'virality' | 'time'>('virality');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [draft, setDraft] = useState<Clip | null>(null);
  const [dirty, setDirty] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(0);
  const [autosaveFailed, setAutosaveFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [polishingSubs, setPolishingSubs] = useState(false);
  const [generatingCaption, setGeneratingCaption] = useState(false);
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [fetchingTranscript, setFetchingTranscript] = useState(false);
  const [transcriptQuery, setTranscriptQuery] = useState('');
  const [transcriptLimit, setTranscriptLimit] = useState(100);

  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeFocus, setReanalyzeFocus] = useState<'auto' | 'funny' | 'informative' | 'debate'>('auto');
  const [reanalyzeLength, setReanalyzeLength] = useState<'auto' | 'short' | 'medium' | 'long' | 'xl'>('auto');
  const [reanalyzePrompt, setReanalyzePrompt] = useState('');
  const [reanalyzeStartMin, setReanalyzeStartMin] = useState('');
  const [reanalyzeEndMin, setReanalyzeEndMin] = useState('');

  const [whispering, setWhispering] = useState(false);
  const [trackingFace, setTrackingFace] = useState(false);
  const autoSyncedIdsRef = useRef<Set<string>>(new Set());
  // Simpan salinan subtitle absolut (relatif ke awal video) per klip agar trim maju-mundur NON-DESTRUKTIF!
  const absSubCacheRef = useRef<Record<string, SubtitleLine[]>>({});
  const [translating, setTranslating] = useState(false);
  const [applyingAllStyle, setApplyingAllStyle] = useState(false);
  const [batchRenderProgress, setBatchRenderProgress] = useState<string | null>(null);
  const [batchFailed, setBatchFailed] = useState<{ id: string; title: string; error: string }[]>([]);
  const [renderTicks, setRenderTicks] = useState<Record<string, { label: string; pct: number | null }>>({});
  const resumedRendersRef = useRef<Set<string>>(new Set());
  // Riwayat untuk Urungkan / Ulangi (per klip yang sedang dibuka)
  const historyRef = useRef<{ clipId: string; past: Clip[]; future: Clip[]; lastPushAt: number }>({
    clipId: '',
    past: [],
    future: [],
    lastPushAt: 0,
  });
  const [historyTick, setHistoryTick] = useState(0);
  // Naik setiap kali draft berubah oleh pengguna; dipakai autosave agar tidak menimpa edit yang lebih baru
  const draftVersionRef = useRef(0);
  const [compiling, setCompiling] = useState(false);
  const [compiledUrl, setCompiledUrl] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const [coverUrl, setCoverUrl] = useState<{ clipId: string; preview: string; download: string } | null>(null);
  const [makingCover, setMakingCover] = useState(false);
  const [quickPreview, setQuickPreview] = useState<{ clipId: string; url: string; offsetSec: number } | null>(null);
  const [makingPreview, setMakingPreview] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [captionPlatform, setCaptionPlatform] = useState<'tiktok' | 'reels' | 'shorts'>('tiktok');
  const [copiedPlatform, setCopiedPlatform] = useState(false);
  const [brandKitName, setBrandKitName] = useState('');
  const [savingBrandKit, setSavingBrandKit] = useState(false);

  const [viewMode, setViewMode] = useState<'edit' | 'rendered'>('edit');
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [ytSeek, setYtSeek] = useState<{ sec: number; nonce: number } | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'edit' | 'subtitles' | 'transcript' | 'publish'>('edit');
  const [showSafeZone, setShowSafeZone] = useState(false);

  const isYoutubeStream = Boolean(project && project.source_type === 'youtube' && !project.video_url && project.youtube_id);
  const editCfg = useMemo(() => mergeEditConfig(draft?.edit_config), [draft?.edit_config]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3400);
  };

  useEffect(() => {
    if (!projectId) return;
    setLoading(true);
    api
      .get<{ project: Project; clips: Clip[] }>(`/api/projects/${projectId}`)
      .then((res) => {
        setProject(res.project);
        document.title = `${res.project.title.slice(0, 42)} · CobaKlip`;
        setClips(res.clips);
        res.clips.filter((c) => c.status === 'rendering').forEach((c) => resumeRender(c.id));
        if (res.clips.length > 0) {
          // Pilih klip skor viral tertinggi (urutan #1 di daftar Skor) saat pertama kali membuka Studio!
          const initialClip = [...res.clips].sort((a, b) => b.viral_score - a.viral_score)[0];
          setSelectedClipId(initialClip.id);
          setDraft(initialClip);
          setCurrentTime(initialClip.start_sec);
        }
      })
      .catch((err: any) => setError(err.message || 'Gagal memuat proyek.'))
      .finally(() => setLoading(false));
  }, [projectId]);

  // Sync local HTML5 video playbackRate with edit_config.speed
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = editCfg.speed || 1;
    }
  }, [editCfg.speed, selectedClipId, viewMode]);

  // High-precision 30fps clock loop untuk HTML5 <video> lokal (onTimeUpdate bawaan browser hanya ~3-4x/detik!)
  useEffect(() => {
    if (!playing || isYoutubeStream || viewMode !== 'edit') return;
    let rafId = 0;
    let lastEmit = 0;
    const step = (now: number) => {
      const v = videoRef.current;
      if (v && !v.paused && draft) {
        const t = v.currentTime;
        if (t >= draft.end_sec) {
          v.currentTime = draft.start_sec;
          setCurrentTime(draft.start_sec);
          lastEmit = now;
        } else if (now - lastEmit >= 33) {
          setCurrentTime(t);
          lastEmit = now;
        }
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing, isYoutubeStream, viewMode, draft?.start_sec, draft?.end_sec]);

  const sortedClips = useMemo(() => {
    const list = [...clips];
    if (sortBy === 'virality') list.sort((a, b) => b.viral_score - a.viral_score);
    else list.sort((a, b) => a.start_sec - b.start_sec);
    return list;
  }, [clips, sortBy]);

  // Warna klip tetap berdasarkan urutan waktu (tidak berubah saat daftar diurutkan ulang)
  const colorIndexById = useMemo(() => {
    const byTime = [...clips].sort((a, b) => a.start_sec - b.start_sec || String(a.created_at).localeCompare(String(b.created_at)));
    return Object.fromEntries(byTime.map((c, i) => [c.id, i])) as Record<string, number>;
  }, [clips]);
  const activeClipColor = draft ? clipColor(colorIndexById[draft.id] ?? 0).hex : '#FFFFFF';

  const selectClip = (clip: Clip) => {
    setSelectedClipId(clip.id);
    setDraft(JSON.parse(JSON.stringify(clip)));
    setDirty(false);
    setViewMode('edit');
    setPlaying(false);
    setError('');
    setCurrentTime(clip.start_sec);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = clip.start_sec;
    } else {
      setYtSeek({ sec: clip.start_sec, nonce: Date.now() });
    }
  };

  /** Simpan keadaan sekarang ke riwayat urungkan. Perubahan beruntun (mis. geser slider) digabung jadi satu langkah. */
  const pushHistory = (current: Clip | null) => {
    if (!current) return;
    const h = historyRef.current;
    if (h.clipId !== current.id) {
      historyRef.current = { clipId: current.id, past: [], future: [], lastPushAt: 0 };
    }
    const now = Date.now();
    if (now - historyRef.current.lastPushAt > 700) {
      historyRef.current.past.push(current);
      if (historyRef.current.past.length > 60) historyRef.current.past.shift();
    }
    historyRef.current.future = [];
    historyRef.current.lastPushAt = now;
    draftVersionRef.current += 1;
    setHistoryTick((t) => t + 1);
  };

  const updateDraft = (patch: Partial<Clip>) => {
    pushHistory(draft);
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true);
  };

  const canUndo = Boolean(draft && historyRef.current.clipId === draft.id && historyRef.current.past.length > 0);
  const canRedo = Boolean(draft && historyRef.current.clipId === draft.id && historyRef.current.future.length > 0);
  void historyTick;

  const undo = () => {
    const h = historyRef.current;
    if (!draft || h.clipId !== draft.id || h.past.length === 0) return;
    const prev = h.past.pop() as Clip;
    h.future.push(draft);
    h.lastPushAt = 0;
    delete absSubCacheRef.current[draft.id];
    draftVersionRef.current += 1;
    setDraft(prev);
    setDirty(true);
    setHistoryTick((t) => t + 1);
  };

  const redo = () => {
    const h = historyRef.current;
    if (!draft || h.clipId !== draft.id || h.future.length === 0) return;
    const next = h.future.pop() as Clip;
    h.past.push(draft);
    h.lastPushAt = 0;
    delete absSubCacheRef.current[draft.id];
    draftVersionRef.current += 1;
    setDraft(next);
    setDirty(true);
    setHistoryTick((t) => t + 1);
  };

  const cacheAbsSubtitles = (clipId: string, baseStartSec: number, subs: SubtitleLine[]) => {
    absSubCacheRef.current[clipId] = subs.map((s) => ({
      ...s,
      start: Math.round((s.start + baseStartSec) * 100) / 100,
      end: Math.round((s.end + baseStartSec) * 100) / 100,
      words: Array.isArray(s.words)
        ? s.words.map((w) => ({
            ...w,
            start: Math.round((w.start + baseStartSec) * 100) / 100,
            end: Math.round((w.end + baseStartSec) * 100) / 100,
          }))
        : undefined,
    }));
  };

  const projectAbsSubsToRange = (clipId: string, rangeStart: number, rangeEnd: number, fallbackSubs: SubtitleLine[], fallbackBase: number) => {
    if (!absSubCacheRef.current[clipId]) {
      cacheAbsSubtitles(clipId, fallbackBase, fallbackSubs);
    }
    const absList = absSubCacheRef.current[clipId] || [];
    const newDur = Math.max(1, rangeEnd - rangeStart);
    return absList
      .filter((s) => s.end > rangeStart + 0.05 && s.start < rangeEnd - 0.05)
      .map((s) => {
        const nextS = Math.max(0, Math.round((s.start - rangeStart) * 100) / 100);
        const nextE = Math.min(newDur, Math.round((s.end - rangeStart) * 100) / 100);
        const shiftedWords = Array.isArray(s.words)
          ? s.words
              .map((w) => {
                const ws = Math.max(nextS, Math.round((w.start - rangeStart) * 100) / 100);
                const we = Math.min(nextE, Math.round((w.end - rangeStart) * 100) / 100);
                return { ...w, start: ws, end: Math.max(ws + 0.04, we) };
              })
              .filter((w) => w.word && w.start < nextE)
          : undefined;
        return {
          ...s,
          start: nextS,
          end: nextE,
          words: shiftedWords && shiftedWords.length > 0 ? shiftedWords : undefined,
        };
      })
      .filter((s) => s.end > s.start + 0.1 && s.start < newDur);
  };

  /**
   * Subtitle untuk rentang klip baru setelah Mulai/Selesai digeser.
   * - Subtitle dari caption YouTube: dipotong ulang dari transkrip penuh, jadi bagian yang baru dilebarkan ikut bersubtitle.
   * - Subtitle hasil dengar audio / hasil edit: digeser non-destruktif dari salinan absolutnya.
   * subsStale = ada bagian baru tanpa subtitle akurat -> server mentranskrip ulang saat render.
   */
  const subtitlesForRange = (rangeStart: number, rangeEnd: number): { subs: SubtitleLine[]; stale: boolean } => {
    if (!draft) return { subs: [], stale: false };
    const cfg = mergeEditConfig(draft.edit_config);
    const fromAudio = draft.subtitles.length > 0 && draft.subtitles.every((sl) => String(sl.id || '').startsWith('wh_'));
    if (!cfg.subsEdited && !fromAudio && project?.transcript?.length) {
      const dur = Math.max(1, rangeEnd - rangeStart);
      const subs = project.transcript
        .filter((c) => c.end > rangeStart + 0.05 && c.start < rangeEnd - 0.05 && c.text?.trim())
        .map((c, idx) => {
          const relS = Math.max(0, Math.round((c.start - rangeStart) * 100) / 100);
          const relE = Math.min(dur, Math.round((c.end - rangeStart) * 100) / 100);
          const relWords = Array.isArray(c.words)
            ? c.words
                .map((w) => {
                  const ws = Math.max(relS, Math.round((w.start - rangeStart) * 100) / 100);
                  const we = Math.min(relE, Math.round((w.end - rangeStart) * 100) / 100);
                  return { word: w.word, start: ws, end: Math.max(ws + 0.04, we) };
                })
                .filter((w) => w.word && w.start < relE)
            : undefined;
          return { id: `tr_${idx + 1}`, start: relS, end: relE, text: c.text.trim(), words: relWords?.length ? relWords : undefined };
        })
        .filter((c) => c.end > c.start + 0.1);
      return { subs, stale: false };
    }
    if (!absSubCacheRef.current[draft.id]) cacheAbsSubtitles(draft.id, draft.start_sec, draft.subtitles);
    const abs = absSubCacheRef.current[draft.id] || [];
    const covStart = abs.length ? abs[0].start : draft.start_sec;
    const covEnd = abs.length ? abs[abs.length - 1].end : draft.end_sec;
    const stale = fromAudio && (rangeStart < covStart - 1.5 || rangeEnd > covEnd + 1.5);
    return { subs: projectAbsSubsToRange(draft.id, rangeStart, rangeEnd, draft.subtitles, draft.start_sec), stale };
  };

  // Non-destruktif: geser Mulai / Selesai tidak menghapus permanen subtitle di luar rentang (otomatis kembali saat dilebarkan!)
  const updateClipStartSynced = (nextStartRaw: number) => {
    if (!draft) return;
    const nextStart = Math.max(0, Math.min(draft.end_sec - 1, Math.round(nextStartRaw * 10) / 10));
    const delta = nextStart - draft.start_sec;
    const ranged = subtitlesForRange(nextStart, draft.end_sec);
    const shiftedSubs = ranged.subs;
    const baseCfg = { ...mergeEditConfig(draft.edit_config), subsStale: ranged.stale || mergeEditConfig(draft.edit_config).subsStale };
    // Bagian yang dibuang lewat transkrip ikut bergeser bersama awal klip
    const shiftedCuts = (baseCfg.cutRanges || [])
      .map((r) => ({ start: Math.round((r.start - delta) * 100) / 100, end: Math.round((r.end - delta) * 100) / 100 }))
      .filter((r) => r.end > 0.05)
      .map((r) => ({ start: Math.max(0, r.start), end: r.end }));
    const curKfs = baseCfg.cameraKeyframes;
    if (Array.isArray(curKfs) && curKfs.length > 0 && Math.abs(delta) > 0.01) {
      const newDur = Math.max(1, draft.end_sec - nextStart);
      const shiftedKfs = curKfs
        .map((k) => ({
          ...k,
          start: Math.max(0, Math.round((k.start - delta) * 100) / 100),
          end: Math.min(newDur, Math.round((k.end - delta) * 100) / 100),
        }))
        .filter((k) => k.end > k.start + 0.05);
      updateDraft({
        start_sec: nextStart,
        subtitles: shiftedSubs,
        edit_config: { ...baseCfg, cutRanges: shiftedCuts, cameraKeyframes: shiftedKfs },
      });
    } else {
      updateDraft({ start_sec: nextStart, subtitles: shiftedSubs, edit_config: { ...baseCfg, cutRanges: shiftedCuts } });
    }
  };

  const updateClipEndSynced = (nextEndRaw: number) => {
    if (!draft || !project) return;
    const nextEnd = Math.min(project.duration_sec, Math.max(draft.start_sec + 1, Math.round(nextEndRaw * 10) / 10));
    const ranged = subtitlesForRange(draft.start_sec, nextEnd);
    const cfg = mergeEditConfig(draft.edit_config);
    const newDur = nextEnd - draft.start_sec;
    updateDraft({
      end_sec: nextEnd,
      subtitles: ranged.subs,
      edit_config: {
        ...cfg,
        subsStale: ranged.stale || cfg.subsStale,
        cutRanges: (cfg.cutRanges || []).filter((r) => r.start < newDur - 0.1).map((r) => ({ start: r.start, end: Math.min(r.end, newDur) })),
      },
    });
  };

  const resliceSubtitlesFromTranscript = () => {
    if (!draft || !project?.transcript?.length) return;
    const dur = Math.max(1, draft.end_sec - draft.start_sec);
    const sliced = project.transcript
      .filter((c) => c.end > draft.start_sec && c.start < draft.end_sec && c.text?.trim())
      .map((c, idx) => {
        const relS = Math.max(0, Math.round((c.start - draft.start_sec) * 100) / 100);
        const relE = Math.min(dur, Math.round((c.end - draft.start_sec) * 100) / 100);
        const relWords = Array.isArray(c.words)
          ? c.words
              .map((w) => {
                const ws = Math.max(relS, Math.round((w.start - draft.start_sec) * 100) / 100);
                const we = Math.min(relE, Math.round((w.end - draft.start_sec) * 100) / 100);
                return { word: w.word, start: ws, end: Math.max(ws + 0.04, we) };
              })
              .filter((w) => w.word && w.start < relE)
          : undefined;
        return {
          id: `tr_${idx + 1}`,
          start: relS,
          end: relE,
          text: c.text.trim(),
          words: relWords && relWords.length > 0 ? relWords : undefined,
        };
      })
      .filter((c) => c.end > c.start + 0.1);
    if (sliced.length === 0) {
      showToast('Tidak ada baris transkrip pada rentang detik ini.');
      return;
    }
    delete absSubCacheRef.current[draft.id];
    updateDraft({ subtitles: sliced });
    updateEditConfig({ subOffsetSec: 0 });
    showToast(`${sliced.length} baris subtitle disinkronkan dari transkrip.`);
  };

  const updateEditConfig = (patch: Partial<EditConfig>) => {
    pushHistory(draft);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        edit_config: {
          ...mergeEditConfig(prev.edit_config),
          ...patch,
        },
      };
    });
    setDirty(true);
  };

  const handleLocalTimeUpdate = () => {
    const v = videoRef.current;
    if (!v || !draft) return;
    const t = v.currentTime;
    setCurrentTime(t);
    if (t >= draft.end_sec) {
      v.currentTime = draft.start_sec;
      setCurrentTime(draft.start_sec);
    }
  };

  const togglePlay = () => {
    if (!draft) return;
    if (isYoutubeStream) {
      setPlaying((p) => !p);
      return;
    }
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      if (v.currentTime < draft.start_sec || v.currentTime >= draft.end_sec) {
        v.currentTime = draft.start_sec;
      }
      v.playbackRate = editCfg.speed || 1;
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const seekTo = (sec: number) => {
    if (!project) return;
    const clamped = Math.max(0, Math.min(project.duration_sec, sec));
    setCurrentTime(clamped);
    if (isYoutubeStream) {
      setYtSeek({ sec: clamped, nonce: Date.now() });
    } else if (videoRef.current) {
      videoRef.current.currentTime = clamped;
    }
  };

  const handleSave = async (opts?: { silent?: boolean }): Promise<Clip | null> => {
    if (!draft) return null;
    const silent = Boolean(opts?.silent);
    const versionAtStart = draftVersionRef.current;
    setSaving(true);
    if (!silent) setError('');
    try {
      const res = await api.patch<{ clip: Clip }>(`/api/clips/${draft.id}`, {
        title: draft.title,
        hook_text: draft.hook_text,
        category: draft.category,
        enable_zoom: draft.enable_zoom ? 1 : 0,
        edit_config: mergeEditConfig(draft.edit_config),
        social_caption: draft.social_caption || '',
        start_sec: draft.start_sec,
        end_sec: draft.end_sec,
        aspect_ratio: draft.aspect_ratio,
        crop_mode: draft.crop_mode,
        subtitle_style: draft.subtitle_style,
        subtitles: draft.subtitles,
      });
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      if (silent) {
        // Autosave: jangan ganti draft (pengguna mungkin sedang mengetik); tandai tersimpan hanya bila tidak ada edit baru
        if (draftVersionRef.current === versionAtStart) setDirty(false);
      } else {
        setDraft(res.clip);
        setDirty(false);
      }
      setLastSavedAt(Date.now());
      return res.clip;
    } catch (err: any) {
      if (!silent) setError(err.message || 'Gagal menyimpan klip.');
      else setAutosaveFailed(true);
      return null;
    } finally {
      setSaving(false);
    }
  };

  // Simpan otomatis 1,5 detik setelah perubahan terakhir
  useEffect(() => {
    if (!dirty || saving || !draft || rendering) return;
    const t = window.setTimeout(() => {
      handleSave({ silent: true }).then((c) => {
        if (c) setAutosaveFailed(false);
      });
    }, 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, dirty, saving, rendering]);

  // Peringatan sebelum menutup tab bila ada perubahan yang belum tersimpan
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty && !saving) handleSave();
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      // Urungkan / Ulangi (di dalam kolom teks, biarkan undo bawaan browser)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }
      if (!draft || !project || viewMode !== 'edit') return;

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === '[') {
        e.preventDefault();
        const nextStart = Math.min(currentTime, draft.end_sec - 1);
        updateClipStartSynced(nextStart);
      } else if (e.key === ']') {
        e.preventDefault();
        const nextEnd = Math.max(currentTime, draft.start_sec + 1);
        updateClipEndSynced(nextEnd);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        seekTo(currentTime - (e.shiftKey ? 5 : 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        seekTo(currentTime + (e.shiftKey ? 5 : 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleRender = async () => {
    if (!draft) return;
    setError('');
    setPlaying(false);
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    let activeClip = draft;
    if (dirty) {
      const saved = await handleSave();
      if (!saved) return;
      activeClip = saved;
    }

    setRendering(true);
    const id = activeClip.id;
    try {
      setClips((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'rendering', error_message: null } : c)));
      setRenderTicks((prev) => ({ ...prev, [id]: { label: 'Memulai', pct: null } }));
      const res = await renderAndWait(id, (label, pct) => setRenderTicks((prev) => ({ ...prev, [id]: { label, pct } })));
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft((prev) => (prev && prev.id === res.clip.id ? res.clip : prev));
      if (res.user) setUser(res.user);
      setViewMode('rendered');
      showToast(res.creditCostMinutes ? `MP4 selesai (${res.creditCostMinutes} menit kredit terpakai).` : 'MP4 selesai.');
    } catch (err: any) {
      setClips((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'failed', error_message: err.message } : c)));
      setError(err.message || 'Gagal merender klip.');
    } finally {
      setRendering(false);
      setRenderTicks((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    }
  };

  /** Render yang masih berjalan di server saat halaman dibuka ulang: lanjutkan memantau, jangan render ulang. */
  const resumeRender = async (clipId: string) => {
    if (resumedRendersRef.current.has(clipId)) return;
    resumedRendersRef.current.add(clipId);
    setRenderTicks((prev) => ({ ...prev, [clipId]: { label: 'Merender', pct: null } }));
    try {
      const res = await waitForRender(clipId, (label, pct) => setRenderTicks((prev) => ({ ...prev, [clipId]: { label, pct } })));
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft((prev) => (prev && prev.id === res.clip.id ? res.clip : prev));
      if (res.user) setUser(res.user);
      showToast('Render yang tadi berjalan sudah selesai.');
    } catch (err: any) {
      setClips((prev) => prev.map((c) => (c.id === clipId ? { ...c, status: 'failed', error_message: err.message } : c)));
    } finally {
      setRenderTicks((prev) => {
        const next = { ...prev };
        delete next[clipId];
        return next;
      });
    }
  };

  const handleAddManualClip = async (customStart?: number, customTitle?: string) => {
    if (!project) return;
    setError('');
    try {
      const start = Math.min(
        Math.max(0, customStart !== undefined ? customStart : currentTime),
        Math.max(0, project.duration_sec - 5)
      );
      const end = Math.min(project.duration_sec, start + 30);
      const res = await api.post<{ clip: Clip }>(`/api/projects/${project.id}/clips`, {
        title: customTitle || `Klip Manual #${clips.length + 1}`,
        start_sec: Math.round(start * 10) / 10,
        end_sec: Math.round(end * 10) / 10,
      });
      setClips((prev) => [...prev, res.clip]);
      selectClip(res.clip);
      showToast('Klip baru dibuat beserta subtitlenya.');
    } catch (err: any) {
      setError(err.message || 'Gagal menambah klip.');
    }
  };

  const handleDuplicateClip = async (clipId: string) => {
    setError('');
    try {
      const res = await api.post<{ clip: Clip }>(`/api/clips/${clipId}/duplicate`);
      setClips((prev) => [...prev, res.clip]);
      selectClip(res.clip);
      showToast('Klip diduplikasi.');
    } catch (err: any) {
      setError(err.message || 'Gagal menduplikasi klip.');
    }
  };

  const handleReanalyze = async () => {
    if (!project) return;
    setReanalyzing(true);
    setError('');
    try {
      const sMin = Number(reanalyzeStartMin);
      const eMin = Number(reanalyzeEndMin);
      const res = await api.post<{
        clips: Clip[];
        project?: Project;
        engine?: string;
        aiError?: string | null;
      }>(`/api/projects/${project.id}/reanalyze`, {
        clipFocus: reanalyzeFocus,
        clipLength: reanalyzeLength,
        customPrompt: reanalyzePrompt.trim(),
        scanStartSec: Number.isFinite(sMin) && sMin > 0 ? sMin * 60 : 0,
        scanEndSec: Number.isFinite(eMin) && eMin > 0 ? eMin * 60 : 0,
        replaceExisting: true,
      });
      if (res.project) {
        setProject(res.project);
      }
      const renderedOnes = clips.filter((c) => c.status === 'rendered');
      const merged = [...res.clips, ...renderedOnes];
      setClips(merged);
      if (res.clips.length > 0) selectClip(res.clips[0]);
      if (res.aiError) {
        setError(`AI Director gagal (${res.aiError}), sementara memakai ${res.engine || 'Mode Lokal'}.`);
      } else {
        showToast(`${res.clips.length} momen ditemukan oleh ${res.engine || 'AI Director'}.`);
      }
    } catch (err: any) {
      setError(err.message || 'Gagal menganalisis ulang.');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleWhisperTranscribe = async () => {
    if (!draft) return;
    setWhispering(true);
    setError('');
    try {
      if (dirty) await handleSave();
      const res = await api.post<{ clip: Clip; modelUsed?: string }>(`/api/clips/${draft.id}/whisper`, {
        language: 'auto',
      });
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft(res.clip);
      setDirty(false);
      showToast(`Transkrip selesai (${res.modelUsed || 'Audio AI'}).`);
    } catch (err: any) {
      setError(err.message || 'Gagal menjalankan transkrip Audio AI.');
    } finally {
      setWhispering(false);
    }
  };

  const handleTranslateSubtitles = async (targetLang: 'en' | 'id') => {
    if (!draft) return;
    setTranslating(true);
    setError('');
    try {
      const res = await api.post<{ clip: Clip }>(`/api/clips/${draft.id}/translate`, {
        targetLang,
        subtitles: draft.subtitles,
      });
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft(res.clip);
      setDirty(false);
      showToast(targetLang === 'en' ? 'Subtitle diterjemahkan ke Inggris.' : 'Subtitle diterjemahkan ke Indonesia.');
    } catch (err: any) {
      setError(err.message || 'Gagal menerjemahkan subtitle.');
    } finally {
      setTranslating(false);
    }
  };

  const handleApplyStyleToAll = async () => {
    if (!project || !draft) return;
    setApplyingAllStyle(true);
    setError('');
    try {
      if (dirty) {
        const saved = await handleSave();
        if (!saved) {
          setApplyingAllStyle(false);
          return;
        }
      }
      const res = await api.post<{ clips: Clip[] }>(`/api/projects/${project.id}/apply-style`, {
        aspect_ratio: draft.aspect_ratio,
        crop_mode: draft.crop_mode,
        subtitle_style: draft.subtitle_style,
        edit_config: styleOnly(editCfg),
      });
      setClips(res.clips);
      const updatedCurrent = res.clips.find((c) => c.id === draft.id);
      if (updatedCurrent) setDraft(updatedCurrent);
      setDirty(false);
      showToast(`Gaya & layout diterapkan ke semua ${res.clips.length} klip.`);
    } catch (err: any) {
      setError(err.message || 'Gagal menerapkan gaya ke semua klip.');
    } finally {
      setApplyingAllStyle(false);
    }
  };

  const handleSaveBrandKit = async () => {
    if (!draft || !brandKitName.trim()) return;
    setSavingBrandKit(true);
    setError('');
    try {
      const newKit: BrandKit = {
        id: `kit_${Date.now()}`,
        name: brandKitName.trim().slice(0, 32),
        aspect_ratio: draft.aspect_ratio,
        crop_mode: draft.crop_mode,
        subtitle_style: draft.subtitle_style,
        edit_config: styleOnly(editCfg),
      };
      const nextKits = [newKit, ...(user?.brand_kits || [])].slice(0, 10);
      const res = await api.put<{ user: User }>('/api/account/brand-kits', { brand_kits: nextKits });
      setUser(res.user);
      setBrandKitName('');
      showToast(`Brand Kit "${newKit.name}" tersimpan.`);
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan Brand Kit.');
    } finally {
      setSavingBrandKit(false);
    }
  };

  const handleApplyBrandKit = (kit: BrandKit) => {
    if (!draft) return;
    pushHistory(draft);
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            aspect_ratio: kit.aspect_ratio,
            crop_mode: kit.crop_mode,
            subtitle_style: kit.subtitle_style,
            edit_config: (() => {
              const base = mergeEditConfig(prev.edit_config);
              const kitCfg = styleOnly(kit.edit_config || {});
              return {
                ...base,
                ...kitCfg,
                // Detik cuplikan teaser tetap milik klip ini
                hookTeaser: kitCfg.hookTeaser ? { ...kitCfg.hookTeaser, startSec: base.hookTeaser?.startSec ?? DEFAULT_TEASER.startSec } : base.hookTeaser,
              };
            })(),
          }
        : prev
    );
    setDirty(true);
    showToast(`Brand Kit "${kit.name}" diterapkan.`);
  };

  const handleDeleteBrandKit = async (kitId: string) => {
    const nextKits = (user?.brand_kits || []).filter((k) => k.id !== kitId);
    try {
      const res = await api.put<{ user: User }>('/api/account/brand-kits', { brand_kits: nextKits });
      setUser(res.user);
    } catch {
      // ignore
    }
  };

  /**
   * Ekspor beberapa klip berurutan. Klip yang gagal DILEWATI (bukan menghentikan semuanya),
   * lalu di akhir ditampilkan ringkasan beserta tombol untuk mencoba lagi klip yang gagal.
   */
  const handleBatchRender = async (onlyIds?: string[]) => {
    if (dirty && draft) {
      await handleSave();
    }
    let targets: Clip[];
    if (onlyIds && onlyIds.length > 0) {
      targets = clips.filter((c) => onlyIds.includes(c.id));
    } else {
      const pending = clips.filter((c) => c.status !== 'rendered' && c.status !== 'rendering');
      targets = pending.length > 0 ? pending : clips.filter((c) => c.status !== 'rendering');
    }
    if (targets.length === 0) {
      showToast('Belum ada klip untuk dirender.');
      return;
    }
    setError('');
    setBatchFailed([]);
    const failed: { id: string; title: string; error: string }[] = [];
    let okCount = 0;
    for (let i = 0; i < targets.length; i++) {
      const c = targets[i];
      const prefix = `Klip ${i + 1}/${targets.length}`;
      setBatchRenderProgress(`${prefix}: memulai`);
      setClips((prev) => prev.map((x) => (x.id === c.id ? { ...x, status: 'rendering', error_message: null } : x)));
      try {
        const res = await renderAndWait(c.id, (label, pct) => {
          setBatchRenderProgress(`${prefix}: ${label}`);
          setRenderTicks((prev) => ({ ...prev, [c.id]: { label, pct } }));
        });
        okCount++;
        setClips((prev) => prev.map((x) => (x.id === res.clip.id ? res.clip : x)));
        setDraft((prev) => (prev && prev.id === res.clip.id ? res.clip : prev));
        if (res.user) setUser(res.user);
      } catch (err: any) {
        const msg = err.message || 'Render gagal.';
        failed.push({ id: c.id, title: c.title, error: msg });
        setClips((prev) => prev.map((x) => (x.id === c.id ? { ...x, status: 'failed', error_message: msg } : x)));
        // Kredit habis: klip berikutnya pasti gagal juga, berhenti di sini
        if (/tidak mencukupi/i.test(msg)) {
          for (const rest of targets.slice(i + 1)) failed.push({ id: rest.id, title: rest.title, error: 'Belum dirender karena kredit habis.' });
          break;
        }
      } finally {
        setRenderTicks((prev) => {
          const next = { ...prev };
          delete next[c.id];
          return next;
        });
      }
    }
    setBatchRenderProgress(null);
    setBatchFailed(failed);
    if (failed.length === 0) showToast(`${okCount} klip selesai dirender.`);
    else showToast(`${okCount} berhasil, ${failed.length} gagal.`);
  };

  const handleDownloadZip = async () => {
    if (!project) return;
    setZipping(true);
    setError('');
    try {
      const res = await api.post<{ url: string; count: number }>(`/api/projects/${project.id}/zip`);
      window.location.href = res.url;
      showToast(`ZIP berisi ${res.count} klip sedang diunduh.`);
    } catch (err: any) {
      setError(err.message || 'Gagal membuat ZIP.');
    } finally {
      setZipping(false);
    }
  };

  const handleMakeCover = async () => {
    if (!draft) return;
    setMakingCover(true);
    setError('');
    try {
      const res = await api.get<{ url: string; previewUrl: string }>(`/api/clips/${draft.id}/cover`);
      setCoverUrl({ clipId: draft.id, preview: `${res.previewUrl}?v=${Date.now()}`, download: res.url });
    } catch (err: any) {
      setError(err.message || 'Gagal membuat cover.');
    } finally {
      setMakingCover(false);
    }
  };

  /** Render 5 detik resolusi rendah (gratis) dari posisi pemutar sekarang, untuk mengecek hasil sebelum ekspor penuh. */
  const handleQuickPreview = async () => {
    if (!draft) return;
    setError('');
    let activeClip = draft;
    if (dirty) {
      const saved = await handleSave();
      if (!saved) return;
      activeClip = saved;
    }
    setMakingPreview(true);
    setPlaying(false);
    if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
    try {
      const rel = Math.max(0, currentTime - activeClip.start_sec);
      const offsetSec = rel > activeClip.end_sec - activeClip.start_sec - 2 ? 0 : rel;
      const res = await api.post<{ url: string; offsetSec: number }>(`/api/clips/${activeClip.id}/preview`, { offsetSec });
      setQuickPreview({ clipId: activeClip.id, url: res.url, offsetSec: res.offsetSec });
    } catch (err: any) {
      setError(err.message || 'Gagal membuat pratinjau.');
    } finally {
      setMakingPreview(false);
    }
  };

  /** Caption siap tempel per platform, disusun dari caption klip (atau judulnya) tanpa perlu AI. */
  const buildPlatformCaption = (platform: 'tiktok' | 'reels' | 'shorts') => {
    if (!draft) return '';
    const raw = String(draft.social_caption || '').trim();
    const existingTags = Array.from(new Set((raw.match(/#[\p{L}\p{N}_]+/gu) || []).map((t) => t.toLowerCase())));
    const body = raw.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/[ \t]+\n/g, '\n').trim() || String(draft.hook_text || draft.title || '').trim();
    const stop = new Set(['yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'aja', 'saja', 'ada', 'untuk', 'dengan', 'the', 'and', 'for', 'kok', 'jadi', 'buat', 'bisa', 'gak', 'nggak', 'tidak']);
    const derived = String(`${draft.title} ${draft.category || ''}`)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !stop.has(w))
      .slice(0, 4)
      .map((w) => `#${w}`);
    const tags = existingTags.length > 0 ? existingTags : derived;
    if (platform === 'shorts') {
      const title = (draft.title || body).slice(0, 90);
      return `${title} #Shorts\n\n${body}\n\n${tags.slice(0, 3).join(' ')}`.trim();
    }
    if (platform === 'reels') {
      return `${body}\n\n${tags.slice(0, 5).join(' ')}`.trim().slice(0, 2200);
    }
    const tt = Array.from(new Set([...tags.slice(0, 4), '#fyp']));
    return `${body} ${tt.join(' ')}`.trim().slice(0, 2200);
  };

  const handleCopyPlatformCaption = async () => {
    const text = buildPlatformCaption(captionPlatform);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPlatform(true);
      setTimeout(() => setCopiedPlatform(false), 1800);
    } catch {
      setError('Browser menolak akses clipboard. Salin manual dari kotak teks.');
    }
  };

  const handleCompileRendered = async () => {
    if (!project) return;
    const renderedIds = sortedClips.filter((c) => c.status === 'rendered' && c.output_url).map((c) => c.id);
    if (renderedIds.length < 2) {
      setError('Render minimal 2 klip menjadi MP4 terlebih dahulu untuk membuat video kompilasi.');
      return;
    }
    setCompiling(true);
    setError('');
    try {
      const res = await api.post<{ url: string; clipCount: number }>(`/api/projects/${project.id}/compile`, {
        clipIds: renderedIds,
        metaAuthor: editCfg.metaAuthor || editCfg.creatorHandle || user?.name || '',
        metaCopyright: editCfg.metaCopyright || '',
      });
      setCompiledUrl(res.url);
      setInspectorTab('publish');
      showToast(`Kompilasi ${res.clipCount} klip selesai dibuat!`);
    } catch (err: any) {
      setError(err.message || 'Gagal menggabungkan kompilasi.');
    } finally {
      setCompiling(false);
    }
  };

  const handleAutoTrackFaces = async () => {
    if (!draft) return;
    setError('');
    let activeClip = draft;
    if (dirty) {
      const saved = await handleSave();
      if (!saved) return;
      activeClip = saved;
    }
    setTrackingFace(true);
    try {
      const res = await api.post<{ clip: Clip; shotCount: number; modelUsed?: string }>(
        `/api/clips/${activeClip.id}/auto-track`
      );
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft(res.clip);
      setDirty(false);
      showToast(`Auto-Track AI selesai: ${res.shotCount} shot wajah pembicara dilacak.`);
    } catch (err: any) {
      setError(err.message || 'Gagal melacak wajah pembicara AI.');
    } finally {
      setTrackingFace(false);
    }
  };

  const handlePolishSubtitles = async () => {
    if (!draft) return;
    setPolishingSubs(true);
    setError('');
    try {
      const res = await api.post<{ clip: Clip }>(`/api/clips/${draft.id}/polish-subtitles`, {
        subtitles: draft.subtitles,
      });
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft(res.clip);
      setDirty(false);
      showToast('Subtitle dirapikan oleh AI.');
    } catch (err: any) {
      setError(err.message || 'Gagal merapikan subtitle.');
    } finally {
      setPolishingSubs(false);
    }
  };

  const handleGenerateCaption = async () => {
    if (!draft) return;
    setGeneratingCaption(true);
    setError('');
    try {
      const res = await api.post<{ clip: Clip }>(`/api/clips/${draft.id}/generate-caption`);
      setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
      setDraft(res.clip);
      showToast('Caption & hashtag siap posting dibuat.');
    } catch (err: any) {
      setError(err.message || 'Gagal membuat caption.');
    } finally {
      setGeneratingCaption(false);
    }
  };

  const handleCopyCaption = async () => {
    if (!draft?.social_caption) return;
    try {
      await navigator.clipboard.writeText(draft.social_caption);
      setCopiedCaption(true);
      setTimeout(() => setCopiedCaption(false), 2000);
    } catch {
      showToast('Salin manual dari kotak caption.');
    }
  };

  const handleFetchTranscript = async () => {
    if (!project) return;
    setFetchingTranscript(true);
    setError('');
    try {
      const res = await api.post<{ transcript: TranscriptCue[] }>(`/api/projects/${project.id}/fetch-transcript`);
      setProject((prev) => (prev ? { ...prev, transcript: res.transcript } : prev));
      showToast(`${res.transcript.length} baris transkrip dimuat.`);
    } catch (err: any) {
      setError(err.message || 'Gagal memuat transkrip YouTube.');
    } finally {
      setFetchingTranscript(false);
    }
  };

  const handleDeleteClip = async (clipId: string) => {
    if (!window.confirm('Hapus klip ini?')) return;
    try {
      await api.delete(`/api/clips/${clipId}`);
      const next = clips.filter((c) => c.id !== clipId);
      setClips(next);
      if (selectedClipId === clipId) {
        if (next.length > 0) selectClip(next[0]);
        else {
          setSelectedClipId(null);
          setDraft(null);
        }
      }
    } catch (err: any) {
      setError(err.message || 'Gagal menghapus klip.');
    }
  };

  const karaokeCue = useMemo(() => {
    if (!draft || draft.subtitle_style === 'none') return null;
    const subOffset = Number(editCfg.subOffsetSec) || 0;
    const relTime = currentTime - draft.start_sec - subOffset;

    let hit = draft.subtitles.find((s) => relTime >= s.start && relTime <= s.end);
    let isSamplePreview = false;

    // Saat jeda (tidak sedang diputar), selalu tampilkan baris terdekat atau contoh subtitle
    // agar perubahan gaya, ukuran, posisi, warna, dan karaoke langsung terlihat nyata di preview!
    if (!hit && !playing) {
      if (draft.subtitles.length > 0) {
        hit = draft.subtitles.find((s) => s.start >= relTime) || draft.subtitles[0];
      } else {
        hit = {
          id: '__preview__',
          start: 0,
          end: 3,
          text: 'Contoh tampilan subtitle kamu',
        };
        isSamplePreview = true;
      }
    }
    if (!hit) return null;
    const hitText = stripEmphasisMarks(hit.text);
    const inHitNow = relTime >= hit.start && relTime <= hit.end;

    // Gaya baru: Kata Kunci / Pop 1 Kata / Sinematik
    if (draft.subtitle_style === 'keyword' || draft.subtitle_style === 'bounce' || draft.subtitle_style === 'cinematic') {
      const tw = timedWordsOf(hit);
      if (tw.length === 0) return null;
      const kIdx = keywordIndexOfLine(hit);
      if (draft.subtitle_style === 'bounce') {
        let idx = tw.findIndex((w, i) => relTime >= w.start && relTime < (tw[i + 1]?.start ?? hit.end));
        if (idx < 0) idx = kIdx >= 0 ? kIdx : 0;
        return { mode: 'bounce' as const, lines: [tw[idx].word], activeIndex: idx === kIdx ? 0 : -1, isSamplePreview };
      }
      if (draft.subtitle_style === 'cinematic') {
        return { mode: 'cinematic' as const, lines: tw.map((w) => w.word.toLowerCase()), activeIndex: kIdx, isSamplePreview };
      }
      const shown = tw
        .filter((w, i) => i !== kIdx && (!inHitNow || w.start <= relTime + 0.01))
        .map((w) => w.word.toLowerCase());
      const big = kIdx >= 0 && (!inHitNow || relTime >= tw[kIdx].start) ? tw[kIdx].word.toLowerCase() : '';
      return { mode: 'keyword' as const, lines: [shown.join(' '), big], activeIndex: 0, isSamplePreview };
    }

    const useKaraoke = Boolean(editCfg.karaokeMode) || draft.subtitle_style === 'hormozi' || draft.subtitle_style === 'neon';

    if (!useKaraoke && (draft.subtitle_style === 'minimal' || draft.subtitle_style === 'pov')) {
      return { mode: 'line' as const, lines: [hitText], activeIndex: 0, isSamplePreview };
    }
    if (!useKaraoke && draft.subtitle_style === 'podcast_clean') {
      return { mode: 'podcast_clean' as const, lines: [hitText.toUpperCase()], activeIndex: 0, isSamplePreview };
    }

    const allWords = hitText.trim().split(/\s+/).filter(Boolean);
    if (allWords.length === 0) return null;
    const dur = Math.max(0.2, hit.end - hit.start);
    const inHit = relTime >= hit.start && relTime <= hit.end;
    const progress = inHit ? Math.max(0, Math.min(0.999, (relTime - hit.start) / dur)) : 0.35;

    if (draft.subtitle_style === 'podcast') {
      const lines: string[] = [];
      for (let i = 0; i < allWords.length; i += 2) {
        lines.push(allWords.slice(i, i + 2).join(' ').toUpperCase());
      }
      const activeIdx = Math.floor(progress * lines.length);
      return { mode: 'stack' as const, lines, activeIndex: activeIdx, isSamplePreview };
    }

    if (Array.isArray(hit.words) && hit.words.length > 0 && inHit) {
      const wIdxFound = hit.words.findIndex((w, i) => {
        const nextSt = hit.words?.[i + 1]?.start ?? hit.end;
        return relTime >= w.start && relTime < nextSt;
      });
      const activeGlobal = wIdxFound >= 0 ? wIdxFound : hit.words.length - 1;
      const groupSize = hit.words.length <= 4 ? hit.words.length : 3;
      const gStart = Math.floor(activeGlobal / groupSize) * groupSize;
      const slice = hit.words.slice(gStart, gStart + groupSize).map((w) => stripEmphasisMarks(w.word));
      return { mode: 'karaoke' as const, lines: slice, activeIndex: activeGlobal - gStart, isSamplePreview };
    }

    const groupSize = allWords.length <= 4 ? allWords.length : 3;
    const globalWordIdx = Math.floor(progress * allWords.length);
    const groupStart = Math.floor(globalWordIdx / groupSize) * groupSize;
    const words = allWords.slice(groupStart, groupStart + groupSize);
    return { mode: 'karaoke' as const, lines: words, activeIndex: globalWordIdx - groupStart, isSamplePreview };
  }, [draft, currentTime, playing, editCfg.subOffsetSec, editCfg.karaokeMode]);

  const relClipTime = draft ? Math.max(0, currentTime - draft.start_sec) : 0;
  const clipDuration = draft ? Math.max(0.5, draft.end_sec - draft.start_sec) : 0;
  const clipProgressPct = Math.max(0, Math.min(100, (relClipTime / Math.max(0.5, clipDuration)) * 100));

  // Momen Sorotan (sama dengan logika render di server)
  const emphasisPreview = useMemo(() => {
    const empty = { moments: [] as ReturnType<typeof pickEmphasisMoments>, windows: emphasisWindows([]), cardsAllowed: false };
    if (!draft) return empty;
    const cardsAllowed =
      !['split', 'gaming_split'].includes(draft.crop_mode) &&
      editCfg.cameraStyle !== 'auto_podcast' &&
      ['9:16', '4:5', '1:1'].includes(draft.aspect_ratio);
    const on = editCfg.emphasisZoom || editCfg.keywordCards || editCfg.bwMoments;
    if (!on || draft.subtitles.length === 0 || draft.subtitle_style === 'none') return { ...empty, cardsAllowed };
    const moments = pickEmphasisMoments(draft.subtitles, {
      duration: clipDuration,
      level: editCfg.emphasisLevel || 'medium',
      zoom: Boolean(editCfg.emphasisZoom),
      cards: Boolean(editCfg.keywordCards) && cardsAllowed,
      bw: Boolean(editCfg.bwMoments),
      skipBefore: 0.5,
    });
    return { moments, windows: emphasisWindows(moments), cardsAllowed };
  }, [
    draft?.subtitles,
    draft?.crop_mode,
    draft?.aspect_ratio,
    draft?.subtitle_style,
    clipDuration,
    editCfg.emphasisZoom,
    editCfg.keywordCards,
    editCfg.bwMoments,
    editCfg.emphasisLevel,
    editCfg.cameraStyle,
  ]);
  const relSubTime = relClipTime - (Number(editCfg.subOffsetSec) || 0);
  const activeCard = emphasisPreview.windows.cards.find((c) => relSubTime >= c.start && relSubTime <= c.end) || null;
  const emphasisZoomNow = zoomAt(
    relSubTime,
    emphasisPreview.windows.zoom,
    editCfg.emphasisLevel === 'high' ? 0.16 : editCfg.emphasisLevel === 'low' ? 0.09 : 0.12
  );
  const bwNow = emphasisPreview.windows.bw.some((b) => relSubTime >= b.start && relSubTime <= b.end);

  const effectiveTitleTiming =
    editCfg.titleTiming || (editCfg.titlePosition === 'hidden' ? 'hidden' : 'full');

  const showPovText = useMemo(() => {
    if (!draft || !draft.hook_text?.trim() || draft.subtitle_style === 'none') return false;
    if (editCfg.titlePosition === 'hidden' || effectiveTitleTiming === 'hidden') return false;
    if (effectiveTitleTiming === 'hook3s' && relClipTime > 3.6) return false;
    return true;
  }, [draft, editCfg.titlePosition, effectiveTitleTiming, relClipTime]);

  const autoTrackLive = useMemo(() => {
    const style = editCfg.cameraStyle || (draft?.enable_zoom ? 'punch_zoom' : 'static');
    const isSingleCrop = draft?.crop_mode === 'center' || draft?.crop_mode === 'left' || draft?.crop_mode === 'right';
    const kfs = Array.isArray(editCfg.cameraKeyframes) ? editCfg.cameraKeyframes : [];
    if (style !== 'auto_track' || !isSingleCrop || !draft || draft.aspect_ratio === '16:9' || kfs.length === 0) {
      return null;
    }
    let idx = kfs.findIndex((k) => relClipTime >= k.start && relClipTime < k.end);
    if (idx < 0) idx = relClipTime < kfs[0].start ? 0 : kfs.length - 1;
    const cur = kfs[idx];
    const prev = idx > 0 ? kfs[idx - 1] : null;
    let faceX = cur.faceX;
    let smoothPan = false;
    if (prev && cur.isCut === false && Math.abs(cur.faceX - prev.faceX) >= 2.5) {
      smoothPan = true;
      const alpha = Math.max(0, Math.min(1, (relClipTime - cur.start) / 0.45));
      faceX = prev.faceX + (cur.faceX - prev.faceX) * alpha;
    }
    const panPct = faceXToPanPct(faceX, draft.aspect_ratio);
    return {
      faceX,
      panPct,
      smoothPan,
      speaker: cur.speaker || '',
      shotIdx: idx + 1,
      totalShots: kfs.length,
    };
  }, [editCfg.cameraStyle, editCfg.cameraKeyframes, draft?.enable_zoom, draft?.crop_mode, draft?.aspect_ratio, relClipTime]);

  // Live Multi-Cam & Motion preview calculation (sinkron 1-to-1 dengan FFmpeg!)
  const liveCameraMode = useMemo(() => {
    const style = editCfg.cameraStyle || (draft?.enable_zoom ? 'punch_zoom' : 'static');
    if (style === 'auto_track') {
      const lbl = autoTrackLive
        ? `Ikuti wajah ${Math.round(autoTrackLive.faceX)}%${autoTrackLive.speaker ? `, ${autoTrackLive.speaker}` : ''}`
        : 'AUTO-TRACK SIAP';
      return { crop: draft?.crop_mode || 'center', zoom: 1, label: lbl };
    }
    if (style === 'auto_podcast' && draft?.aspect_ratio === '9:16') {
      const cycle = relClipTime % 13.5;
      if (cycle < 4.5) return { crop: 'split' as const, zoom: 1, label: 'CAM: SPLIT' };
      if (cycle < 9.0) return { crop: 'left' as const, zoom: 1.03, label: 'CAM: KIRI' };
      return { crop: 'right' as const, zoom: 1.03, label: 'CAM: KANAN' };
    }
    if (style === 'punch_zoom') {
      const zoomed = relClipTime % 8 >= 4;
      return { crop: draft?.crop_mode || 'fit', zoom: zoomed ? 1.06 : 1, label: zoomed ? 'ZOOM 1.06x' : '' };
    }
    if (style === 'ken_burns') {
      const z = 1 + 0.07 * Math.min(1, relClipTime / Math.max(1, clipDuration));
      return { crop: draft?.crop_mode || 'fit', zoom: z, label: `ZOOM ${z.toFixed(2)}x` };
    }
    return { crop: draft?.crop_mode || 'fit', zoom: 1, label: '' };
  }, [editCfg.cameraStyle, draft?.enable_zoom, draft?.aspect_ratio, draft?.crop_mode, relClipTime, clipDuration, autoTrackLive]);

  const applySmartPreset = (preset: (typeof SMART_PRESETS)[number]) => {
    pushHistory(draft);
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...preset.patch,
        edit_config: {
          ...mergeEditConfig(prev.edit_config),
          ...PRESET_EFFECT_RESET,
          ...preset.edit,
        },
      };
    });
    setDirty(true);
    showToast(`Preset "${preset.label}" diterapkan.`);
  };

  const filteredTranscript = useMemo(() => {
    const list = project?.transcript || [];
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((cue) => cue.text.toLowerCase().includes(q));
  }, [project?.transcript, transcriptQuery]);

  /**
   * Saat teks baris diubah, susun ulang waktu per kata supaya karaoke tetap mengikuti teks baru:
   * jumlah kata sama -> pakai waktu lama; berbeda -> sebar di rentang baris sesuai panjang kata.
   */
  const retimeWords = (line: SubtitleLine, text: string): SubtitleLine['words'] => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return undefined;
    if (Array.isArray(line.words) && line.words.length === words.length) {
      return line.words.map((w, i) => ({ ...w, word: words[i] }));
    }
    if (!Array.isArray(line.words) || line.words.length === 0) return undefined;
    const span = Math.max(0.2, line.end - line.start);
    const total = words.reduce((a, w) => a + Math.max(2, w.length), 0);
    let acc = line.start;
    return words.map((w) => {
      const d = (span * Math.max(2, w.length)) / total;
      const item = { word: w, start: Math.round(acc * 100) / 100, end: Math.round((acc + d) * 100) / 100 };
      acc += d;
      return item;
    });
  };

  const updateSubtitleLine = (idx: number, patch: Partial<SubtitleLine>) => {
    if (!draft) return;
    delete absSubCacheRef.current[draft.id];
    updateDraft({
      subtitles: draft.subtitles.map((line, i) => {
        if (i !== idx) return line;
        const next = { ...line, ...patch };
        if (typeof patch.text === 'string' && patch.text !== line.text) next.words = retimeWords(line, patch.text);
        return next;
      }),
      edit_config: { ...mergeEditConfig(draft.edit_config), subsEdited: true },
    });
  };

  const addSubtitleLine = () => {
    if (!draft) return;
    delete absSubCacheRef.current[draft.id];
    const clipDur = Math.max(2, draft.end_sec - draft.start_sec);
    const lastEnd = draft.subtitles.length > 0 ? draft.subtitles[draft.subtitles.length - 1].end : 0;
    const nextStart = Math.min(clipDur - 0.5, Math.round(lastEnd * 10) / 10);
    const nextEnd = Math.min(clipDur, Math.round((nextStart + 3) * 10) / 10);
    updateDraft({
      subtitles: [
        ...draft.subtitles,
        {
          id: `sub_${Date.now()}`,
          start: Math.max(0, nextStart),
          end: Math.max(nextStart + 0.5, nextEnd),
          text: 'Teks subtitle baru...',
        },
      ],
      edit_config: { ...mergeEditConfig(draft.edit_config), subsEdited: true },
    });
  };

  const cutRanges = editCfg.cutRanges || [];
  const isLineCut = (line: SubtitleLine) =>
    cutRanges.some((r) => line.start >= r.start - 0.05 && line.end <= r.end + 0.05);

  /** Buang / kembalikan bagian klip yang diucapkan pada baris subtitle ini (dipotong saat render). */
  const toggleCutForLine = (line: SubtitleLine) => {
    if (!draft) return;
    const exists = isLineCut(line);
    let next: { start: number; end: number }[];
    if (exists) {
      next = cutRanges.filter((r) => !(line.start >= r.start - 0.05 && line.end <= r.end + 0.05));
    } else {
      next = [...cutRanges, { start: Math.max(0, line.start), end: line.end }]
        .sort((a, b) => a.start - b.start)
        .reduce<{ start: number; end: number }[]>((acc, r) => {
          const last = acc[acc.length - 1];
          if (last && r.start <= last.end + 0.05) last.end = Math.max(last.end, r.end);
          else acc.push({ ...r });
          return acc;
        }, []);
    }
    const remaining = clipDuration - next.reduce((a, r) => a + (r.end - r.start), 0);
    if (remaining < 2) {
      showToast('Sisakan minimal 2 detik video.');
      return;
    }
    updateEditConfig({ cutRanges: next });
  };

  const cutTotalSec = cutRanges.reduce((a, r) => a + Math.max(0, r.end - r.start), 0);

  // Saat diputar, lompati bagian yang dibuang supaya pratinjau sama dengan hasil render
  useEffect(() => {
    if (!playing || !draft || cutRanges.length === 0 || viewMode !== 'edit') return;
    const rel = currentTime - draft.start_sec;
    const hit = cutRanges.find((r) => rel >= r.start && rel < r.end - 0.05);
    if (hit) seekTo(draft.start_sec + hit.end + 0.02);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentTime, playing]);

  /** Baris subtitle yang sedang tampil di pratinjau (untuk klik-langsung-edit). */
  const activeSubIndex = useMemo(() => {
    if (!draft || draft.subtitles.length === 0) return -1;
    const rel = currentTime - draft.start_sec - (Number(editCfg.subOffsetSec) || 0);
    const i = draft.subtitles.findIndex((sl) => rel >= sl.start && rel <= sl.end);
    if (i >= 0) return i;
    if (!playing) {
      const j = draft.subtitles.findIndex((sl) => sl.start >= rel);
      return j >= 0 ? j : 0;
    }
    return -1;
  }, [draft, currentTime, playing, editCfg.subOffsetSec]);

  const subLineRefs = useRef<Record<number, HTMLTextAreaElement | null>>({});
  const [focusSubIdx, setFocusSubIdx] = useState<number | null>(null);
  const editSubtitleFromPreview = () => {
    if (activeSubIndex < 0) return;
    setPlaying(false);
    if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
    setInspectorTab('subtitles');
    setFocusSubIdx(activeSubIndex);
  };
  useEffect(() => {
    if (focusSubIdx === null || inspectorTab !== 'subtitles') return;
    const t = window.setTimeout(() => {
      const el = subLineRefs.current[focusSubIdx];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
        el.select();
      }
      setFocusSubIdx(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusSubIdx, inspectorTab]);

  const removeSubtitleLine = (idx: number) => {
    if (!draft) return;
    delete absSubCacheRef.current[draft.id];
    updateDraft({
      subtitles: draft.subtitles.filter((_, i) => i !== idx),
      edit_config: { ...mergeEditConfig(draft.edit_config), subsEdited: true },
    });
  };

  const aspectClass = useMemo(() => {
    switch (draft?.aspect_ratio) {
      case '1:1':
        return 'aspect-square max-w-[360px]';
      case '4:5':
        return 'aspect-[4/5] max-w-[330px]';
      case '4:3':
        return 'aspect-[4/3] max-w-[460px]';
      case '16:9':
        return 'aspect-video max-w-[560px]';
      case '9:16':
      default:
        return 'aspect-[9/16] max-w-[275px]';
    }
  }, [draft?.aspect_ratio]);

  const videoObjectClass = useMemo(() => {
    if (draft?.crop_mode === 'fit') return 'object-contain';
    if (draft?.crop_mode === 'left') return 'object-cover object-left';
    if (draft?.crop_mode === 'right') return 'object-cover object-right';
    return 'object-cover object-center';
  }, [draft?.crop_mode]);

  const effectiveFocalX = useMemo(() => {
    if (autoTrackLive) {
      return autoTrackLive.panPct;
    }
    if (typeof editCfg.focalX === 'number' && Number.isFinite(editCfg.focalX)) {
      return Math.max(0, Math.min(100, editCfg.focalX));
    }
    if (draft?.crop_mode === 'left') return 0;
    if (draft?.crop_mode === 'right') return 100;
    return 50;
  }, [autoTrackLive, editCfg.focalX, draft?.crop_mode]);

  const hasCoarseSubtitles = useMemo(() => {
    if (!draft || draft.subtitles.length === 0) return false;
    return draft.subtitles.every((s) => String(s.id || '').startsWith('gem_sub_'));
  }, [draft?.subtitles]);

  // AUTO-SINKRON OTOMATIS: Jika klip yang dibuka masih memakai subtitle kasar (gem_sub_*) atau kosong,
  // otomatis jalankan penyelarasan audio AI di latar belakang tanpa perlu user menggeser slider manual!
  useEffect(() => {
    if (!draft || !project || !(user?.has_ai_key || user?.has_groq_key) || whispering || dirty) return;
    if (draft.subtitle_style === 'none') return;
    // Dengan Groq (transkrip per kata), subtitle dari caption YouTube diganti hasil dengar audio asli
    // supaya teks sama persis dengan ucapan dan waktunya pas. Subtitle yang sudah diedit tidak disentuh.
    const fromAudio = draft.subtitles.length > 0 && draft.subtitles.every((sl) => String(sl.id || '').startsWith('wh_'));
    const needsAccurate = Boolean(user?.has_groq_key) && !fromAudio && !mergeEditConfig(draft.edit_config).subsEdited;
    const needsAutoSync =
      hasCoarseSubtitles || (draft.subtitles.length === 0 && project.source_type === 'youtube') || needsAccurate;
    if (!needsAutoSync) return;
    if (autoSyncedIdsRef.current.has(draft.id)) return;
    autoSyncedIdsRef.current.add(draft.id);

    const targetId = draft.id;
    setWhispering(true);
    api
      .post<{ clip: Clip; modelUsed?: string }>(`/api/clips/${targetId}/whisper`, { language: 'auto' })
      .then((res) => {
        setClips((prev) => prev.map((c) => (c.id === res.clip.id ? res.clip : c)));
        setDraft((prev) => (prev && prev.id === res.clip.id ? res.clip : prev));
        showToast(`Subtitle diselaraskan otomatis (${res.modelUsed || 'Audio AI'}).`);
      })
      .catch(() => {
        // Biarkan diam jika gagal agar tidak mengganggu preview
      })
      .finally(() => setWhispering(false));
  }, [draft?.id, hasCoarseSubtitles, draft?.subtitles.length, draft?.subtitle_style, user?.has_ai_key, user?.has_groq_key]);

  const handleYoutubeDurationDetected = (realDur: number) => {
    if (!project || !Number.isFinite(realDur) || realDur <= 10) return;
    if (Math.abs(realDur - project.duration_sec) < 5) return;
    setProject((prev) => (prev ? { ...prev, duration_sec: realDur } : prev));
    api.patch(`/api/projects/${project.id}`, { duration_sec: realDur }).catch(() => {});
  };

  const facecamBox = editCfg.facecamBox || DEFAULT_FACECAM;
  const hookTeaser = editCfg.hookTeaser || DEFAULT_TEASER;
  const camRatioPct = Math.round(Math.max(0.28, Math.min(0.48, Number(facecamBox.camRatio) || 0.38)) * 100);

  // Koordinat Y 1-to-1 sinkron dengan FFmpeg .ASS (selalu memakai center-anchor translateY(-50%) tanpa double-translate!)
  const subtitleTopPct = useMemo(() => {
    const isVert = draft?.aspect_ratio === '9:16' || draft?.aspect_ratio === '4:5';
    if (editCfg.subPosition === 'top') {
      return isVert ? (draft?.crop_mode === 'gaming_split' ? camRatioPct + 8 : draft?.crop_mode === 'fit' ? 39 : 26) : 20;
    }
    if (editCfg.subPosition === 'middle') {
      return isVert ? (draft?.crop_mode === 'gaming_split' ? 62 : draft?.crop_mode === 'split' ? 51 : 57) : 50;
    }
    if (!isVert) return 85;
    if (draft?.crop_mode === 'gaming_split') return 78;
    return draft?.crop_mode === 'fit' ? 76 : 74;
  }, [editCfg.subPosition, draft?.aspect_ratio, draft?.crop_mode, camRatioPct]);

  const titleTopPct = useMemo(() => {
    const isVert = draft?.aspect_ratio === '9:16' || draft?.aspect_ratio === '4:5';
    if (!isVert) return 13;
    if (draft?.crop_mode === 'gaming_split') return 9;
    if (editCfg.titlePosition === 'near') return 27;
    return draft?.crop_mode === 'fit' ? 19 : 13.5;
  }, [editCfg.titlePosition, draft?.crop_mode, draft?.aspect_ratio]);

  const activeHighlightColor = useMemo(() => {
    if (editCfg.highlightColor && HIGHLIGHT_HEX[editCfg.highlightColor]) {
      return HIGHLIGHT_HEX[editCfg.highlightColor];
    }
    return draft?.subtitle_style === 'neon' ? '#8CF73E' : '#FFE600';
  }, [editCfg.highlightColor, draft?.subtitle_style]);

  const previewFilterCss = COLOR_FILTERS[editCfg.colorPreset] || 'none';
  const baseFilterOrUndef = previewFilterCss !== 'none' ? previewFilterCss : undefined;
  const livePreviewFilter = bwNow ? `${baseFilterOrUndef ? `${baseFilterOrUndef} ` : ''}grayscale(1) contrast(1.08)` : baseFilterOrUndef;
  const previewZoom = liveCameraMode.zoom * emphasisZoomNow;
  const zoomTransition = emphasisPreview.windows.zoom.length > 0 ? '90ms' : undefined;
  const subFontFamily =
    editCfg.subFont && editCfg.subFont !== 'auto' && !['keyword', 'bounce', 'cinematic'].includes(draft?.subtitle_style || '')
      ? FONT_OPTIONS.find((f) => f.id === editCfg.subFont)?.family
      : undefined;

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#14161C]">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#14161C] p-6 text-center text-zinc-100">
        <p className="text-sm text-rose-400">{error || 'Proyek tidak ditemukan.'}</p>
        <Link to="/dashboard" className="mt-4 rounded-lg border border-zinc-800 px-4 py-2 text-xs">
          Kembali ke Dashboard
        </Link>
      </div>
    );
  }

  const effectiveDuration = clipDuration / (editCfg.speed || 1);
  const breakdown = draft?.score_breakdown || {
    hook: draft?.viral_score || 85,
    retention: Math.max(70, (draft?.viral_score || 85) - 2),
    shareability: Math.max(70, (draft?.viral_score || 85) - 1),
  };

  return (
    <div className="studio-dark flex min-h-screen flex-col bg-[#14161C] pb-20 text-zinc-100 lg:pb-0">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800/80 bg-[#121419]/95 px-4 py-2.5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/dashboard"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-white"
            title="Kembali ke Dashboard"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="hidden text-[11.5px] font-semibold text-zinc-500 md:inline">
                cobaklip
              </span>
              <span className="hidden text-zinc-700 md:inline">/</span>
              <h1 className="truncate text-sm font-medium text-white">{project.title}</h1>
              <span className="hidden rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 font-mono text-[11.5px] text-zinc-500 sm:inline">
                {formatDurationShort(project.duration_sec)}
              </span>
            </div>
            <div className="flex items-center gap-3 text-[12px] text-zinc-500">
              {project.channel_name && <span className="truncate">{project.channel_name}</span>}
              <span className="shrink-0 text-zinc-400">Sisa {user?.credits_remaining.toFixed(1)} menit render</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {draft && (
            <>
              <button
                type="button"
                onClick={() => handleDuplicateClip(draft.id)}
                title="Duplikat klip ini"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
              >
                <Copy className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Duplikat</span>
              </button>

              <a
                href={`/api/clips/${draft.id}/srt`}
                title="Unduh file subtitle .SRT"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-white"
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">.SRT</span>
              </a>

              <div className="inline-flex overflow-hidden rounded-lg border border-zinc-800">
                <button
                  type="button"
                  onClick={undo}
                  disabled={!canUndo}
                  title="Urungkan (Ctrl+Z)"
                  aria-label="Urungkan"
                  className="inline-flex h-8 w-8 items-center justify-center bg-zinc-950 text-zinc-300 transition hover:bg-zinc-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={redo}
                  disabled={!canRedo}
                  title="Ulangi (Ctrl+Shift+Z)"
                  aria-label="Ulangi"
                  className="inline-flex h-8 w-8 items-center justify-center border-l border-zinc-800 bg-zinc-950 text-zinc-300 transition hover:bg-zinc-900 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => handleSave()}
                disabled={saving || !dirty}
                title={dirty ? 'Simpan sekarang (Ctrl+S)' : 'Semua perubahan tersimpan'}
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-default ${
                  autosaveFailed && dirty
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-200 hover:bg-rose-500/20'
                    : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:bg-zinc-900'
                }`}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : dirty ? (
                  <Save className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                )}
                {saving ? 'Menyimpan…' : dirty ? (autosaveFailed ? 'Gagal simpan, coba lagi' : 'Belum tersimpan') : lastSavedAt ? 'Tersimpan' : 'Tersimpan'}
              </button>

              <button
                type="button"
                onClick={handleRender}
                disabled={rendering || draft.status === 'rendering'}
                className="hidden items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-orange-500 disabled:opacity-60 lg:inline-flex"
              >
                {rendering || draft.status === 'rendering' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    {renderTicks[draft.id]?.label || 'Merender…'}
                  </>
                ) : (
                  <>
                    <Film className="h-3.5 w-3.5" />
                    Ekspor MP4
                  </>
                )}
              </button>

              {draft.status === 'rendered' && draft.output_url && (
                <a
                  href={`/api/clips/${draft.id}/download`}
                  className="hidden items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-zinc-800 lg:inline-flex"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh
                </a>
              )}
            </>
          )}
          <UserMenu compact tone="dark" />
        </div>
      </header>

      {error && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-center text-xs text-rose-300">
          {error}{' '}
          {/tidak mencukupi/i.test(error) && (
            <Link to="/harga" className="ml-2 underline hover:text-white">
              Upgrade
            </Link>
          )}
        </div>
      )}
      {toast && (
        <div className="fixed left-1/2 top-16 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900/95 px-4 py-2 text-xs text-zinc-100 shadow-2xl backdrop-blur">
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          {toast}
        </div>
      )}

      {/* 3-Pane Studio (desktop independent scroll agar top bar & viewport tidak tertutup saat scroll) */}
      <div className="grid flex-1 lg:h-[calc(100vh-53px)] lg:min-h-0 lg:flex-none lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        {/* LEFT: Clip Bin */}
        <aside className="flex flex-col border-b border-zinc-800/80 bg-[#121419] lg:col-span-3 lg:h-full lg:overflow-hidden lg:border-b-0 lg:border-r">
          <div className="flex items-center justify-between border-b border-zinc-800/80 px-3 py-2.5">
            <div className="inline-flex rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11.5px]">
              <button
                type="button"
                onClick={() => setSortBy('virality')}
                className={`rounded px-2 py-0.5 font-medium transition ${
                  sortBy === 'virality' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                Skor
              </button>
              <button
                type="button"
                onClick={() => setSortBy('time')}
                className={`rounded px-2 py-0.5 font-medium transition ${
                  sortBy === 'time' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                Waktu
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleAddManualClip()}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[12px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white"
            >
              <Plus className="h-3 w-3" />
              Baru
            </button>
          </div>

          {/* Re-analyze bar */}
          <div className="space-y-1.5 border-b border-zinc-800/80 bg-zinc-950/60 p-3">
            <button
              type="button"
              onClick={() => setShowMobileTools((v) => !v)}
              aria-expanded={showMobileTools}
              className="flex w-full items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-[12.5px] text-zinc-300 lg:hidden"
            >
              Cari momen lain
              <ChevronDown className={`h-4 w-4 transition-transform ${showMobileTools ? 'rotate-180' : ''}`} />
            </button>
            <div className={`${showMobileTools ? 'space-y-1.5' : 'hidden'} lg:block lg:space-y-1.5`}>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={reanalyzeFocus}
                onChange={(e) => setReanalyzeFocus(e.target.value as any)}
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-[12px] text-zinc-200 outline-none focus:border-zinc-600"
              >
                <option value="auto">Fokus: Otomatis</option>
                <option value="funny">Fokus: Lucu</option>
                <option value="informative">Fokus: Informatif</option>
                <option value="debate">Fokus: Opini</option>
              </select>
              <select
                value={reanalyzeLength}
                onChange={(e) => setReanalyzeLength(e.target.value as any)}
                className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[12px] text-zinc-200 outline-none focus:border-zinc-600"
              >
                <option value="auto">Durasi: Auto</option>
                <option value="short">Durasi: &lt; 30 dtk</option>
                <option value="medium">Durasi: 30–60 dtk</option>
                <option value="long">Durasi: 60–90 dtk</option>
                <option value="xl">Durasi: 90–180 dtk</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={reanalyzePrompt}
                onChange={(e) => setReanalyzePrompt(e.target.value)}
                placeholder="Cari topik tertentu (opsional)"
                className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[12px] text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-600"
              />
              <button
                type="button"
                onClick={handleReanalyze}
                disabled={reanalyzing}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-orange-600 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-orange-500 disabled:opacity-40"
              >
                <RefreshCw className={`h-3 w-3 ${reanalyzing ? 'animate-spin' : ''}`} />
                Cari ulang
              </button>
            </div>
            {/* Rentang Scan Menit (untuk livestream panjang) */}
            <div className="flex flex-wrap items-center justify-between gap-1 text-[11.5px] text-zinc-400">
              <span className="shrink-0">Cari di menit:</span>
              <div className="flex items-center gap-1 font-mono">
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={reanalyzeStartMin}
                  onChange={(e) => setReanalyzeStartMin(e.target.value)}
                  className="w-11 rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 text-center text-zinc-200 outline-none [appearance:textfield] focus:border-zinc-600 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span>–</span>
                <input
                  type="number"
                  min="0"
                  placeholder="Auto"
                  value={reanalyzeEndMin}
                  onChange={(e) => setReanalyzeEndMin(e.target.value)}
                  className="w-12 rounded border border-zinc-800 bg-zinc-950 px-1 py-0.5 text-center text-zinc-200 outline-none [appearance:textfield] focus:border-zinc-600 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </div>
            </div>
            {/* Batch Render & Kompilasi Multi-Klip */}
            {clips.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleBatchRender()}
                  disabled={Boolean(batchRenderProgress) || rendering}
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[12px] font-medium text-zinc-200 hover:border-zinc-600 hover:text-white disabled:opacity-40"
                >
                  {batchRenderProgress ? <Loader2 className="h-3 w-3 animate-spin" /> : <Layers className="h-3 w-3 text-orange-400" />}
                  {batchRenderProgress || `Ekspor semua (${clips.filter((c) => c.status !== 'rendered').length || clips.length})`}
                </button>
                <button
                  type="button"
                  onClick={handleCompileRendered}
                  disabled={compiling || clips.filter((c) => c.status === 'rendered').length < 2}
                  title="Gabungkan klip yang sudah dirender menjadi 1 video kompilasi"
                  className="inline-flex items-center justify-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[12px] font-medium text-zinc-200 hover:border-zinc-600 hover:text-white disabled:opacity-40"
                >
                  {compiling ? <Loader2 className="h-3 w-3 animate-spin" /> : <Film className="h-3 w-3 text-orange-400" />}
                  Gabung ({clips.filter((c) => c.status === 'rendered').length})
                </button>
              </div>
            )}
            {batchRenderProgress && (
              <div className="truncate rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-[12px] text-zinc-300" aria-live="polite">
                {batchRenderProgress}
              </div>
            )}
            {batchFailed.length > 0 && !batchRenderProgress && (
              <div className="space-y-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[12px] text-rose-200">
                <div className="font-medium">{batchFailed.length} klip gagal dirender</div>
                <ul className="space-y-1 text-rose-200/80">
                  {batchFailed.slice(0, 4).map((f) => (
                    <li key={f.id} className="leading-snug">
                      <span className="text-rose-100">{f.title}:</span> {f.error}
                    </li>
                  ))}
                </ul>
                <div className="flex gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => handleBatchRender(batchFailed.map((f) => f.id))}
                    className="rounded border border-rose-400/40 px-2 py-1 font-medium text-rose-100 hover:bg-rose-500/20"
                  >
                    Coba lagi yang gagal
                  </button>
                  <button type="button" onClick={() => setBatchFailed([])} className="px-1 text-rose-200/70 hover:text-rose-100">
                    Tutup
                  </button>
                </div>
              </div>
            )}
            {!user?.has_ai_key && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[12px] text-amber-200">
                <span>Pemilihan momen masih mode dasar. Tambahkan API key Gemini (gratis) supaya lebih akurat.</span>
                <Link to="/pengaturan" className="shrink-0 font-medium underline hover:text-white">
                  Aktifkan
                </Link>
              </div>
            )}
          </div>

          <div className="max-h-[260px] flex-1 divide-y divide-zinc-800/60 overflow-y-auto lg:max-h-none">
            {sortedClips.map((c, idx) => {
              const active = c.id === selectedClipId;
              const color = clipColor(colorIndexById[c.id] ?? idx).hex;
              return (
                <div
                  key={c.id}
                  onClick={() => selectClip(c)}
                  className={`relative cursor-pointer py-3 pl-4 pr-3.5 transition ${
                    active ? 'bg-zinc-900' : 'hover:bg-zinc-900/40'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-2 left-0 top-2 rounded-r-full transition-all ${active ? 'w-[4px]' : 'w-[3px] opacity-60'}`}
                    style={{ backgroundColor: color }}
                  />
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-medium text-zinc-100">{c.title}</div>
                      <div className="mt-1 font-mono text-[12px] text-zinc-500">
                        {formatTimecode(c.start_sec)} → {formatTimecode(c.end_sec)} ({(c.end_sec - c.start_sec).toFixed(1)}s)
                      </div>
                    </div>
                    <span
                      title="Skor momen"
                      className="shrink-0 rounded-md px-1.5 py-0.5 text-[12px] font-semibold text-ink"
                      style={{ backgroundColor: color }}
                    >
                      {c.viral_score}
                    </span>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-[11.5px]">
                    <div className="flex items-center gap-1.5 text-zinc-500">
                      {c.category && (
                        <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-300">
                          {c.category}
                        </span>
                      )}
                      <span>{c.aspect_ratio}</span>
                      {c.status === 'rendered' && <span className="font-medium text-emerald-400">MP4 siap</span>}
                      {c.status === 'rendering' && (
                        <span className="font-medium text-orange-300">{renderTicks[c.id]?.label || 'Merender…'}</span>
                      )}
                      {c.status === 'failed' && (
                        <span className="font-medium text-rose-400" title={c.error_message || ''}>
                          Gagal
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        title="Duplikat"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDuplicateClip(c.id);
                        }}
                        className="rounded p-1 text-zinc-600 hover:text-zinc-200"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        title="Hapus"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteClip(c.id);
                        }}
                        className="rounded p-1 text-zinc-600 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>

        {/* CENTER: Viewport & Timeline */}
        <section className="flex flex-col justify-between bg-[#070709] p-4 sm:p-5 lg:col-span-5 lg:h-full lg:overflow-y-auto">
          {!draft ? (
            <div className="flex flex-1 items-center justify-center text-xs text-zinc-500">
              Pilih atau buat klip baru.
            </div>
          ) : (
            <>
              {showGuide && (
                <div className="mb-3 rounded-xl border border-orange-500/40 bg-orange-600/10 p-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="text-[14px] font-semibold text-white">Cara pakai Studio</div>
                    <button
                      type="button"
                      onClick={closeGuide}
                      className="rounded-md px-2 py-0.5 text-[12px] text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      Mengerti
                    </button>
                  </div>
                  <ol className="mt-2 grid gap-2 text-[13px] leading-snug text-zinc-300 sm:grid-cols-3">
                    <li>
                      <span className="font-semibold text-white">1. Pilih klip</span> di daftar kiri. Klip dengan skor tertinggi ada di atas.
                    </li>
                    <li>
                      <span className="font-semibold text-white">2. Atur tampilan</span> di panel kanan. Mulai dari Gaya cepat, sisanya opsional.
                    </li>
                    <li>
                      <span className="font-semibold text-white">3. Klik Ekspor MP4</span> di kanan atas, lalu unduh hasilnya.
                    </li>
                  </ol>
                </div>
              )}
              <div className="mb-3 flex items-center justify-between">
                <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-[12px]">
                  <button
                    type="button"
                    onClick={() => setViewMode('edit')}
                    className={`rounded-md px-3 py-1 font-medium transition ${
                      viewMode === 'edit' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    disabled={!draft.output_url}
                    onClick={() => setViewMode('rendered')}
                    className={`rounded-md px-3 py-1 font-medium transition disabled:opacity-35 ${
                      viewMode === 'rendered' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    Hasil MP4
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  {editCfg.speed !== 1 && (
                    <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11.5px] text-zinc-300">
                      {editCfg.speed}x
                    </span>
                  )}
                  {draft.aspect_ratio !== '16:9' &&
                    (draft.crop_mode === 'center' || draft.crop_mode === 'left' || draft.crop_mode === 'right') && (
                      <button
                        type="button"
                        onClick={handleAutoTrackFaces}
                        disabled={trackingFace}
                        title="Deteksi otomatis posisi wajah pembicara di setiap potongan kamera (Auto-Reframe AI)"
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[12px] font-medium transition disabled:opacity-50 ${
                          editCfg.cameraStyle === 'auto_track' && (editCfg.cameraKeyframes?.length || 0) > 0
                            ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            : 'border-orange-500/40 bg-orange-600/15 text-orange-300 hover:bg-orange-600/25'
                        }`}
                      >
                        {trackingFace ? <Loader2 className="h-3 w-3 animate-spin" /> : <Focus className="h-3 w-3" />}
                        {trackingFace
                          ? 'Melacak...'
                          : editCfg.cameraStyle === 'auto_track' && (editCfg.cameraKeyframes?.length || 0) > 0
                            ? `Track AI (${editCfg.cameraKeyframes?.length})`
                            : 'Auto-Track AI'}
                      </button>
                    )}
                  {hasCoarseSubtitles && (
                    <button
                      type="button"
                      onClick={handleWhisperTranscribe}
                      disabled={whispering}
                      title="Klip ini masih memakai subtitle analisa awal. Klik untuk sinkron presisi per 10 detik"
                      className="inline-flex items-center gap-1 rounded-md border border-orange-500/40 bg-orange-600/15 px-2 py-1 text-[12px] font-medium text-orange-300 transition hover:bg-orange-600/25 disabled:opacity-50"
                    >
                      {whispering ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mic className="h-3 w-3" />}
                      {whispering ? 'Sinkronisasi...' : 'Sinkronkan Audio'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowSafeZone((s) => !s)}
                    className={`rounded-md border px-2.5 py-1 text-[12px] transition ${
                      showSafeZone
                        ? 'border-zinc-500 bg-zinc-800 text-white'
                        : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                    }`}
                  >
                    Area tertutup tombol
                  </button>
                </div>
              </div>

              {/* Viewport */}
              <div className="flex min-h-0 flex-1 items-center justify-center py-2">
                {viewMode === 'rendered' && draft.output_url ? (
                  <div className={`relative isolate w-full overflow-hidden rounded-xl border border-zinc-800 bg-black [contain:layout_paint] ${aspectClass}`}>
                    <video
                      key={draft.output_url}
                      src={draft.output_url}
                      controls
                      autoPlay
                      className="h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className={`relative isolate w-full overflow-hidden rounded-xl border border-zinc-800 bg-black [contain:layout_paint] ${aspectClass}`}>
                    {draft.crop_mode === 'fit' && (
                      <div className="pointer-events-none absolute inset-0 overflow-hidden">
                        {project.thumbnail_url ? (
                          <img
                            src={project.thumbnail_url}
                            alt=""
                            className="h-full w-full scale-125 object-cover opacity-70 blur-2xl brightness-75"
                          />
                        ) : (
                          <div className="h-full w-full bg-zinc-950" />
                        )}
                      </div>
                    )}

                    {isYoutubeStream && project.youtube_id ? (
                      <div
                        className="h-full w-full transition-transform duration-300"
                        style={{
                          transform: previewZoom !== 1 ? `scale(${previewZoom})` : undefined,
                          transitionDuration: zoomTransition,
                        }}
                      >
                        <YoutubePreviewPlayer
                          videoId={project.youtube_id}
                          startSec={draft.start_sec}
                          endSec={draft.end_sec}
                          playing={playing}
                          muted={muted}
                          speed={editCfg.speed}
                          filterCss={livePreviewFilter}
                          mirror={editCfg.mirror}
                          focalX={effectiveFocalX}
                          smoothPan={autoTrackLive ? autoTrackLive.smoothPan : true}
                          seekTrigger={ytSeek}
                          aspectRatio={draft.aspect_ratio}
                          cropMode={liveCameraMode.crop}
                          onTimeUpdate={setCurrentTime}
                          onPlayStateChange={setPlaying}
                          onDurationDetected={handleYoutubeDurationDetected}
                          onTogglePlay={togglePlay}
                        />
                      </div>
                    ) : (
                      <div className="relative z-10 flex h-full w-full items-center justify-center overflow-hidden">
                        <video
                          ref={videoRef}
                          src={project.video_url || undefined}
                          muted={muted}
                          playsInline
                          onTimeUpdate={handleLocalTimeUpdate}
                          onLoadedMetadata={() => {
                            if (videoRef.current && draft) {
                              videoRef.current.currentTime = draft.start_sec;
                              videoRef.current.playbackRate = editCfg.speed || 1;
                              setCurrentTime(draft.start_sec);
                            }
                          }}
                          onClick={togglePlay}
                          style={{
                            filter: livePreviewFilter,
                            transitionDuration: zoomTransition,
                            objectPosition:
                              liveCameraMode.crop !== 'fit' ? `${effectiveFocalX}% 50%` : undefined,
                            transform: `${editCfg.mirror ? 'scaleX(-1) ' : ''}${previewZoom !== 1 ? `scale(${previewZoom})` : ''}`.trim() || undefined,
                          }}
                          className={`cursor-pointer transition-transform duration-300 ${
                            liveCameraMode.crop === 'fit'
                              ? 'w-full object-contain'
                              : liveCameraMode.crop === 'left'
                                ? 'h-full w-full object-cover object-left'
                                : liveCameraMode.crop === 'right'
                                  ? 'h-full w-full object-cover object-right'
                                  : `h-full w-full ${videoObjectClass}`
                          }`}
                        />
                      </div>
                    )}

                    {/* Vignette Sinematik Overlay */}
                    {editCfg.vignette && (
                      <div
                        className="pointer-events-none absolute inset-0 z-15"
                        style={{
                          background: 'radial-gradient(circle, transparent 48%, rgba(0,0,0,0.72) 100%)',
                        }}
                      />
                    )}

                    {/* Letterbox Cinema 2.35:1 */}
                    {editCfg.letterbox && (
                      <>
                        <div className="pointer-events-none absolute inset-x-0 top-0 z-15 h-[9%] bg-black" />
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-15 h-[9%] bg-black" />
                      </>
                    )}

                    {/* Progress Bar Retensi */}
                    {editCfg.progressBar && (
                      <div className="pointer-events-none absolute inset-x-0 top-0 z-25 h-1 bg-white/15">
                        <div
                          className="h-full transition-all duration-150"
                          style={{ width: `${clipProgressPct}%`, backgroundColor: activeHighlightColor }}
                        />
                      </div>
                    )}

                    {/* Split 2 Pembicara Visual Guide Overlay (Atas: Kiri, Bawah: Kanan) */}
                    {draft.crop_mode === 'split' && draft.aspect_ratio === '9:16' && (
                      <div className="pointer-events-none absolute inset-0 z-15">
                        <div className="absolute inset-x-0 top-0 h-1/2 border-b-2 border-zinc-200/70 bg-black/5">
                          <span className="absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[12px] text-zinc-200">
                            PEMBICARA KIRI (ATAS)
                          </span>
                        </div>
                        <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-[12px] text-zinc-300">
                          PEMBICARA KANAN (BAWAH)
                        </span>
                      </div>
                    )}

                    {/* Gaming Split Visual Guide Overlay (Facecam Atas + Gameplay Bawah) */}
                    {draft.crop_mode === 'gaming_split' && draft.aspect_ratio === '9:16' && (
                      <div className="pointer-events-none absolute inset-0 z-15">
                        <div
                          className="absolute inset-x-0 top-0 border-b-2 border-orange-500/80 bg-orange-500/5"
                          style={{ height: `${camRatioPct}%` }}
                        >
                          <span className="absolute left-2 top-2 rounded bg-black/75 px-1.5 py-0.5 text-[12px] text-orange-400">
                            Facecam {camRatioPct}%, X:{Math.round(facecamBox.x * 100)}% Y:{Math.round(facecamBox.y * 100)}%
                          </span>
                        </div>
                        <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-[12px] text-zinc-300">
                          GAMEPLAY {100 - camRatioPct}%
                        </span>
                      </div>
                    )}

                    {/* Teaser Hook Indicator (posisi kanan bawah agar tidak menabrak FACECAM maupun Watermark) */}
                    {hookTeaser.enabled && (
                      <div className="pointer-events-none absolute bottom-2 right-2 z-25 rounded bg-orange-600/90 px-1.5 py-0.5 text-[12px] font-bold text-white shadow">
                        + TEASER {hookTeaser.durationSec}d
                      </div>
                    )}

                    {/* Live Multi-Cam / Motion Badge */}
                    {liveCameraMode.label && (
                      <div className="pointer-events-none absolute bottom-2 left-2 z-20 rounded bg-black/75 px-1.5 py-0.5 text-[12px] text-zinc-300">
                        {liveCameraMode.label}
                      </div>
                    )}

                    {showPovText && (
                      <div
                        className="pointer-events-none absolute inset-x-4 z-20 text-center"
                        style={{ top: `${titleTopPct}%`, transform: 'translateY(-50%)' }}
                      >
                        <p
                          className="mx-auto max-w-[230px] text-balance text-sm font-bold leading-snug text-white sm:text-[15px]"
                          style={{
                            textShadow:
                              '0 2px 8px rgba(0,0,0,0.9), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                          }}
                        >
                          {draft.hook_text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}]/gu, '').trim()}
                        </p>
                      </div>
                    )}

                    {editCfg.creatorHandle.trim() && (
                      <div
                        className="pointer-events-none absolute inset-x-3 z-20 text-center text-[12px] font-black tracking-wide text-white/90"
                        style={{
                          top:
                            draft.aspect_ratio === '9:16' || draft.aspect_ratio === '4:5'
                              ? draft.crop_mode === 'gaming_split'
                                ? `${camRatioPct + 4}%`
                                : draft.crop_mode === 'fit'
                                  ? '68%'
                                  : '7.5%'
                              : '93%',
                          transform: 'translateY(-50%)',
                          textShadow:
                            '0 1px 4px rgba(0,0,0,0.95), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                        }}
                      >
                        {editCfg.creatorHandle.trim().includes(' ') || editCfg.creatorHandle.trim().includes('@')
                          ? editCfg.creatorHandle.trim()
                          : `@${editCfg.creatorHandle.trim()}`}
                      </div>
                    )}

                    {user?.planDetails.watermark && (
                      <div className="pointer-events-none absolute right-2.5 top-2.5 z-20 font-mono text-[11.5px] text-white/60">
                        {window.location.host}
                      </div>
                    )}

                    {activeCard && (
                      <div
                        className={`pointer-events-none absolute inset-0 z-[19] ${
                          editCfg.cardTheme === 'dark' ? 'bg-[#101012]' : 'bg-[#F7F7F5]'
                        }`}
                      >
                        <div className="absolute left-1/2 top-[46%] w-1/2 -translate-x-1/2 -translate-y-1/2">
                          <p
                            className={`mb-2 truncate text-center text-[10px] font-semibold ${
                              editCfg.cardTheme === 'dark' ? 'text-zinc-400' : 'text-zinc-600'
                            }`}
                            style={{ fontFamily: "'Poppins SemiBold', sans-serif" }}
                          >
                            {(() => {
                              const words = (activeCard.line || '').toLowerCase().split(/\s+/).filter(Boolean);
                              const ki = words.findIndex((x) => x.replace(/[^\p{L}\p{N}]/gu, '') === (activeCard.word || '').toLowerCase());
                              return (ki > 0 ? words.slice(Math.max(0, ki - 6), ki) : words.slice(0, 6)).join(' ');
                            })()}
                          </p>
                          <div
                            className={`aspect-square w-full overflow-hidden rounded-full border-[3px] ${
                              editCfg.cardTheme === 'dark' ? 'border-zinc-800' : 'border-zinc-200'
                            }`}
                          >
                            {project.thumbnail_url ? (
                              <img src={project.thumbnail_url} alt="" className="h-full w-full object-cover" style={{ filter: baseFilterOrUndef }} />
                            ) : (
                              <div className="h-full w-full bg-zinc-400" />
                            )}
                          </div>
                          <p
                            className={`kw-pop mt-2 text-center text-[22px] leading-none ${
                              editCfg.cardTheme === 'dark' ? 'text-white' : 'text-[#2F3A38]'
                            }`}
                            style={{ fontFamily: "'Poppins ExtraBold', sans-serif" }}
                          >
                            {(activeCard.word || '').toLowerCase()}
                          </p>
                        </div>
                        <span className="absolute bottom-2 right-2 rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white">
                          Kartu sorotan
                        </span>
                      </div>
                    )}

                    {karaokeCue && draft.subtitle_style !== 'none' && !activeCard && (
                      <div
                        className={`absolute inset-x-3 z-20 text-center ${
                          karaokeCue.isSamplePreview || activeSubIndex < 0 ? 'pointer-events-none' : 'cursor-text'
                        }`}
                        style={{
                          top: `${subtitleTopPct}%`,
                          transform: `translateY(-50%) scale(${editCfg.subScale || 1})`,
                          fontFamily: subFontFamily,
                        }}
                        title={karaokeCue.isSamplePreview ? undefined : 'Klik untuk memperbaiki teks ini'}
                        onClick={(e) => {
                          if (karaokeCue.isSamplePreview) return;
                          e.stopPropagation();
                          editSubtitleFromPreview();
                        }}
                      >
                        {karaokeCue.isSamplePreview && (
                          <div className="mb-1 text-[10px] font-semibold text-orange-300/90">
                            Preview gaya subtitle (belum ada teks)
                          </div>
                        )}
                        {karaokeCue.mode === 'keyword' ? (
                          <div className="flex flex-col items-center leading-tight">
                            {karaokeCue.lines[0] && (
                              <span
                                className="max-w-[240px] text-balance text-[12px] text-white"
                                style={{ fontFamily: "'Poppins SemiBold', sans-serif", textShadow: '0 1px 4px rgba(0,0,0,0.85)' }}
                              >
                                {karaokeCue.lines[0]}
                              </span>
                            )}
                            {karaokeCue.lines[1] && (
                              <span
                                key={karaokeCue.lines[1]}
                                className="kw-pop text-[26px] leading-none"
                                style={{
                                  fontFamily: "'Poppins ExtraBold', sans-serif",
                                  color: activeHighlightColor,
                                  textShadow: '0 2px 8px rgba(0,0,0,0.6)',
                                }}
                              >
                                {karaokeCue.lines[1]}
                              </span>
                            )}
                          </div>
                        ) : karaokeCue.mode === 'bounce' ? (
                          <span className="inline-block" style={{ transform: karaokeCue.activeIndex === 0 ? 'rotate(-3deg)' : undefined }}>
                            <span
                              key={karaokeCue.lines[0]}
                              className="kw-pop text-[34px] uppercase leading-none"
                              style={{
                                fontFamily: "'Anton', sans-serif",
                                color: karaokeCue.activeIndex === 0 ? activeHighlightColor : '#FFFFFF',
                                textShadow:
                                  '0 4px 0 #000, -3px -3px 0 #000, 3px -3px 0 #000, -3px 3px 0 #000, 3px 3px 0 #000',
                              }}
                            >
                              {karaokeCue.lines[0]}
                            </span>
                          </span>
                        ) : karaokeCue.mode === 'cinematic' ? (
                          <span
                            className="inline-block max-w-[240px] text-balance text-[13px] leading-snug text-white"
                            style={{ fontFamily: "'Poppins SemiBold', sans-serif", textShadow: '0 2px 6px rgba(0,0,0,0.7)' }}
                          >
                            {karaokeCue.lines.map((w, i) => (
                              <span key={`${w}_${i}`} style={i === karaokeCue.activeIndex ? { color: activeHighlightColor } : undefined}>
                                {i > 0 ? ' ' : ''}
                                {w}
                              </span>
                            ))}
                          </span>
                        ) : karaokeCue.mode === 'stack' ? (
                          <div className="flex flex-col items-center leading-[1.08]">
                            {karaokeCue.lines.map((ln, lIdx) => (
                              <span
                                key={`${ln}_${lIdx}`}
                                className={`text-lg font-black uppercase tracking-tight transition-all duration-100 sm:text-xl ${
                                  lIdx === karaokeCue.activeIndex
                                    ? 'scale-105'
                                    : lIdx < karaokeCue.activeIndex
                                      ? 'text-zinc-300/75'
                                      : 'text-zinc-400/50'
                                }`}
                                style={{
                                  color: lIdx === karaokeCue.activeIndex ? activeHighlightColor : undefined,
                                  textShadow: '0 4px 12px rgba(0,0,0,0.9)',
                                }}
                              >
                                {ln}
                              </span>
                            ))}
                          </div>
                        ) : karaokeCue.mode === 'podcast_clean' ? (
                          <span
                            className="inline-block max-w-[235px] text-balance text-[14px] font-black uppercase leading-tight tracking-tight"
                            style={{
                              color: activeHighlightColor,
                              textShadow:
                                '0 2px 6px rgba(0,0,0,0.95), -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000',
                            }}
                          >
                            {karaokeCue.lines[0]}
                          </span>
                        ) : karaokeCue.mode === 'line' ? (
                          <span
                            className="inline-block text-sm font-semibold leading-snug text-white"
                            style={{
                              textShadow:
                                '0 2px 6px rgba(0,0,0,0.9), -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000',
                            }}
                          >
                            {karaokeCue.lines[0]}
                          </span>
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
                            {karaokeCue.lines.map((word, wIdx) => {
                              const isActive = wIdx === karaokeCue.activeIndex;
                              return (
                                <span
                                  key={`${word}_${wIdx}`}
                                  className={`inline-block text-lg font-black uppercase leading-none transition-transform duration-75 sm:text-xl ${
                                    isActive ? 'scale-110' : 'text-white'
                                  }`}
                                  style={{
                                    color: isActive ? activeHighlightColor : '#FFFFFF',
                                    textShadow:
                                      '0 3px 0 #000, -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000',
                                  }}
                                >
                                  {word}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {showSafeZone && (
                      <div className="pointer-events-none absolute inset-0 z-25">
                        <div className="absolute inset-x-0 bottom-0 h-[20%] border-t border-dashed border-rose-500/70 bg-rose-500/15 px-2 pt-1 text-[12px] text-rose-300">
                          AREA CAPTION TIKTOK/REELS
                        </div>
                        <div className="absolute bottom-[20%] right-0 top-[38%] w-[16%] border-l border-dashed border-rose-500/70 bg-rose-500/15" />
                      </div>
                    )}

                    {rendering && (
                      <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/85 p-5 text-center">
                        <Loader2 className="h-5 w-5 animate-spin text-white" />
                        <p className="mt-3 text-xs font-medium text-white">Merender MP4...</p>
                        <p className="mt-1 font-mono text-[11.5px] text-zinc-400">
                          {formatTimecode(draft.start_sec)}–{formatTimecode(draft.end_sec)}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Transport & Scrubber */}
              {viewMode === 'edit' && (
                <div className="mt-3 space-y-3 rounded-xl border border-zinc-800/90 bg-[#0D0D10] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={togglePlay}
                        title="Putar / Jeda (Space)"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-zinc-950 hover:bg-zinc-200"
                      >
                        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => seekTo(currentTime - 1)}
                        title="Mundur 1 detik (←)"
                        className="flex h-8 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => seekTo(currentTime + 1)}
                        title="Maju 1 detik (→)"
                        className="flex h-8 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"
                      >
                        <RotateCw className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setMuted(!muted)}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-white"
                      >
                        {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                      </button>
                      <span className="ml-1 font-mono text-xs text-zinc-200">
                        {formatTimecode(currentTime)}{' '}
                        <span className="text-zinc-600">/ {formatTimecode(project.duration_sec)}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 font-mono text-[11.5px]">
                      <button
                        type="button"
                        onClick={() => {
                          const nextStart = Math.min(currentTime, draft.end_sec - 1);
                          updateClipStartSynced(nextStart);
                        }}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-zinc-300 hover:border-zinc-600"
                      >
                        Awal [
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const nextEnd = Math.max(currentTime, draft.start_sec + 1);
                          updateClipEndSynced(nextEnd);
                        }}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-zinc-300 hover:border-zinc-600"
                      >
                        Akhir ]
                      </button>
                    </div>
                  </div>

                  {/* Timeline Track */}
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                      seekTo(ratio * project.duration_sec);
                    }}
                    className="relative h-8 cursor-pointer overflow-hidden rounded-md border border-zinc-800 bg-zinc-950"
                  >
                    {/* Semua klip lain tampil samar dengan warnanya masing-masing */}
                    {clips
                      .filter((c) => c.id !== draft.id)
                      .map((c) => (
                        <div
                          key={c.id}
                          aria-hidden="true"
                          className="absolute inset-y-[30%] rounded-sm opacity-40"
                          style={{
                            left: `${(c.start_sec / Math.max(1, project.duration_sec)) * 100}%`,
                            width: `${Math.max(0.4, ((c.end_sec - c.start_sec) / Math.max(1, project.duration_sec)) * 100)}%`,
                            backgroundColor: clipColor(colorIndexById[c.id] ?? 0).hex,
                          }}
                        />
                      ))}
                    <div
                      className="absolute inset-y-0 rounded-[3px] border-2"
                      style={{
                        left: `${(draft.start_sec / Math.max(1, project.duration_sec)) * 100}%`,
                        width: `${Math.max(0.6, ((draft.end_sec - draft.start_sec) / Math.max(1, project.duration_sec)) * 100)}%`,
                        borderColor: activeClipColor,
                        backgroundColor: `${activeClipColor}33`,
                      }}
                    />
                    <div
                      className="absolute inset-y-0 w-0.5 bg-white"
                      style={{ left: `${(currentTime / Math.max(1, project.duration_sec)) * 100}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <label className="mb-1 block text-[11.5px] text-zinc-500">Mulai (dtk)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={Math.max(0, draft.end_sec - 1)}
                        value={draft.start_sec}
                        onChange={(e) => {
                          const v = Math.max(0, Math.min(draft.end_sec - 1, Number(e.target.value) || 0));
                          updateClipStartSynced(v);
                          seekTo(v);
                        }}
                        className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-zinc-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11.5px] text-zinc-500">Selesai (dtk)</label>
                      <input
                        type="number"
                        step="0.5"
                        min={draft.start_sec + 1}
                        max={project.duration_sec}
                        value={draft.end_sec}
                        onChange={(e) => {
                          const v = Math.min(
                            project.duration_sec,
                            Math.max(draft.start_sec + 1, Number(e.target.value) || draft.start_sec + 1)
                          );
                          updateClipEndSynced(v);
                        }}
                        className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-white outline-none focus:border-zinc-500"
                      />
                    </div>
                    <div className="flex flex-col justify-end">
                      <div className="mb-1 flex items-center justify-between text-[11.5px] text-zinc-500">
                        <span>Durasi</span>
                        <span className="text-zinc-200">
                          {effectiveDuration.toFixed(1)}d{editCfg.speed !== 1 ? ` (${editCfg.speed}x)` : ''}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1">
                        {[15, 30, 60, 90].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              updateClipEndSynced(
                                Math.min(project.duration_sec, Math.round((draft.start_sec + sec) * 10) / 10)
                              )
                            }
                            className="rounded border border-zinc-800 bg-zinc-950 py-1 font-mono text-[11.5px] text-zinc-400 hover:border-zinc-600 hover:text-white"
                          >
                            {sec}d
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {/* RIGHT: Pro Inspector (4 Tabs) */}
        <aside className="flex flex-col border-t border-zinc-800/80 bg-[#121419] lg:col-span-4 lg:h-full lg:overflow-hidden lg:border-l lg:border-t-0">
          <div className="grid grid-cols-4 border-b border-zinc-800/80 text-[13px]">
            {[
              { id: 'edit', label: 'Tampilan' },
              { id: 'subtitles', label: `Subtitle (${draft?.subtitles.length || 0})` },
              { id: 'transcript', label: 'Transkrip' },
              { id: 'publish', label: 'Caption' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInspectorTab(tab.id as any)}
                className={`truncate border-b-2 px-1 py-2.5 font-medium transition ${
                  inspectorTab === tab.id
                    ? 'border-orange-500 text-white'
                    : 'border-transparent text-zinc-500 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="max-h-[560px] flex-1 space-y-3 overflow-y-auto p-4 lg:max-h-none">
            {inspectorTab === 'edit' && draft && (
              <>
                <Group title="Kenapa klip ini dipilih" hint="Ringkasan video dan seberapa kuat potongan ini." defaultOpen={true}>
                {/* Creator & Content AI Intelligence Card */}
                {project.analysis && (
                  <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/90 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-white">
                          {project.analysis.creator_name || project.channel_name || 'Kreator Video'}
                        </div>
                        {project.analysis.content_type && (
                          <div className="mt-0.5 text-[11.5px] text-zinc-400">
                            {project.analysis.content_type}
                          </div>
                        )}
                      </div>
                      {project.analysis.engine && (
                        <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[12px] text-zinc-400">
                          {project.analysis.engine}
                        </span>
                      )}
                    </div>

                    {project.analysis.creator_style && (
                      <p className="text-[12px] leading-relaxed text-zinc-400">
                        <span className="font-medium text-zinc-300">Gaya kreator:</span> {project.analysis.creator_style}
                      </p>
                    )}
                    {project.analysis.video_summary && (
                      <p className="text-[12px] leading-relaxed text-zinc-400">
                        <span className="font-medium text-zinc-300">Isi video:</span> {project.analysis.video_summary}
                      </p>
                    )}
                    {project.analysis.clip_strategy && (
                      <div className="border-t border-zinc-800/80 pt-2 text-[12px] leading-relaxed text-zinc-300">
                        <span className="font-medium text-white">Strategi klip AI:</span> {project.analysis.clip_strategy}
                      </div>
                    )}
                    {project.analysis.ai_error && (
                      <div className="rounded-md border border-amber-500/25 bg-amber-500/10 px-2.5 py-2 text-[12px] leading-relaxed text-amber-200">
                        <span className="font-medium">Catatan AI:</span> {project.analysis.ai_error}{' '}
                        <Link to="/pengaturan" className="underline hover:text-white">
                          Cek Pengaturan AI
                        </Link>
                      </div>
                    )}
                  </div>
                )}

                {/* Score Breakdown */}
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">Skor momen</span>
                    <span className="font-mono font-semibold text-white">{draft.viral_score}/100</span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    {[
                      { label: 'Pembuka', val: breakdown.hook },
                      { label: 'Ditonton habis', val: breakdown.retention },
                      { label: 'Dibagikan', val: breakdown.shareability },
                    ].map((m) => (
                      <div key={m.label}>
                        <div className="flex justify-between text-[11.5px] text-zinc-500">
                          <span>{m.label}</span>
                          <span className="text-zinc-300">{m.val}</span>
                        </div>
                        <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-800">
                          <div className="h-full bg-zinc-200" style={{ width: `${Math.min(100, Math.max(10, m.val))}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  {draft.viral_reason && (
                    <p className="mt-2.5 border-t border-zinc-800/80 pt-2 text-[12px] leading-relaxed text-zinc-400">
                      {draft.viral_reason}
                    </p>
                  )}
                </div>
                </Group>

                <Group title="Gaya cepat" hint="Satu klik mengatur bingkai, subtitle, dan warna sesuai jenis konten." defaultOpen={true}>
                {/* 1-Klik Smart Edit Presets */}
                <div>
                                    <div className="grid grid-cols-2 gap-1.5">
                    {SMART_PRESETS.map((pr) => (
                      <button
                        key={pr.id}
                        type="button"
                        onClick={() => applySmartPreset(pr)}
                        className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-2 text-left transition last:odd:col-span-2 hover:border-zinc-500 hover:bg-zinc-900"
                      >
                        <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-100">
                          {pr.label}
                          {pr.badge && (
                            <span className="rounded bg-orange-600/25 px-1 py-px text-[9.5px] font-semibold uppercase tracking-wide text-orange-300">
                              {pr.badge}
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] text-zinc-500">{pr.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>
                </Group>

                <Group title="Judul" hint="Teks yang muncul di atas video." defaultOpen={true}>
                {/* Titles */}
                <div className="space-y-3">
                  <div>
                    <label htmlFor="clip-title" className="mb-1 block text-xs text-zinc-400">Judul klip</label>
                    <input
                      id="clip-title"
                      type="text"
                      value={draft.title}
                      onChange={(e) => updateDraft({ title: e.target.value })}
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-zinc-500"
                    />
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs text-zinc-400">Judul atas video</label>
                      <div className="flex gap-1 text-[11.5px]">
                        {[
                          { id: 'full', label: 'Selalu' },
                          { id: 'hook3s', label: '3 detik awal' },
                          { id: 'hidden', label: 'Sembunyi' },
                        ].map((tm) => (
                          <button
                            key={tm.id}
                            type="button"
                            onClick={() =>
                              updateEditConfig({
                                titleTiming: tm.id as EditConfig['titleTiming'],
                                titlePosition: tm.id === 'hidden' ? 'hidden' : 'auto',
                              })
                            }
                            className={`rounded px-1.5 py-0.5 transition ${
                              effectiveTitleTiming === tm.id
                                ? 'bg-zinc-800 text-white'
                                : 'text-zinc-500 hover:text-zinc-300'
                            }`}
                          >
                            {tm.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={draft.hook_text}
                      onChange={(e) => updateDraft({ hook_text: e.target.value })}
                      placeholder="Kosongkan atau pilih Off untuk tampilan podcast bersih..."
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white outline-none focus:border-zinc-500"
                    />
                  </div>
                </div>
                </Group>

                <Group title="Bingkai & kamera" hint="Ukuran video, bagian gambar yang ditampilkan, dan gerakan kamera." defaultOpen={true}>
                {/* Gerakan Kamera & Active-Speaker Tracking */}
                <div>
                  <label className="mb-2 block text-xs text-zinc-400">Gerakan kamera</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        updateEditConfig({ cameraStyle: 'auto_track' });
                        if (draft.crop_mode === 'fit' || draft.crop_mode === 'split' || draft.crop_mode === 'gaming_split') {
                          updateDraft({ crop_mode: 'center', enable_zoom: 0 });
                        } else {
                          updateDraft({ enable_zoom: 0 });
                        }
                      }}
                      className={`col-span-2 flex items-center justify-between gap-2 rounded-lg border p-2.5 text-left transition ${
                        editCfg.cameraStyle === 'auto_track'
                          ? 'border-orange-500 bg-orange-600/15 text-white'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold">
                          <Focus className="h-3.5 w-3.5 text-orange-400" />
                          Ikuti wajah pembicara otomatis
                        </div>
                        <div className="mt-0.5 text-[11.5px] text-zinc-400">
                          AI menggeser bingkai ke orang yang sedang bicara
                        </div>
                      </div>
                      {(editCfg.cameraKeyframes?.length || 0) > 0 && (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[12px] font-medium text-emerald-300">
                          {editCfg.cameraKeyframes?.length} shot
                        </span>
                      )}
                    </button>
                    {[
                      { id: 'static', label: 'Diam', sub: 'Tanpa gerakan' },
                      { id: 'auto_podcast', label: 'Ganti-ganti orang', sub: 'Pindah kiri–kanan' },
                      { id: 'punch_zoom', label: 'Zoom saat penting', sub: 'Mendekat sedikit' },
                      { id: 'ken_burns', label: 'Zoom pelan', sub: 'Mendekat perlahan' },
                    ].map((cam) => {
                      const activeCam = (editCfg.cameraStyle || 'static') === cam.id;
                      return (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => {
                            updateEditConfig({ cameraStyle: cam.id as EditConfig['cameraStyle'] });
                            updateDraft({ enable_zoom: cam.id === 'punch_zoom' ? 1 : 0 });
                          }}
                          className={`rounded-lg border p-2 text-left transition ${
                            activeCam
                              ? 'border-white bg-zinc-900 text-white'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                          }`}
                        >
                          <div className="text-xs font-medium">{cam.label}</div>
                          <div className="text-[11.5px] text-zinc-500">{cam.sub}</div>
                        </button>
                      );
                    })}
                  </div>

                  {editCfg.cameraStyle === 'auto_track' && (
                    <div className="mt-2 rounded-lg border border-orange-500/30 bg-zinc-950 p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium text-zinc-200">
                            {(editCfg.cameraKeyframes?.length || 0) > 0
                              ? `${editCfg.cameraKeyframes?.length} shot wajah sudah dilacak`
                              : 'Belum ada data pelacakan wajah'}
                          </div>
                          <div className="text-[11.5px] text-zinc-500">
                            {(editCfg.cameraKeyframes?.length || 0) > 0
                              ? 'Preview & Render MP4 otomatis mengikuti pembicara aktif.'
                              : 'Klik tombol di kanan untuk preview langsung (atau otomatis saat Render).'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={handleAutoTrackFaces}
                          disabled={trackingFace}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-orange-600 px-2.5 py-1.5 text-[12px] font-medium text-white transition hover:bg-orange-500 disabled:opacity-50"
                        >
                          {trackingFace ? <Loader2 className="h-3 w-3 animate-spin" /> : <Focus className="h-3 w-3" />}
                          {trackingFace
                            ? 'Melacak...'
                            : (editCfg.cameraKeyframes?.length || 0) > 0
                              ? 'Lacak Ulang'
                              : 'Lacak Wajah'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Aspect Ratio */}
                <div>
                  <label className="mb-2 block text-xs text-zinc-400">Ukuran video</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[
                      { id: '9:16', label: '9:16', sub: 'Vertikal' },
                      { id: '4:3', label: '4:3', sub: 'Streamer' },
                      { id: '16:9', label: '16:9', sub: 'Landscape' },
                      { id: '4:5', label: '4:5', sub: 'IG Feed' },
                      { id: '1:1', label: '1:1', sub: 'Persegi' },
                    ].map((ar) => (
                      <button
                        key={ar.id}
                        type="button"
                        onClick={() => updateDraft({ aspect_ratio: ar.id as Clip['aspect_ratio'] })}
                        className={`rounded-lg border p-2 text-left transition ${
                          draft.aspect_ratio === ar.id
                            ? 'border-white bg-zinc-900 text-white'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                        }`}
                      >
                        <div className="text-xs font-medium">{ar.label}</div>
                        <div className="text-[11.5px] text-zinc-500">{ar.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Layout Frame */}
                <div>
                  <label className="mb-2 block text-xs text-zinc-400">Bagian gambar yang ditampilkan</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'fit', label: 'Utuh + latar blur' },
                      { id: 'gaming_split', label: 'Facecam atas, game bawah' },
                      { id: 'center', label: 'Potong tengah' },
                      { id: 'split', label: '2 orang atas-bawah' },
                      { id: 'left', label: 'Potong kiri' },
                      { id: 'right', label: 'Potong kanan' },
                    ].map((cm) => (
                      <button
                        key={cm.id}
                        type="button"
                        onClick={() => {
                          updateDraft({ crop_mode: cm.id as Clip['crop_mode'] });
                          if (cm.id === 'left') updateEditConfig({ focalX: 0 });
                          else if (cm.id === 'center') updateEditConfig({ focalX: 50 });
                          else if (cm.id === 'right') updateEditConfig({ focalX: 100 });
                        }}
                        className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition ${
                          draft.crop_mode === cm.id
                            ? 'border-orange-500 bg-orange-600 text-white'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {cm.label}
                      </button>
                    ))}
                  </div>

                  {/* Geser Fokus Horizontal (Kiri <-> Kanan) untuk Crop 9:16 agar wajah speaker tepat di tengah! */}
                  {(draft.crop_mode === 'center' || draft.crop_mode === 'left' || draft.crop_mode === 'right') &&
                    draft.aspect_ratio !== '16:9' && (
                      <div className="mt-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                        <div className="mb-1 flex items-center justify-between text-[12px]">
                          <span className="text-zinc-400">
                            {autoTrackLive ? 'Posisi kamera (Auto-Track AI aktif)' : 'Geser fokus kamera (Kiri ↔ Kanan)'}
                          </span>
                          <span className="font-mono text-zinc-200">{Math.round(effectiveFocalX)}%</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.round(effectiveFocalX)}
                          onChange={(e) =>
                            updateEditConfig({
                              focalX: Number(e.target.value),
                              ...(editCfg.cameraStyle === 'auto_track' ? { cameraStyle: 'static' } : {}),
                            })
                          }
                          className="w-full accent-orange-500"
                        />
                        <div className="mt-0.5 flex justify-between text-[12px] text-zinc-500">
                          <span>Kiri (0%)</span>
                          <span>Tengah (50%)</span>
                          <span>Kanan (100%)</span>
                        </div>
                      </div>
                    )}

                  {/* Gaming Mode Facecam Box Controller */}
                  {draft.crop_mode === 'gaming_split' && (
                    <div className="mt-2.5 space-y-2.5 rounded-lg border border-orange-500/30 bg-zinc-950 p-3">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-orange-400">
                          <Gamepad2 className="h-3.5 w-3.5" />
                          Posisi Facecam di Video Asli
                        </span>
                        <span className="text-[11.5px] text-zinc-400">Cam {camRatioPct}%</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1 text-[11.5px]">
                        {[
                          { label: 'Kanan Bwh', box: { x: 0.72, y: 0.66, w: 0.26, h: 0.3 } },
                          { label: 'Kiri Bwh', box: { x: 0.02, y: 0.66, w: 0.26, h: 0.3 } },
                          { label: 'Kanan Atas', box: { x: 0.72, y: 0.04, w: 0.26, h: 0.3 } },
                          { label: 'Kiri Atas', box: { x: 0.02, y: 0.04, w: 0.26, h: 0.3 } },
                        ].map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => updateEditConfig({ facecamBox: { ...facecamBox, ...p.box } })}
                            className="rounded border border-zinc-800 bg-[#14161C] py-1 text-zinc-300 hover:border-orange-500/60 hover:text-white"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2 text-[11.5px] text-zinc-400">
                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span>X (Kiri-Kanan)</span>
                            <span>{Math.round(facecamBox.x * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={80}
                            value={Math.round(facecamBox.x * 100)}
                            onChange={(e) => updateEditConfig({ facecamBox: { ...facecamBox, x: Number(e.target.value) / 100 } })}
                            className="w-full accent-orange-500"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span>Y (Atas-Bawah)</span>
                            <span>{Math.round(facecamBox.y * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={80}
                            value={Math.round(facecamBox.y * 100)}
                            onChange={(e) => updateEditConfig({ facecamBox: { ...facecamBox, y: Number(e.target.value) / 100 } })}
                            className="w-full accent-orange-500"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span>Lebar Cam</span>
                            <span>{Math.round(facecamBox.w * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min={14}
                            max={60}
                            value={Math.round(facecamBox.w * 100)}
                            onChange={(e) => updateEditConfig({ facecamBox: { ...facecamBox, w: Number(e.target.value) / 100 } })}
                            className="w-full accent-orange-500"
                          />
                        </label>
                        <label className="space-y-1">
                          <div className="flex justify-between">
                            <span>Porsi Atas</span>
                            <span>{camRatioPct}%</span>
                          </div>
                          <input
                            type="range"
                            min={28}
                            max={48}
                            value={camRatioPct}
                            onChange={(e) =>
                              updateEditConfig({ facecamBox: { ...facecamBox, camRatio: Number(e.target.value) / 100 } })
                            }
                            className="w-full accent-orange-500"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
                </Group>

                <Group title="Tampilan subtitle" hint="Gaya huruf, warna sorotan, ukuran, dan posisi." defaultOpen={false}>
                {/* Subtitle Style + Color + Scale + Position */}
                <div className="space-y-3">
                  <div>
                    <label className="mb-2 block text-xs text-zinc-400">Gaya subtitle</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SUBTITLE_STYLE_OPTIONS.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => updateDraft({ subtitle_style: st.id })}
                          className={`flex items-center justify-between gap-1 rounded-lg border px-3 py-2 text-left text-xs font-medium transition last:odd:col-span-2 ${
                            draft.subtitle_style === st.id
                              ? 'border-white bg-zinc-900 text-white'
                              : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700'
                          }`}
                        >
                          {st.label}
                          {st.isNew && <span className="text-[9.5px] font-semibold uppercase text-orange-300">Baru</span>}
                        </button>
                      ))}
                    </div>
                    {(draft.subtitle_style === 'keyword' || draft.subtitle_style === 'bounce' || draft.subtitle_style === 'cinematic') && (
                      <p className="mt-2 text-[11.5px] leading-snug text-zinc-500">
                        Kata kunci dipilih otomatis. Mau pilih sendiri? Tulis <span className="font-mono text-zinc-300">*kata*</span> di
                        teks subtitle, misalnya <span className="font-mono text-zinc-300">kalau mau *berubah*</span>.
                      </p>
                    )}
                  </div>

                  {draft.subtitle_style !== 'none' && !['keyword', 'cinematic'].includes(draft.subtitle_style) && (
                    <div>
                      <span className="mb-1.5 block text-xs text-zinc-400">Font</span>
                      <div className="grid grid-cols-5 gap-1">
                        {FONT_OPTIONS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => updateEditConfig({ subFont: f.id })}
                            className={`rounded-md border py-1.5 text-[12px] transition ${
                              (editCfg.subFont || 'auto') === f.id
                                ? 'border-white bg-zinc-900 text-white'
                                : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                            }`}
                            style={{ fontFamily: f.id === 'auto' ? undefined : f.family }}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {draft.subtitle_style !== 'none' && (
                    <div className="space-y-2.5 rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[12px] text-zinc-400">Warna sorotan</span>
                        <div className="flex items-center gap-1.5">
                          {(Object.keys(HIGHLIGHT_HEX) as EditConfig['highlightColor'][]).map((col) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => updateEditConfig({ highlightColor: col })}
                              title={col}
                              className={`h-5 w-5 rounded-full border transition ${
                                editCfg.highlightColor === col ? 'scale-110 border-white ring-2 ring-white/30' : 'border-zinc-700'
                              }`}
                              style={{ backgroundColor: HIGHLIGHT_HEX[col] }}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <span className="mb-1 block text-[12px] text-zinc-500">Ukuran teks</span>
                          <div className="grid grid-cols-3 gap-1">
                            {[
                              { val: 0.85, label: 'S' },
                              { val: 1, label: 'M' },
                              { val: 1.2, label: 'L' },
                            ].map((s) => (
                              <button
                                key={s.label}
                                type="button"
                                onClick={() => updateEditConfig({ subScale: s.val })}
                                className={`rounded border py-1 font-mono text-[11.5px] transition ${
                                  Math.abs((editCfg.subScale || 1) - s.val) < 0.05
                                    ? 'border-white bg-zinc-800 text-white'
                                    : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                                }`}
                              >
                                {s.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div>
                          <span className="mb-1 block text-[12px] text-zinc-500">Posisi subtitle</span>
                          <div className="grid grid-cols-3 gap-1">
                            {[
                              { id: 'top', label: 'Atas' },
                              { id: 'middle', label: 'Tgh' },
                              { id: 'bottom', label: 'Bwh' },
                            ].map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => updateEditConfig({ subPosition: p.id as EditConfig['subPosition'] })}
                                className={`rounded border py-1 text-[11.5px] transition ${
                                  editCfg.subPosition === p.id
                                    ? 'border-white bg-zinc-800 text-white'
                                    : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                                }`}
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                </Group>

                <Group
                  title="Momen sorotan"
                  hint="Efek otomatis di kata-kata penting: zoom cepat, kartu kata kunci, dan hitam-putih sesaat."
                  defaultOpen={true}
                >
                  <div className="space-y-1.5">
                    {[
                      { key: 'emphasisZoom' as const, label: 'Zoom di kata kunci', sub: 'Punch-in singkat saat kata penting diucapkan' },
                      {
                        key: 'keywordCards' as const,
                        label: 'Kartu kata kunci',
                        sub: emphasisPreview.cardsAllowed
                          ? 'Latar polos + wajah dalam lingkaran + kata besar'
                          : 'Butuh bingkai tunggal & video tegak (bukan Split/Gaming)',
                      },
                      { key: 'bwMoments' as const, label: 'Hitam-putih sesaat', sub: 'Momen paling dramatis jadi B&W ±1,5 dtk' },
                    ].map((opt) => (
                      <label
                        key={opt.key}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                      >
                        <span>
                          <span className="block text-zinc-200">{opt.label}</span>
                          <span className="block text-[11.5px] text-zinc-500">{opt.sub}</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={Boolean(editCfg[opt.key])}
                          onChange={(e) => updateEditConfig({ [opt.key]: e.target.checked } as Partial<EditConfig>)}
                          className="h-4 w-4 shrink-0 accent-orange-500"
                        />
                      </label>
                    ))}
                  </div>

                  {(editCfg.emphasisZoom || editCfg.keywordCards || editCfg.bwMoments) && (
                    <div className="space-y-3 rounded-lg border border-zinc-800/90 bg-zinc-950/70 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] text-zinc-400">Seberapa sering</span>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { id: 'low', label: 'Jarang' },
                            { id: 'medium', label: 'Sedang' },
                            { id: 'high', label: 'Sering' },
                          ].map((lv) => (
                            <button
                              key={lv.id}
                              type="button"
                              onClick={() => updateEditConfig({ emphasisLevel: lv.id as EditConfig['emphasisLevel'] })}
                              className={`rounded border px-2 py-1 text-[11.5px] transition ${
                                (editCfg.emphasisLevel || 'medium') === lv.id
                                  ? 'border-white bg-zinc-800 text-white'
                                  : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                              }`}
                            >
                              {lv.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {editCfg.keywordCards && emphasisPreview.cardsAllowed && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] text-zinc-400">Warna kartu</span>
                          <div className="flex items-center gap-1">
                            {[
                              { id: 'light', label: 'Terang', cls: 'bg-[#F7F7F5] text-zinc-900' },
                              { id: 'dark', label: 'Gelap', cls: 'bg-[#101012] text-white' },
                            ].map((th) => (
                              <button
                                key={th.id}
                                type="button"
                                onClick={() => updateEditConfig({ cardTheme: th.id as EditConfig['cardTheme'] })}
                                className={`rounded border px-2 py-1 text-[11.5px] font-medium ${th.cls} ${
                                  (editCfg.cardTheme || 'light') === th.id ? 'border-orange-400 ring-1 ring-orange-400' : 'border-zinc-700'
                                }`}
                              >
                                {th.label}
                              </button>
                            ))}
                            <label className="ml-2 flex items-center gap-1 text-[11.5px] text-zinc-400">
                              <input
                                type="checkbox"
                                checked={editCfg.flashTransition !== false}
                                onChange={(e) => updateEditConfig({ flashTransition: e.target.checked })}
                                className="h-3.5 w-3.5 accent-orange-500"
                              />
                              Kilat
                            </label>
                          </div>
                        </div>
                      )}

                      <div>
                        <div className="mb-1.5 text-[12px] text-zinc-400">
                          {emphasisPreview.moments.length > 0
                            ? `${emphasisPreview.moments.length} momen terpilih. Klik untuk melihat.`
                            : draft.subtitles.length === 0
                              ? 'Butuh subtitle dulu: buat subtitle di tab Subtitle.'
                              : 'Belum ada kata yang cukup kuat. Tandai sendiri dengan *kata* di subtitle.'}
                        </div>
                        {emphasisPreview.moments.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {emphasisPreview.moments.map((m) => (
                              <button
                                key={`${m.t}_${m.word}`}
                                type="button"
                                onClick={() => seekTo(draft.start_sec + Math.max(0, m.t - 0.4) + (Number(editCfg.subOffsetSec) || 0))}
                                className="inline-flex items-center gap-1 rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11.5px] text-zinc-200 transition hover:border-zinc-500"
                                title={m.line}
                              >
                                <span className="font-mono text-[10.5px] text-zinc-500">{formatTimecode(m.t)}</span>
                                {m.word}
                                <span className="text-[10px] font-semibold text-orange-300">
                                  {m.card ? 'KARTU' : m.bw ? 'B&W' : m.zoom ? 'ZOOM' : ''}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </Group>

                <Group title="Warna, tempo & efek" hint="Filter warna, kecepatan, nama akun, dan efek tambahan." defaultOpen={false}>
                {/* Color Grading Preset */}
                <div>
                  <label className="mb-2 block text-xs text-zinc-400">Filter warna</label>
                  <div className="grid grid-cols-3 gap-1">
                    {COLOR_OPTIONS.map((cp) => (
                      <button
                        key={cp.id}
                        type="button"
                        onClick={() => updateEditConfig({ colorPreset: cp.id })}
                        className={`rounded-md border py-1.5 text-[12px] font-medium transition ${
                          editCfg.colorPreset === cp.id
                            ? 'border-white bg-zinc-900 text-white'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        {cp.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Playback Speed */}
                <div>
                  <label className="mb-2 block text-xs text-zinc-400">Kecepatan putar</label>
                  <div className="grid grid-cols-5 gap-1">
                    {[0.9, 1, 1.08, 1.15, 1.25].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => updateEditConfig({ speed: sp })}
                        className={`rounded-md border py-1.5 font-mono text-[12px] transition ${
                          Math.abs((editCfg.speed || 1) - sp) < 0.01
                            ? 'border-white bg-zinc-900 text-white'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-200'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                </div>

                {/* Creator Handle / Top CTA Header */}
                <div>
                  <label className="mb-1 block text-xs text-zinc-400">Nama akun kamu (tampil di video)</label>
                  <input
                    type="text"
                    value={editCfg.creatorHandle}
                    onChange={(e) => updateEditConfig({ creatorHandle: e.target.value })}
                    placeholder="Contoh: @namachannel atau WATCH FULL VIDEO @ CHANNEL"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                  />
                </div>

                {/* Efek Visual & Finishing Studio */}
                <div className="space-y-1.5">
                  <label className="mb-1 block text-xs text-zinc-400">Efek tambahan</label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Tepi gelap (vignette)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.vignette)}
                      onChange={(e) => updateEditConfig({ vignette: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Bar durasi di atas video</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.progressBar)}
                      onChange={(e) => updateEditConfig({ progressBar: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Butiran film (grain)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.grain)}
                      onChange={(e) => updateEditConfig({ grain: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Garis hitam ala film</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.letterbox)}
                      onChange={(e) => updateEditConfig({ letterbox: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Mirror / Flip horizontal</span>
                    <input
                      type="checkbox"
                      checked={editCfg.mirror}
                      onChange={(e) => updateEditConfig({ mirror: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Fade In / Fade Out halus</span>
                    <input
                      type="checkbox"
                      checked={editCfg.fadeInOut}
                      onChange={(e) => updateEditConfig({ fadeInOut: e.target.checked })}
                      className="h-4 w-4 accent-white"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <span className="text-zinc-300">Voice Boost (kompresor vokal)</span>
                    <input
                      type="checkbox"
                      checked={editCfg.voiceBoost}
                      onChange={(e) => updateEditConfig({ voiceBoost: e.target.checked })}
                      className="h-4 w-4 accent-orange-500"
                    />
                  </label>

                  {/* Magic Cut: Auto-Hapus Jeda Diam */}
                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                    <div>
                      <div className="flex items-center gap-1.5 text-zinc-200">
                        <Scissors className="h-3.5 w-3.5 text-orange-400" />
                        Magic Cut (Hapus Jeda Diam)
                      </div>
                      <div className="text-[11.5px] text-zinc-500">Buang jeda hening &gt;0.65d saat export MP4</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.removeSilence)}
                      onChange={(e) => updateEditConfig({ removeSilence: e.target.checked })}
                      className="h-4 w-4 accent-orange-500"
                    />
                  </label>

                  {/* Teaser Hook 3–5d di Awal */}
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                    <label className="flex cursor-pointer items-center justify-between text-xs">
                      <div>
                        <div className="font-medium text-zinc-200">Teaser Hook 3–5d di Depan</div>
                        <div className="text-[11.5px] text-zinc-500">Taruh cuplikan klimaks di detik 00:00</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(hookTeaser.enabled)}
                        onChange={(e) =>
                          updateEditConfig({
                            hookTeaser: {
                              ...hookTeaser,
                              enabled: e.target.checked,
                              startSec: Math.min(Math.max(0, clipDuration - 4), hookTeaser.startSec || Math.round(clipDuration * 0.55)),
                            },
                          })
                        }
                        className="h-4 w-4 accent-orange-500"
                      />
                    </label>
                    {hookTeaser.enabled && (
                      <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-zinc-800 pt-2.5 text-[11.5px]">
                        <div>
                          <span className="mb-1 block text-zinc-500">Ambil dari dtk</span>
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={Math.max(1, clipDuration - 2)}
                            value={hookTeaser.startSec}
                            onChange={(e) =>
                              updateEditConfig({ hookTeaser: { ...hookTeaser, startSec: Number(e.target.value) || 0 } })
                            }
                            className="w-full rounded border border-zinc-800 bg-[#14161C] px-2 py-1 text-white"
                          />
                        </div>
                        <div>
                          <span className="mb-1 block text-zinc-500">Durasi teaser</span>
                          <select
                            value={hookTeaser.durationSec}
                            onChange={(e) =>
                              updateEditConfig({ hookTeaser: { ...hookTeaser, durationSec: Number(e.target.value) || 3.5 } })
                            }
                            className="w-full rounded border border-zinc-800 bg-[#14161C] px-2 py-1 text-white"
                          >
                            <option value={3}>3.0 dtk</option>
                            <option value={3.5}>3.5 dtk</option>
                            <option value={4}>4.0 dtk</option>
                            <option value={5}>5.0 dtk</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                </Group>

                {/* Terapkan ke Semua Klip + Brand Kit Tersimpan */}
                <div className="space-y-2.5 border-t border-zinc-800 pt-4">
                  <button
                    type="button"
                    onClick={handleApplyStyleToAll}
                    disabled={applyingAllStyle || clips.length <= 1}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-orange-500/40 bg-orange-600/15 py-2 text-xs font-medium text-orange-300 transition hover:bg-orange-600/25 disabled:opacity-40"
                  >
                    {applyingAllStyle ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Layers className="h-3.5 w-3.5" />}
                    Pakai pengaturan ini di semua klip ({clips.length})
                  </button>

                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-zinc-300">
                      <Bookmark className="h-3.5 w-3.5 text-orange-400" />
                      Brand Kit Tersimpan
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={brandKitName}
                        onChange={(e) => setBrandKitName(e.target.value)}
                        placeholder="Nama template channel..."
                        className="flex-1 rounded border border-zinc-800 bg-[#14161C] px-2.5 py-1.5 text-[12px] text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                      />
                      <button
                        type="button"
                        onClick={handleSaveBrandKit}
                        disabled={savingBrandKit || !brandKitName.trim()}
                        className="rounded bg-zinc-800 px-2.5 py-1.5 text-[12px] font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
                      >
                        Simpan
                      </button>
                    </div>
                    {(user?.brand_kits || []).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(user?.brand_kits || []).map((kit) => (
                          <div
                            key={kit.id}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#14161C] px-2 py-1 text-[12px] text-zinc-300"
                          >
                            <button
                              type="button"
                              onClick={() => handleApplyBrandKit(kit)}
                              className="hover:text-orange-400"
                            >
                              {kit.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBrandKit(kit.id)}
                              className="text-zinc-600 hover:text-rose-400"
                              title="Hapus"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}

            {inspectorTab === 'subtitles' && draft && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11.5px] text-zinc-500">0.0 – {clipDuration.toFixed(1)} dtk</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {project.transcript && project.transcript.length > 0 && (
                      <button
                        type="button"
                        onClick={resliceSubtitlesFromTranscript}
                        className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[12px] font-medium text-zinc-300 hover:border-zinc-600 hover:text-white"
                      >
                        Dari Transkrip
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePolishSubtitles}
                      disabled={polishingSubs || draft.subtitles.length === 0}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[12px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      {polishingSubs && <Loader2 className="h-3 w-3 animate-spin" />}
                      Rapikan AI
                    </button>
                    <button
                      type="button"
                      onClick={addSubtitleLine}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[12px] font-medium text-zinc-950 hover:bg-zinc-200"
                    >
                      <Plus className="h-3 w-3" />
                      Baris
                    </button>
                  </div>
                </div>

                {/* Groq Whisper STT + Karaoke + Auto-Translate */}
                <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleWhisperTranscribe}
                      disabled={whispering}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-orange-600 px-2.5 py-1.5 text-[12px] font-medium text-white transition hover:bg-orange-500 disabled:opacity-50"
                    >
                      {whispering ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mic className="h-3 w-3" />}
                      Transkrip Audio AI
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTranslateSubtitles('en')}
                      disabled={translating || draft.subtitles.length === 0}
                      title="Terjemahkan subtitle ke Bahasa Inggris"
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#14161C] px-2 py-1.5 text-[12px] font-medium text-zinc-300 hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    >
                      <Globe className="h-3 w-3" />
                      → EN
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTranslateSubtitles('id')}
                      disabled={translating || draft.subtitles.length === 0}
                      title="Terjemahkan subtitle ke Bahasa Indonesia"
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-[#14161C] px-2 py-1.5 text-[12px] font-medium text-zinc-300 hover:border-zinc-600 hover:text-white disabled:opacity-40"
                    >
                      → ID
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center justify-between pt-1 text-[12px]">
                    <span className="text-zinc-300">Animasi Karaoke per Kata (menyala ikut suara)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(editCfg.karaokeMode)}
                      onChange={(e) => updateEditConfig({ karaokeMode: e.target.checked })}
                      className="h-3.5 w-3.5 accent-orange-500"
                    />
                  </label>
                </div>

                {/* Sinkronisasi Timing Subtitle (Atasi delay ±0.05d real-time saat preview!) */}
                <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-zinc-300">Sinkronisasi timing subtitle</span>
                    <span className="font-mono text-orange-400">
                      {(editCfg.subOffsetSec || 0) > 0 ? '+' : ''}
                      {(editCfg.subOffsetSec || 0).toFixed(2)} dtk
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-2.5}
                    max={2.5}
                    step={0.05}
                    value={editCfg.subOffsetSec || 0}
                    onChange={(e) => updateEditConfig({ subOffsetSec: Math.round(Number(e.target.value) * 100) / 100 })}
                    className="w-full accent-orange-500"
                  />
                  <div className="flex items-center justify-between text-[12px] text-zinc-500">
                    <span>← Teks telat? Geser kiri (-)</span>
                    <span>Teks terlalu cepat? Kanan (+) →</span>
                  </div>
                  <div className="grid grid-cols-5 gap-1 font-mono text-[11.5px]">
                    {[
                      { label: '-0.5d', delta: -0.5 },
                      { label: '-0.1d', delta: -0.1 },
                      { label: 'Reset', delta: null },
                      { label: '+0.1d', delta: 0.1 },
                      { label: '+0.5d', delta: 0.5 },
                    ].map((btn) => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => {
                          if (btn.delta === null) {
                            updateEditConfig({ subOffsetSec: 0 });
                          } else {
                            const next = Math.max(-5, Math.min(5, Math.round(((editCfg.subOffsetSec || 0) + btn.delta) * 100) / 100));
                            updateEditConfig({ subOffsetSec: next });
                          }
                        }}
                        className="rounded border border-zinc-800 bg-[#14161C] py-1 text-zinc-300 transition hover:border-zinc-600 hover:text-white"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>

                {draft.subtitles.length > 0 && (
                  <p className="text-[12px] leading-snug text-zinc-500">
                    Klik teks di pratinjau untuk langsung memperbaikinya. Tombol <span className="text-zinc-300">Buang</span>{' '}
                    memotong bagian video saat kalimat itu diucapkan, misalnya “eee” atau salah ucap.
                  </p>
                )}
                {cutRanges.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[12px] text-rose-200">
                    <span>
                      {cutRanges.length} bagian dibuang ({cutTotalSec.toFixed(1)} dtk). Durasi akhir ±{Math.max(0, clipDuration - cutTotalSec).toFixed(1)} dtk.
                    </span>
                    <button type="button" onClick={() => updateEditConfig({ cutRanges: [] })} className="shrink-0 font-medium underline hover:text-white">
                      Kembalikan semua
                    </button>
                  </div>
                )}
                {draft.subtitles.length === 0 ? (
                  <div className="space-y-2.5 rounded-lg border border-dashed border-zinc-800 p-5 text-center text-xs text-zinc-400">
                    <p>Video ini belum memiliki subtitle (atau YouTube menonaktifkan auto-caption).</p>
                    <button
                      type="button"
                      onClick={handleWhisperTranscribe}
                      disabled={whispering}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-orange-500 disabled:opacity-50"
                    >
                      {whispering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mic className="h-3.5 w-3.5" />}
                      {whispering ? 'Mentranskrip Audio...' : 'Buat Subtitle Otomatis dari Audio'}
                    </button>
                  </div>
                ) : (
                  draft.subtitles.map((line, idx) => {
                    const cut = isLineCut(line);
                    return (
                    <div
                      key={line.id || idx}
                      className={`rounded-lg border p-2.5 ${
                        cut
                          ? 'border-rose-500/30 bg-rose-500/5'
                          : idx === activeSubIndex
                            ? 'border-zinc-600 bg-zinc-950'
                            : 'border-zinc-800 bg-zinc-950'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1 font-mono text-[12px]">
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            value={line.start}
                            onChange={(e) => updateSubtitleLine(idx, { start: Number(e.target.value) || 0 })}
                            className="w-16 rounded border border-zinc-800 bg-[#14161C] px-2 py-1 text-white"
                          />
                          <span className="text-zinc-600">→</span>
                          <input
                            type="number"
                            step="0.1"
                            min={0}
                            value={line.end}
                            onChange={(e) => updateSubtitleLine(idx, { end: Number(e.target.value) || 0 })}
                            className="w-16 rounded border border-zinc-800 bg-[#14161C] px-2 py-1 text-white"
                          />
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => seekTo(draft.start_sec + line.start)}
                            className="rounded p-1 text-zinc-500 hover:text-white"
                          >
                            <Play className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleCutForLine(line)}
                            title={cut ? 'Kembalikan bagian ini ke video' : 'Buang bagian video saat kalimat ini diucapkan'}
                            className={`inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11.5px] ${
                              cut ? 'text-rose-300 hover:text-white' : 'text-zinc-500 hover:text-rose-300'
                            }`}
                          >
                            <Scissors className="h-3 w-3" />
                            {cut ? 'Kembalikan' : 'Buang'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSubtitleLine(idx)}
                            title="Hapus teks subtitle ini (videonya tetap)"
                            className="rounded p-1 text-zinc-600 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <textarea
                        ref={(el) => {
                          subLineRefs.current[idx] = el;
                        }}
                        rows={2}
                        value={line.text}
                        onChange={(e) => updateSubtitleLine(idx, { text: e.target.value })}
                        className={`w-full rounded border border-zinc-800 bg-[#14161C] px-2.5 py-1.5 text-xs outline-none focus:border-zinc-500 ${
                          cut ? 'text-zinc-500 line-through' : 'text-white'
                        }`}
                      />
                    </div>
                    );
                  })
                )}
              </div>
            )}

            {inspectorTab === 'transcript' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={transcriptQuery}
                    onChange={(e) => {
                      setTranscriptQuery(e.target.value);
                      setTranscriptLimit(100);
                    }}
                    placeholder="Cari kata di seluruh transkrip..."
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-8 pr-3 text-xs text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                  />
                </div>

                {(!project.transcript || project.transcript.length === 0) ? (
                  <div className="rounded-lg border border-dashed border-zinc-800 p-6 text-center">
                    <p className="text-xs text-zinc-400">Transkrip penuh belum tersimpan untuk proyek ini.</p>
                    {project.source_type === 'youtube' && (
                      <button
                        type="button"
                        onClick={handleFetchTranscript}
                        disabled={fetchingTranscript}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
                      >
                        {fetchingTranscript && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        Muat Transkrip YouTube
                      </button>
                    )}
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between font-mono text-[11.5px] text-zinc-500">
                      <span>{filteredTranscript.length} baris ditemukan</span>
                      <span>Klik + Klip untuk potong 30d</span>
                    </div>

                    <div className="space-y-1.5">
                      {filteredTranscript.slice(0, transcriptLimit).map((cue, idx) => (
                        <div
                          key={`${cue.start}_${idx}`}
                          className="group flex items-start gap-2 rounded-lg border border-zinc-800/80 bg-zinc-950/70 p-2.5 transition hover:border-zinc-700"
                        >
                          <button
                            type="button"
                            onClick={() => seekTo(cue.start)}
                            className="shrink-0 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[11.5px] text-zinc-400 hover:bg-zinc-800 hover:text-white"
                          >
                            {formatTimecode(cue.start)}
                          </button>
                          <p
                            onClick={() => seekTo(cue.start)}
                            className="flex-1 cursor-pointer text-xs leading-relaxed text-zinc-300"
                          >
                            {cue.text}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              handleAddManualClip(
                                Math.max(0, cue.start - 2),
                                cue.text.slice(0, 42) + (cue.text.length > 42 ? '...' : '')
                              )
                            }
                            className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11.5px] font-medium text-zinc-300 opacity-80 transition hover:border-white hover:bg-white hover:text-zinc-950 group-hover:opacity-100"
                          >
                            + Klip
                          </button>
                        </div>
                      ))}
                    </div>

                    {filteredTranscript.length > transcriptLimit && (
                      <button
                        type="button"
                        onClick={() => setTranscriptLimit((n) => n + 150)}
                        className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-xs text-zinc-400 hover:text-white"
                      >
                        Tampilkan lebih banyak ({filteredTranscript.length - transcriptLimit} lagi)
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {inspectorTab === 'publish' && draft && (
              <div className="space-y-4">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-200">Caption TikTok / Reels / Shorts</span>
                    <button
                      type="button"
                      onClick={handleGenerateCaption}
                      disabled={generatingCaption}
                      className="inline-flex items-center gap-1 rounded-md bg-white px-2.5 py-1 text-[12px] font-medium text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
                    >
                      {generatingCaption && <Loader2 className="h-3 w-3 animate-spin" />}
                      Generate AI
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={draft.social_caption || ''}
                    onChange={(e) => updateDraft({ social_caption: e.target.value })}
                    placeholder="Klik Generate AI untuk membuat caption & hashtag otomatis dari isi klip..."
                    className="mt-2.5 w-full rounded-lg border border-zinc-800 bg-[#14161C] p-2.5 text-xs leading-relaxed text-zinc-200 placeholder-zinc-600 outline-none focus:border-zinc-500"
                  />
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11.5px] text-zinc-500">
                      {(draft.social_caption || '').length} karakter
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyCaption}
                      disabled={!draft.social_caption}
                      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-[12px] font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      {copiedCaption ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedCaption ? 'Tersalin' : 'Salin Caption'}
                    </button>
                  </div>
                </div>

                {/* Paket siap posting per platform */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-zinc-200">Siap tempel per platform</span>
                    <div className="inline-flex overflow-hidden rounded-md border border-zinc-800 text-[12px]" role="tablist">
                      {(
                        [
                          ['tiktok', 'TikTok'],
                          ['reels', 'Reels'],
                          ['shorts', 'Shorts'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          role="tab"
                          aria-selected={captionPlatform === id}
                          onClick={() => setCaptionPlatform(id)}
                          className={`px-2.5 py-1 ${captionPlatform === id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-zinc-200'}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-md border border-zinc-800 bg-[#14161C] p-2.5 font-sans text-[12px] leading-relaxed text-zinc-300">
                    {buildPlatformCaption(captionPlatform) || 'Isi caption di atas atau judul klip dulu.'}
                  </pre>
                  <div className="flex items-center justify-between gap-2 text-[11.5px] text-zinc-500">
                    <span>
                      {captionPlatform === 'shorts'
                        ? 'Baris pertama jadi judul Shorts (maks 100 karakter).'
                        : captionPlatform === 'reels'
                          ? 'Instagram membatasi 2.200 karakter.'
                          : 'Disusun dari caption & hashtag klip ini.'}
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyPlatformCaption}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1 text-[12px] font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      {copiedPlatform ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedPlatform ? 'Tersalin' : 'Salin'}
                    </button>
                  </div>
                </div>

                {/* Metadata MP4 Custom (Author & Copyright) */}
                <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                  <div className="text-xs font-medium text-zinc-200">Metadata MP4 (Author &amp; Copyright)</div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={editCfg.metaAuthor || ''}
                      onChange={(e) => updateEditConfig({ metaAuthor: e.target.value })}
                      placeholder="Author (mis. @namamu)"
                      className="rounded-md border border-zinc-800 bg-[#14161C] px-2.5 py-1.5 text-[12px] text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                    />
                    <input
                      type="text"
                      value={editCfg.metaCopyright || ''}
                      onChange={(e) => updateEditConfig({ metaCopyright: e.target.value })}
                      placeholder="Copyright (opsional)"
                      className="rounded-md border border-zinc-800 bg-[#14161C] px-2.5 py-1.5 text-[12px] text-white placeholder-zinc-600 outline-none focus:border-zinc-500"
                    />
                  </div>
                </div>

                {compiledUrl && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-orange-500/40 bg-orange-600/15 p-3">
                    <div>
                      <div className="text-xs font-semibold text-orange-300">Video Kompilasi Siap!</div>
                      <div className="text-[12px] text-zinc-400">Gabungan klip hasil render dalam 1 file MP4.</div>
                    </div>
                    <a
                      href={compiledUrl}
                      download="cobaklip-kompilasi.mp4"
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Unduh
                    </a>
                  </div>
                )}

                <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3.5">
                  <div className="text-xs font-medium text-zinc-200">Ekspor & Aset Klip</div>
                  <p className="text-[12px] leading-relaxed text-zinc-500">
                    Unduh video MP4 jadi (dengan subtitle & color grading terpasang) atau file .SRT terpisah untuk diimpor ke CapCut / Premiere.
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {draft.status === 'rendered' && draft.output_url ? (
                      <a
                        href={`/api/clips/${draft.id}/download`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh MP4
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={handleRender}
                        disabled={rendering}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white py-2 text-xs font-medium text-zinc-950 hover:bg-zinc-200 disabled:opacity-50"
                      >
                        <Film className="h-3.5 w-3.5" />
                        Ekspor MP4
                      </button>
                    )}
                    <a
                      href={`/api/clips/${draft.id}/srt`}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Unduh .SRT
                    </a>
                    <button
                      type="button"
                      onClick={handleQuickPreview}
                      disabled={makingPreview}
                      title="Render 5 detik dari posisi pemutar, resolusi rendah, tanpa memakai kredit"
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {makingPreview ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                      {makingPreview ? 'Membuat…' : 'Cek 5 detik'}
                    </button>
                    <button
                      type="button"
                      onClick={handleMakeCover}
                      disabled={makingCover || draft.status !== 'rendered'}
                      title={draft.status === 'rendered' ? 'Ambil gambar cover dari video hasil render' : 'Ekspor MP4 dulu untuk membuat cover'}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                    >
                      {makingCover ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImageDown className="h-3.5 w-3.5" />}
                      Cover
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadZip}
                    disabled={zipping || clips.filter((c) => c.status === 'rendered').length === 0}
                    className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                  >
                    {zipping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                    Unduh semua klip jadi (.zip, {clips.filter((c) => c.status === 'rendered').length} klip + SRT + caption)
                  </button>
                  {quickPreview && quickPreview.clipId === draft.id && (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center justify-between text-[11.5px] text-zinc-500">
                        <span>Pratinjau render mulai detik {quickPreview.offsetSec.toFixed(1)} (resolusi rendah)</span>
                        <button type="button" onClick={() => setQuickPreview(null)} className="hover:text-zinc-200">
                          Tutup
                        </button>
                      </div>
                      <video src={quickPreview.url} controls autoPlay loop playsInline className="mx-auto max-h-72 rounded-md bg-black" />
                    </div>
                  )}
                  {coverUrl && coverUrl.clipId === draft.id && (
                    <div className="flex items-center gap-3 pt-1">
                      <img src={coverUrl.preview} alt="Cover klip" className="h-24 w-auto rounded-md border border-zinc-800 object-cover" />
                      <a
                        href={coverUrl.download}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-medium text-zinc-950 hover:bg-zinc-200"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh cover
                      </a>
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-zinc-800/70 bg-zinc-950/50 p-3 text-[11.5px] text-zinc-500">
                  Pintasan: Spasi putar/jeda, ← → geser 1 detik, [ dan ] titik awal/akhir, Ctrl+Z urungkan, Ctrl+Shift+Z ulangi, Ctrl+S simpan. Perubahan juga tersimpan otomatis.
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Bar aksi bawah untuk HP: ekspor & unduh selalu terjangkau jempol */}
      {draft && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-2 border-t border-zinc-800 bg-[#121419]/95 px-3 py-2.5 backdrop-blur lg:hidden">
          <div className="min-w-0 flex-1 text-[12px] text-zinc-400">
            <div className="truncate text-zinc-200">{draft.title}</div>
            <div className="truncate">
              {draft.status === 'rendering' || rendering
                ? renderTicks[draft.id]?.label || 'Merender…'
                : saving
                  ? 'Menyimpan…'
                  : dirty
                    ? 'Belum tersimpan'
                    : `${effectiveDuration.toFixed(1)} dtk, tersimpan`}
            </div>
          </div>
          {draft.status === 'rendered' && draft.output_url && (
            <a
              href={`/api/clips/${draft.id}/download`}
              className="inline-flex h-11 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 text-[13px] font-medium text-white"
            >
              <Download className="h-4 w-4" />
              Unduh
            </a>
          )}
          <button
            type="button"
            onClick={handleRender}
            disabled={rendering || draft.status === 'rendering'}
            className="inline-flex h-11 items-center gap-1.5 rounded-lg bg-orange-600 px-4 text-[13px] font-semibold text-white disabled:opacity-60"
          >
            {rendering || draft.status === 'rendering' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Film className="h-4 w-4" />}
            {draft.status === 'rendered' ? 'Ekspor ulang' : 'Ekspor MP4'}
          </button>
        </div>
      )}
    </div>
  );
}
