export function BrandMark({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const isDark = tone === 'dark';
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg
        width="22"
        height="22"
        viewBox="0 0 22 22"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        <rect
          x="1"
          y="1"
          width="20"
          height="20"
          rx="5"
          fill={isDark ? '#18181B' : '#09090B'}
          stroke={isDark ? '#3F3F46' : '#09090B'}
          strokeWidth="1.2"
        />
        <rect x="5" y="5" width="5.5" height="12" rx="1.2" fill="#FAFAFA" />
        <line x1="14.5" y1="5.5" x2="14.5" y2="16.5" stroke="#EA580C" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
      <span className={`text-[15px] font-semibold tracking-tight ${isDark ? 'text-white' : 'text-zinc-950'}`}>
        CobaKlip
      </span>
    </span>
  );
}
