export interface RenderedVideoItem {
  id: string;
  kind: 'clip' | 'compilation';
  project_id: string;
  project_title: string;
  title: string;
  aspect_ratio: string;
  clip_count?: number;
  duration_sec: number;
  file_size_bytes: number;
  output_url: string;
  download_url: string;
  thumbnail_url?: string | null;
  created_at: string;
}

export interface Plan {
  id: string;
  name: string;
  badge: string;
  description: string;
  monthlyPrice: number;
  yearlyPrice: number;
  creditsMinutes: number;
  maxProjects: number;
  maxResolution: string;
  watermark: boolean;
  popular?: boolean;
  features: string[];
}

export interface User {
  id: string;
  name: string;
  email: string;
  plan: string;
  billing_cycle: 'monthly' | 'yearly';
  credits_minutes: number;
  credits_used: number;
  credits_remaining: number;
  avatar_color: string;
  ai_provider?: 'gemini' | 'openai' | 'groq' | 'openrouter';
  has_ai_key?: boolean;
  ai_key_masked?: string;
  has_groq_key?: boolean;
  groq_key_masked?: string;
  has_yt_cookies?: boolean;
  brand_kits?: BrandKit[];
  created_at: string;
  planDetails: Plan;
  stats: {
    projectCount: number;
    clipCount: number;
    renderedCount: number;
  };
}

export interface TranscriptCue {
  start: number;
  end: number;
  text: string;
  words?: SubtitleWord[];
  hasReaction?: boolean;
}

export interface ContentAnalysis {
  creator_name?: string;
  creator_style?: string;
  content_type?: string;
  video_summary?: string;
  clip_strategy?: string;
  engine?: string;
  ai_error?: string | null;
}

export interface Project {
  id: string;
  user_id: string;
  title: string;
  channel_name?: string;
  analysis?: ContentAnalysis | null;
  source_type: 'upload' | 'youtube';
  source_url?: string | null;
  youtube_id?: string | null;
  video_filename: string;
  thumbnail_filename?: string | null;
  video_url?: string | null;
  thumbnail_url?: string | null;
  duration_sec: number;
  width: number;
  height: number;
  file_size_bytes: number;
  status: 'ready' | 'processing' | 'failed';
  clip_count?: number;
  rendered_count?: number;
  transcript?: TranscriptCue[];
  created_at: string;
}

export interface SubtitleWord {
  word: string;
  start: number;
  end: number;
}

export interface SubtitleLine {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: SubtitleWord[];
}

export interface FacecamBox {
  x: number; // 0..1 dari lebar 16:9
  y: number; // 0..1 dari tinggi 16:9
  w: number; // 0.12..0.7
  h: number; // 0.15..0.8
  camRatio?: number; // 0.30..0.48 proporsi tinggi layar 9:16 untuk facecam
}

export interface HookTeaser {
  enabled: boolean;
  startSec: number; // relatif terhadap awal klip (0..durasi)
  durationSec: number; // 3..5 detik
  label?: string;
}

export interface CameraKeyframe {
  start: number;
  end: number;
  faceX: number; // 14..86 (% horizontal posisi wajah di frame asli 16:9)
  isCut?: boolean;
  speaker?: string;
}

export interface EditConfig {
  colorPreset: 'natural' | 'vivid' | 'cinema' | 'crisp' | 'bw' | 'teal' | 'moody' | 'warm' | 'film';
  speed: number;
  subScale: number;
  subPosition: 'top' | 'middle' | 'bottom';
  subOffsetSec?: number;
  highlightColor: 'yellow' | 'white' | 'green' | 'red' | 'cyan';
  karaokeMode?: boolean;
  autoEmoji?: boolean;
  titlePosition: 'auto' | 'near' | 'hidden';
  titleTiming?: 'full' | 'hook3s' | 'hidden';
  cameraStyle?: 'static' | 'auto_track' | 'auto_podcast' | 'punch_zoom' | 'ken_burns';
  focalX?: number; // 0..100 (% horizontal pan untuk Crop 9:16: 0=kiri, 50=tengah, 100=kanan)
  cameraKeyframes?: CameraKeyframe[];
  facecamBox?: FacecamBox;
  hookTeaser?: HookTeaser;
  removeSilence?: boolean;
  /** Subtitle sudah diedit/terjemahkan pengguna: render tidak menimpanya dengan transkrip ulang */
  subsEdited?: boolean;
  /** Rentang klip dilebarkan melewati subtitle hasil dengar audio: perlu transkrip ulang saat render */
  subsStale?: boolean;
  /** Bagian yang dibuang pengguna lewat transkrip (detik relatif terhadap awal klip) */
  cutRanges?: { start: number; end: number }[];
  vignette?: boolean;
  progressBar?: boolean;
  letterbox?: boolean;
  creatorHandle: string;
  metaAuthor?: string;
  metaCopyright?: string;
  mirror: boolean;
  fadeInOut: boolean;
  voiceBoost: boolean;
  /** Font subtitle: auto = bawaan gaya */
  subFont?: 'auto' | 'poppins' | 'anton' | 'bebas' | 'classic';
  /** Momen Sorotan: zoom cepat saat kata kunci diucapkan */
  emphasisZoom?: boolean;
  /** Momen Sorotan: kartu kata kunci (latar polos + wajah dalam lingkaran + kata besar) */
  keywordCards?: boolean;
  /** Momen Sorotan: hitam-putih sesaat */
  bwMoments?: boolean;
  /** Kilat putih saat masuk/keluar kartu */
  flashTransition?: boolean;
  emphasisLevel?: 'low' | 'medium' | 'high';
  cardTheme?: 'light' | 'dark';
  /** Butiran film */
  grain?: boolean;
}

export interface BrandKit {
  id: string;
  name: string;
  aspect_ratio: Clip['aspect_ratio'];
  crop_mode: Clip['crop_mode'];
  subtitle_style: Clip['subtitle_style'];
  edit_config: Partial<EditConfig>;
}

export interface ScoreBreakdown {
  hook: number;
  retention: number;
  shareability: number;
}

export interface Clip {
  id: string;
  project_id: string;
  user_id: string;
  title: string;
  hook_text: string;
  category?: string;
  enable_zoom?: number;
  start_sec: number;
  end_sec: number;
  aspect_ratio: '9:16' | '1:1' | '4:5' | '4:3' | '16:9';
  crop_mode: 'center' | 'left' | 'right' | 'fit' | 'split' | 'gaming_split';
  subtitle_style:
    | 'podcast'
    | 'podcast_clean'
    | 'pov'
    | 'hormozi'
    | 'neon'
    | 'minimal'
    | 'keyword'
    | 'bounce'
    | 'cinematic'
    | 'none';
  subtitles: SubtitleLine[];
  edit_config?: EditConfig;
  score_breakdown?: ScoreBreakdown;
  social_caption?: string;
  viral_score: number;
  viral_reason: string;
  output_filename?: string | null;
  output_url?: string | null;
  status: 'draft' | 'rendering' | 'rendered' | 'failed';
  error_message?: string | null;
  created_at: string;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  user_id: string;
  plan_id: string;
  plan_name: string;
  billing_cycle: 'monthly' | 'yearly';
  subtotal_idr: number;
  discount_idr: number;
  promo_code?: string | null;
  total_idr: number;
  payment_method: string;
  status: 'paid' | 'pending' | 'expired' | 'failed' | 'refunded';
  created_at: string;
}
