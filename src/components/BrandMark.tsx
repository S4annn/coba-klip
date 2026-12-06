export function BrandMark() {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg
        width="20"
        height="20"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="shrink-0"
      >
        <rect x="1" y="1" width="18" height="18" rx="4" stroke="#FAFAFA" strokeWidth="1.5" />
        <rect x="4.5" y="4.5" width="5" height="11" rx="1" fill="#FAFAFA" />
        <line x1="13" y1="4.5" x2="13" y2="15.5" stroke="#71717A" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
      <span className="text-[15px] font-semibold tracking-tight text-white">CobaKlip</span>
    </span>
  );
}
