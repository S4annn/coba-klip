import { useEffect, useRef } from 'react';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYoutubeApi(): Promise<void> {
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise((resolve) => {
    const existing = document.getElementById('yt-iframe-api');
    if (!existing) {
      const tag = document.createElement('script');
      tag.id = 'yt-iframe-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(tag);
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (prev) prev();
      resolve();
    };
  });
  return ytApiPromise;
}

interface Props {
  videoId: string;
  startSec: number;
  endSec: number;
  playing: boolean;
  muted: boolean;
  speed?: number;
  filterCss?: string;
  mirror?: boolean;
  focalX?: number;
  smoothPan?: boolean;
  seekTrigger: { sec: number; nonce: number } | null;
  aspectRatio: '9:16' | '1:1' | '4:5' | '4:3' | '16:9';
  cropMode: 'center' | 'left' | 'right' | 'fit' | 'split' | 'gaming_split';
  onTimeUpdate: (sec: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
  onDurationDetected?: (sec: number) => void;
  onTogglePlay?: () => void;
}

export function YoutubePreviewPlayer({
  videoId,
  startSec,
  endSec,
  playing,
  muted,
  speed = 1,
  filterCss,
  mirror = false,
  focalX,
  smoothPan = true,
  seekTrigger,
  aspectRatio,
  cropMode,
  onTimeUpdate,
  onPlayStateChange,
  onDurationDetected,
  onTogglePlay,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const readyRef = useRef(false);
  const boundsRef = useRef({ startSec, endSec });
  boundsRef.current = { startSec, endSec };
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const onTimeUpdateRef = useRef(onTimeUpdate);
  onTimeUpdateRef.current = onTimeUpdate;
  const onPlayStateRef = useRef(onPlayStateChange);
  onPlayStateRef.current = onPlayStateChange;
  const onDurationRef = useRef(onDurationDetected);
  onDurationRef.current = onDurationDetected;

  // High-precision clock interpolation: YouTube IFrame API getCurrentTime() hanya update ~3x/detik (staircase lag ~300ms).
  // Dengan anchor + extrapolasi requestAnimationFrame (~30fps), subtitle & karaoke bergerak real-time tanpa delay!
  const clockRef = useRef({
    anchorYtTime: startSec,
    anchorPerfMs: 0,
    lastRawYtTime: -1,
    lastEmitMs: 0,
    isPlaying: false,
  });

  useEffect(() => {
    let disposed = false;
    let rafId: number | null = null;

    const tick = (nowMs: number) => {
      if (disposed) return;
      const p = playerRef.current;
      if (readyRef.current && p?.getCurrentTime) {
        const rawT = Number(p.getCurrentTime()) || 0;
        const state = p.getPlayerState?.();
        const isPlay = state === 1;
        const clk = clockRef.current;

        if (!isPlay) {
          clk.isPlaying = false;
          clk.anchorYtTime = rawT;
          clk.anchorPerfMs = nowMs;
          clk.lastRawYtTime = rawT;
          if (nowMs - clk.lastEmitMs >= 80) {
            clk.lastEmitMs = nowMs;
            onTimeUpdateRef.current(rawT);
          }
        } else {
          // Re-anchor tepat saat YouTube iframe mengirim timestamp baru atau baru mulai play
          if (!clk.isPlaying || Math.abs(rawT - clk.lastRawYtTime) > 0.001) {
            clk.isPlaying = true;
            clk.lastRawYtTime = rawT;
            clk.anchorYtTime = rawT;
            clk.anchorPerfMs = nowMs;
          }
          const elapsedSec = Math.max(0, (nowMs - clk.anchorPerfMs) / 1000) * (speedRef.current || 1);
          const smoothT = clk.anchorYtTime + Math.min(0.55, elapsedSec);

          if (nowMs - clk.lastEmitMs >= 33) {
            clk.lastEmitMs = nowMs;
            onTimeUpdateRef.current(smoothT);
          }
          if (smoothT >= boundsRef.current.endSec) {
            p.seekTo(boundsRef.current.startSec, true);
            clk.anchorYtTime = boundsRef.current.startSec;
            clk.lastRawYtTime = boundsRef.current.startSec;
            clk.anchorPerfMs = nowMs;
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    loadYoutubeApi().then(() => {
      if (disposed || !containerRef.current) return;
      containerRef.current.innerHTML = '';
      const hostEl = document.createElement('div');
      containerRef.current.appendChild(hostEl);

      playerRef.current = new window.YT.Player(hostEl, {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          start: Math.floor(startSec),
          origin: window.location.origin,
        },
        events: {
          onReady: (e: any) => {
            if (disposed) return;
            readyRef.current = true;
            if (muted) e.target.mute();
            try {
              e.target.setPlaybackRate?.(speedRef.current);
              const realDur = Number(e.target.getDuration?.() || 0);
              if (realDur > 10 && onDurationRef.current) {
                onDurationRef.current(realDur);
              }
            } catch {
              // ignore
            }
            e.target.seekTo(boundsRef.current.startSec, true);
            clockRef.current = {
              anchorYtTime: boundsRef.current.startSec,
              anchorPerfMs: performance.now(),
              lastRawYtTime: boundsRef.current.startSec,
              lastEmitMs: 0,
              isPlaying: false,
            };
            rafId = window.requestAnimationFrame(tick);
          },
          onStateChange: (e: any) => {
            const p = playerRef.current;
            const curT = Number(p?.getCurrentTime?.()) || boundsRef.current.startSec;
            clockRef.current.anchorYtTime = curT;
            clockRef.current.lastRawYtTime = curT;
            clockRef.current.anchorPerfMs = performance.now();
            clockRef.current.isPlaying = e.data === 1;
            if (!onPlayStateRef.current) return;
            if (e.data === 1) onPlayStateRef.current(true);
            else if (e.data === 2 || e.data === 0) onPlayStateRef.current(false);
          },
        },
      });
    });

    return () => {
      disposed = true;
      readyRef.current = false;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [videoId]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      if (playing) {
        const t = Number(playerRef.current.getCurrentTime?.()) || 0;
        if (t < startSec || t >= endSec) {
          playerRef.current.seekTo(startSec, true);
        }
        playerRef.current.playVideo();
      } else {
        playerRef.current.pauseVideo();
      }
    } catch {
      // ignore
    }
  }, [playing]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      if (muted) playerRef.current.mute();
      else playerRef.current.unMute();
    } catch {
      // ignore
    }
  }, [muted]);

  useEffect(() => {
    if (!readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.setPlaybackRate?.(speed);
    } catch {
      // ignore
    }
  }, [speed]);

  useEffect(() => {
    if (!seekTrigger || !readyRef.current || !playerRef.current) return;
    try {
      playerRef.current.seekTo(seekTrigger.sec, true);
      clockRef.current.anchorYtTime = seekTrigger.sec;
      clockRef.current.lastRawYtTime = seekTrigger.sec;
      clockRef.current.anchorPerfMs = performance.now();
    } catch {
      // ignore
    }
  }, [seekTrigger]);

  const isVerticalCrop = cropMode !== 'fit' && aspectRatio !== '16:9';
  const scaleFactor =
    !isVerticalCrop
      ? 1
      : cropMode === 'gaming_split'
        ? 1.65
        : cropMode === 'split'
          ? 1.9
          : aspectRatio === '9:16'
            ? 3.16
            : aspectRatio === '4:5'
              ? 2.22
              : aspectRatio === '4:3'
                ? 1.34
                : 1.78;
  const originX =
    typeof focalX === 'number' && Number.isFinite(focalX)
      ? `${Math.max(0, Math.min(100, focalX))}%`
      : cropMode === 'left'
        ? '0%'
        : cropMode === 'right'
          ? '100%'
          : '50%';

  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-transparent [contain:layout_paint]"
      style={{
        transform: mirror ? 'scaleX(-1)' : undefined,
        transformOrigin: '50% 50%',
      }}
    >
      <div
        className={`pointer-events-none select-none ${
          smoothPan ? 'transition-transform duration-200 ease-out' : ''
        } ${
          cropMode === 'fit' ? 'aspect-video w-full overflow-hidden' : 'h-full w-full'
        }`}
        style={{
          filter: filterCss || undefined,
          transform: cropMode === 'fit' ? undefined : `scale(${scaleFactor})`,
          transformOrigin: cropMode === 'fit' ? '50% 50%' : `${originX} 50%`,
        }}
      >
        <div ref={containerRef} className="h-full w-full" />
      </div>
      {/* Transparent click overlay agar hover/klik tidak memicu ikon pause raksasa & HUD YouTube */}
      {onTogglePlay && (
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label="Putar atau jeda video"
          className="absolute inset-0 z-10 cursor-pointer bg-transparent focus:outline-none"
        />
      )}
    </div>
  );
}
