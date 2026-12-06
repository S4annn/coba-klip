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
  seekTrigger: { sec: number; nonce: number } | null;
  aspectRatio: '9:16' | '1:1' | '4:5' | '4:3' | '16:9';
  cropMode: 'center' | 'left' | 'right' | 'fit' | 'split' | 'gaming_split';
  onTimeUpdate: (sec: number) => void;
  onPlayStateChange?: (isPlaying: boolean) => void;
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
  seekTrigger,
  aspectRatio,
  cropMode,
  onTimeUpdate,
  onPlayStateChange,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const readyRef = useRef(false);
  const boundsRef = useRef({ startSec, endSec });
  boundsRef.current = { startSec, endSec };

  useEffect(() => {
    let disposed = false;
    let pollTimer: number | null = null;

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
              e.target.setPlaybackRate?.(speed);
            } catch {
              // ignore
            }
            e.target.seekTo(boundsRef.current.startSec, true);
            pollTimer = window.setInterval(() => {
              if (!playerRef.current?.getCurrentTime) return;
              const t = Number(playerRef.current.getCurrentTime()) || 0;
              onTimeUpdate(t);
              if (t >= boundsRef.current.endSec && playerRef.current.getPlayerState?.() === 1) {
                playerRef.current.seekTo(boundsRef.current.startSec, true);
              }
            }, 60);
          },
          onStateChange: (e: any) => {
            if (!onPlayStateChange) return;
            if (e.data === 1) onPlayStateChange(true);
            else if (e.data === 2 || e.data === 0) onPlayStateChange(false);
          },
        },
      });
    });

    return () => {
      disposed = true;
      readyRef.current = false;
      if (pollTimer) clearInterval(pollTimer);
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
  const originX = cropMode === 'left' ? '0%' : cropMode === 'right' ? '100%' : '50%';

  const flipTransform = mirror ? ' scaleX(-1)' : '';

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-transparent">
      <div
        className={`w-full transition-transform duration-200 ${
          cropMode === 'fit' ? 'aspect-video w-full overflow-hidden' : 'h-full'
        }`}
        style={{
          filter: filterCss || undefined,
          transform:
            cropMode === 'fit'
              ? mirror
                ? 'scaleX(-1)'
                : undefined
              : `scale(${scaleFactor})${flipTransform}`,
          transformOrigin: cropMode === 'fit' ? '50% 50%' : `${originX} 50%`,
        }}
      >
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
}
