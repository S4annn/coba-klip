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
  ai_provider?: 'gemini' | 'openai';
  has_ai_key?: boolean;
  ai_key_masked?: string;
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

export interface SubtitleLine {
  id: string;
  start: number;
  end: number;
  text: string;
}

export interface EditConfig {
  colorPreset: 'natural' | 'vivid' | 'cinema' | 'crisp' | 'bw';
  speed: number;
  subScale: number;
  subPosition: 'top' | 'middle' | 'bottom';
  subOffsetSec?: number;
  highlightColor: 'yellow' | 'white' | 'green' | 'red' | 'cyan';
  titlePosition: 'auto' | 'near' | 'hidden';
  titleTiming?: 'full' | 'hook3s' | 'hidden';
  cameraStyle?: 'static' | 'auto_podcast' | 'punch_zoom' | 'ken_burns';
  vignette?: boolean;
  progressBar?: boolean;
  letterbox?: boolean;
  creatorHandle: string;
  mirror: boolean;
  fadeInOut: boolean;
  voiceBoost: boolean;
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
  crop_mode: 'center' | 'left' | 'right' | 'fit' | 'split';
  subtitle_style: 'podcast' | 'podcast_clean' | 'pov' | 'hormozi' | 'neon' | 'minimal' | 'none';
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
  status: 'paid' | 'pending';
  created_at: string;
}
