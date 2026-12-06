/** Logo: bingkai 16:9 dengan potongan 9:16 kobalt di dalamnya — inti dari CobaKlip. */
export function BrandMark({ tone = 'light' }: { tone?: 'light' | 'dark' }) {
  const isDark = tone === 'dark';
  const ink = isDark ? '#EEF0F4' : '#14161C';
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width="30" height="20" viewBox="0 0 30 20" fill="none" aria-hidden="true" className="shrink-0">
        <rect x="1" y="1" width="28" height="18" rx="3.5" stroke={ink} strokeWidth="2" />
        <rect x="11" y="-0.5" width="9" height="21" rx="2" fill="#2E3BFF" />
        <rect x="14.25" y="6.5" width="2.5" height="7" rx="1.25" fill="#EEF0F4" />
      </svg>
      <span
        className="font-display text-[17px] font-bold tracking-[-0.04em]"
        style={{ color: ink, fontStretch: '90%' }}
      >
        cobaklip
      </span>
    </span>
  );
}
