/**
 * Motif identitas CobaKlip: empat sudut siku seperti bingkai potong di kamera/editor.
 * Dipakai untuk menandai "bagian yang dipotong" (hero, contoh klip, screenshot Studio).
 */
export function CropMarks({
  color = 'currentColor',
  size = 18,
  weight = 3,
  inset = -6,
}: {
  color?: string;
  size?: number;
  weight?: number;
  inset?: number;
}) {
  const base: React.CSSProperties = { position: 'absolute', width: size, height: size, borderColor: color, borderStyle: 'solid' };
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0">
      <span style={{ ...base, top: inset, left: inset, borderWidth: `${weight}px 0 0 ${weight}px` }} />
      <span style={{ ...base, top: inset, right: inset, borderWidth: `${weight}px ${weight}px 0 0` }} />
      <span style={{ ...base, bottom: inset, left: inset, borderWidth: `0 0 ${weight}px ${weight}px` }} />
      <span style={{ ...base, bottom: inset, right: inset, borderWidth: `0 ${weight}px ${weight}px 0` }} />
    </span>
  );
}
