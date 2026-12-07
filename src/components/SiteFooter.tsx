import { Link } from 'react-router-dom';
import { BrandMark } from './BrandMark';
import { SITE } from '../lib/site';

export function SiteFooter() {
  return (
    <footer className="border-t border-zinc-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-5">
          <BrandMark tone="light" />
          <span className="text-[14px] text-zinc-500">Pemotong klip vertikal, dibuat di Yogyakarta.</span>
        </div>
        <nav aria-label="Tautan bawah" className="flex flex-wrap gap-x-5 gap-y-2 text-[14px] text-zinc-600">
          <Link to="/harga" className="hover:text-zinc-950">Harga</Link>
          <Link to="/syarat" className="hover:text-zinc-950">Syarat</Link>
          <Link to="/privasi" className="hover:text-zinc-950">Privasi</Link>
          <Link to="/refund" className="hover:text-zinc-950">Refund</Link>
          <a href={`mailto:${SITE.supportEmail}`} className="hover:text-zinc-950">Kontak</a>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-4 pb-8 text-[13px] text-zinc-500 sm:px-6">
        © {new Date().getFullYear()} {SITE.name}. Pembayaran diproses oleh Midtrans.
      </div>
    </footer>
  );
}
