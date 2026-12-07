import { useEffect, useState } from 'react';

/**
 * Penggaris timecode yang menempel di bawah navbar.
 * Playhead merah menunjukkan posisi gulir halaman, seperti playhead di editor video.
 * Gerak hanya terjadi karena pengguna menggulir (bukan animasi otomatis).
 */
const MARKS = ['00:00', '00:30', '01:00', '01:30', '02:00', '02:30', '03:00'];

export function ScrollRuler() {
  const [p, setP] = useState(0);

  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setP(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  const secs = Math.round(p * 180);
  const tc = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <div className="sticky top-16 z-40 hidden border-b border-zinc-200 bg-white/92 backdrop-blur-sm md:block" aria-hidden="true">
      <div className="relative mx-auto flex h-7 max-w-6xl items-end justify-between px-4 pb-1 font-mono text-[11px] text-zinc-500 sm:px-6">
        {MARKS.map((m, i) => (
          // 00:00 disembunyikan: posisi awal sudah ditunjukkan label playhead
          <span key={m} className={i === 0 ? 'invisible' : ''}>
            {m}
          </span>
        ))}
        <div className="pointer-events-none absolute inset-x-4 bottom-0 top-0 sm:inset-x-6">
          <div className="absolute bottom-0 top-0 w-[2px] bg-[#FF2E5F]" style={{ left: `${p * 100}%` }}>
            <span className="absolute left-[5px] top-[3px] rounded bg-[#FF2E5F] px-1 font-mono text-[10px] font-semibold leading-[14px] text-white">
              {tc}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
