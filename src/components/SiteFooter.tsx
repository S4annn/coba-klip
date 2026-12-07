import { Link } from 'react-router-dom';
import { BrandMark } from './BrandMark';
import { SITE } from '../lib/site';

export function SiteFooter() {
  return (
    <footer className="border-t border-white/8 bg-night text-white">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="max-w-xs">
          <BrandMark tone="dark" />
          <p className="mt-3 text-[14px] leading-relaxed text-zinc-400">
            Pemotong klip vertikal untuk kreator Indonesia. Dibuat di {SITE.city.split(',')[0]}.
          </p>
        </div>
        <nav aria-label="Produk" className="flex flex-col gap-2 text-[14px] text-zinc-300">
          <span className="mb-1 font-semibold text-white">Produk</span>
          <Link to="/#cara-kerja" className="hover:text-white">Cara kerja</Link>
          <Link to="/harga" className="hover:text-white">Harga</Link>
          <Link to="/daftar" className="hover:text-white">Daftar gratis</Link>
          <Link to="/masuk" className="hover:text-white">Masuk</Link>
        </nav>
        <nav aria-label="Legal" className="flex flex-col gap-2 text-[14px] text-zinc-300">
          <span className="mb-1 font-semibold text-white">Legal</span>
          <Link to="/syarat" className="hover:text-white">Syarat & Ketentuan</Link>
          <Link to="/privasi" className="hover:text-white">Kebijakan Privasi</Link>
          <Link to="/refund" className="hover:text-white">Kebijakan Refund</Link>
        </nav>
        <div className="flex flex-col gap-2 text-[14px] text-zinc-300">
          <span className="mb-1 font-semibold text-white">Bantuan</span>
          <a href={`mailto:${SITE.supportEmail}`} className="break-all hover:text-white">
            {SITE.supportEmail}
          </a>
          <span className="text-zinc-500">Balasan dalam 1×24 jam kerja</span>
        </div>
      </div>
      <div className="mx-auto max-w-6xl border-t border-white/10 px-4 py-6 text-[13px] text-zinc-500 sm:px-6">
        © {new Date().getFullYear()} {SITE.name}. Pembayaran diproses oleh Midtrans.
      </div>
    </footer>
  );
}
