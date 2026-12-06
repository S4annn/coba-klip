import { Check, Minus } from 'lucide-react';
import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { SiteFooter } from '../components/SiteFooter';

const COMPARISON_ROWS: { label: string; gratis: string | boolean; kreator: string | boolean; pro: string | boolean; agensi: string | boolean }[] = [
  { label: 'Menit render per bulan', gratis: '30', kreator: '180', pro: '600', agensi: '2.000' },
  { label: 'Proyek aktif', gratis: '3', kreator: '30', pro: '200', agensi: '1.000' },
  { label: 'Resolusi ekspor', gratis: '1080p', kreator: '1080p', pro: '1080p', agensi: '1080p' },
  { label: 'Tanpa watermark', gratis: false, kreator: true, pro: true, agensi: true },
  { label: 'Link YouTube & unggah MP4', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Pemilihan momen & subtitle otomatis', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Facecam + gameplay, cuplikan pembuka', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Gabung klip jadi satu video', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Pemakaian untuk klien komersial', gratis: false, kreator: false, pro: true, agensi: true },
];

function CellVal({ val }: { val: string | boolean }) {
  if (typeof val === 'boolean') {
    return val ? (
      <Check aria-label="Ya" className="mx-auto h-4 w-4 text-cut" />
    ) : (
      <Minus aria-label="Tidak" className="mx-auto h-4 w-4 text-zinc-300" />
    );
  }
  return <span className="text-[14px] font-medium text-zinc-800">{val}</span>;
}

export function PricingPage() {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <Navbar />
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-14 sm:px-6">
        <div className="mb-12 max-w-2xl">
          <h1 className="font-display text-[clamp(36px,5.4vw,64px)] font-extrabold leading-[0.95]" style={{ fontStretch: '80%' }}>
            Bayar sesuai menit yang kamu render.
          </h1>
          <p className="mt-4 text-[16px] leading-relaxed text-zinc-600">
            Semua fitur editor ada di setiap paket. Yang membedakan hanya jumlah menit render, jumlah proyek, dan
            watermark. Tidak ada tagihan otomatis, perpanjang hanya kalau kamu mau.
          </p>
        </div>

        <PricingCards />

        <div className="mt-20">
          <h2 className="mb-5 font-display text-[26px] font-bold">Perbandingan lengkap</h2>
          <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white">
            <table className="w-full min-w-[640px] text-left">
              <thead>
                <tr className="border-b border-zinc-200 text-[14px] text-zinc-500">
                  <th className="px-5 py-4 font-medium">Fitur</th>
                  <th className="px-4 py-4 text-center font-medium">Gratis</th>
                  <th className="px-4 py-4 text-center font-medium">Kreator</th>
                  <th className="px-4 py-4 text-center font-semibold text-cut">Pro</th>
                  <th className="px-4 py-4 text-center font-medium">Agensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label}>
                    <td className="px-5 py-3.5 text-[15px] text-zinc-800">{row.label}</td>
                    <td className="px-4 py-3.5 text-center"><CellVal val={row.gratis} /></td>
                    <td className="px-4 py-3.5 text-center"><CellVal val={row.kreator} /></td>
                    <td className="bg-orange-50/50 px-4 py-3.5 text-center"><CellVal val={row.pro} /></td>
                    <td className="px-4 py-3.5 text-center"><CellVal val={row.agensi} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-[14px] text-zinc-500">
            Harga dalam Rupiah, sudah termasuk biaya transaksi. Lihat juga Kebijakan Refund di bagian bawah halaman.
          </p>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
