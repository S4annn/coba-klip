import React, { useCallback, useRef, useState } from 'react';
import { CropMarks } from './CropMarks';

/**
 * Demo hero: pengunjung menggeser bingkai 9:16 di atas video 16:9,
 * dan pratinjau klip vertikal di sebelahnya ikut berubah.
 * Bisa dipakai dengan mouse, sentuhan, atau keyboard (panah kiri/kanan, Home/End).
 */

const CUT = '#2E3BFF';
const SRC = '/showcase/podcast.jpg';
// Lebar bingkai 9:16 relatif terhadap lebar video 16:9 = (9/16) * (9/16)
const WIN = (9 / 16) * (9 / 16);
const MAX = 1 - WIN;

const LINES = {
  left: { who: 'Pembicara kiri', words: ['BANYAK', 'YANG', 'SALAH', 'HITUNG', 'ARUS KAS'] },
  both: { who: 'Dua pembicara', words: ['NAH', 'ITU', 'DIA', 'MASALAHNYA'] },
  right: { who: 'Pembicara kanan', words: ['PADAHAL', 'MODALNYA', 'CUMA', 'SEDIKIT'] },
};

function formatPct(x: number) {
  return `${Math.round((x / MAX) * 100)}%`;
}

export function CropDemo() {
  const [x, setX] = useState(0.17); // posisi kiri bingkai (0..MAX), awal di pembicara kiri
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const grabOffset = useRef(0);

  const clamp = (v: number) => Math.max(0, Math.min(MAX, v));

  const ratioFromEvent = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return (clientX - rect.left) / rect.width;
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = ratioFromEvent(e.clientX);
    // Klik di luar bingkai: pusatkan bingkai di titik klik
    if (r < x || r > x + WIN) {
      const nx = clamp(r - WIN / 2);
      setX(nx);
      grabOffset.current = r - nx;
    } else {
      grabOffset.current = r - x;
    }
    setDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setX(clamp(ratioFromEvent(e.clientX) - grabOffset.current));
  };

  const onPointerUp = () => setDragging(false);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.03;
    if (e.key === 'ArrowLeft') setX((v) => clamp(v - step));
    else if (e.key === 'ArrowRight') setX((v) => clamp(v + step));
    else if (e.key === 'Home') setX(0);
    else if (e.key === 'End') setX(MAX);
    else return;
    e.preventDefault();
  };

  const center = x + WIN / 2;
  const line = center < 0.42 ? LINES.left : center > 0.62 ? LINES.right : LINES.both;
  const pan = (x / MAX) * 100;

  return (
    <figure className="select-none">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,0.42fr)] items-end gap-4 sm:gap-6">
        {/* Video lebar + bingkai yang bisa digeser */}
        <div>
          <div
            ref={frameRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={`relative touch-none overflow-hidden rounded-[12px] bg-zinc-900 ${dragging ? 'cursor-grabbing' : 'cursor-pointer'}`}
          >
            <img
              src={SRC}
              alt="Video podcast format lebar dengan dua pembicara"
              width={1280}
              height={720}
              fetchPriority="high"
              draggable={false}
              className="block aspect-[16/9] w-full object-cover"
            />
            {/* Area di luar bingkai diredupkan */}
            <div className="pointer-events-none absolute inset-y-0 left-0 bg-white/60" style={{ width: `${x * 100}%` }} />
            <div className="pointer-events-none absolute inset-y-0 right-0 bg-white/60" style={{ width: `${(MAX - x) * 100}%` }} />
            <div
              role="slider"
              tabIndex={0}
              aria-label="Posisi bingkai potong"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((x / MAX) * 100)}
              aria-valuetext={`${formatPct(x)} dari kiri, ${line.who}`}
              onKeyDown={onKeyDown}
              className={`absolute inset-y-0 rounded-[2px] outline-offset-4 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
              style={{ left: `${x * 100}%`, width: `${WIN * 100}%` }}
            >
              <CropMarks color={CUT} size={22} weight={4} inset={0} />
              <span className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 gap-1" aria-hidden="true">
                <span className="h-6 w-1 rounded-full bg-white/90" />
                <span className="h-6 w-1 rounded-full bg-white/90" />
              </span>
            </div>
          </div>
          <figcaption className="mt-3 flex items-center justify-between gap-3 text-[13px] text-zinc-500">
            <span>
              <span className="font-semibold text-zinc-900">Coba geser kotak birunya.</span> Klip di kanan ikut berubah.
            </span>
            <span className="hidden shrink-0 sm:inline">Foto ilustrasi</span>
          </figcaption>
        </div>

        {/* Hasil klip vertikal */}
        <div className="pb-9">
          <div className="relative aspect-[9/16] overflow-hidden rounded-[12px] bg-zinc-900 shadow-[0_24px_48px_-24px_rgba(20,22,28,.5)]">
            <img
              src={SRC}
              alt=""
              width={540}
              height={960}
              draggable={false}
              className="absolute inset-0 h-full w-full object-cover"
              style={{ objectPosition: `${pan}% 50%` }}
            />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
            <div className="absolute inset-x-2 bottom-[16%] flex flex-wrap justify-center gap-x-1 text-center" aria-live="polite">
              {line.words.map((w, i) => (
                <span
                  key={`${w}-${i}`}
                  className="text-[clamp(11px,1.15vw,16px)] font-extrabold leading-tight tracking-[-0.01em]"
                  style={{ color: i === 1 ? '#FFE14D' : '#FFFFFF', textShadow: '0 2px 0 rgba(0,0,0,.55)' }}
                >
                  {w}
                </span>
              ))}
            </div>
          </div>
          <div className="mt-2 text-center text-[12px] font-medium text-zinc-500">9:16</div>
        </div>
      </div>
    </figure>
  );
}
