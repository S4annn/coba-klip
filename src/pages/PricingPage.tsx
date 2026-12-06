import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { Check, Minus } from 'lucide-react';

const COMPARISON_ROWS = [
  { label: 'Kredit proses video / bulan', gratis: '30 menit', kreator: '180 menit', pro: '600 menit', agensi: '2.000 menit' },
  { label: 'Batas proyek aktif', gratis: '3 proyek', kreator: '30 proyek', pro: '200 proyek', agensi: '1.000 proyek' },
  { label: 'Resolusi export maksimal', gratis: '720p', kreator: '1080p HD', pro: '1080p 60fps', agensi: '1080p / 4K' },
  { label: 'Tanpa Watermark', gratis: false, kreator: true, pro: true, agensi: true },
  { label: 'Impor YouTube Instan + Transkrip', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'AI Director + Groq Whisper + OpenRouter', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Gaming Split, Karaoke Kata & Teaser Hook', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Invoice Resmi', gratis: false, kreator: true, pro: true, agensi: true },
];

function CellVal({ val }: { val: string | boolean }) {
  if (typeof val === 'boolean') {
    return val ? (
      <Check className="mx-auto h-3.5 w-3.5 text-orange-600" />
    ) : (
      <Minus className="mx-auto h-3.5 w-3.5 text-zinc-300" />
    );
  }
  return <span className="font-mono text-xs text-zinc-700">{val}</span>;
}

export function PricingPage() {
  return (
    <div className="min-h-screen bg-[#FAFAF9] text-zinc-950">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="mb-10 max-w-xl">
          <div className="font-mono text-[11px] uppercase tracking-[0.14em] text-orange-600">Paket &amp; Kredit</div>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight text-zinc-950 sm:text-4xl">Harga Transparan</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-600">
            Pilih kuota sesuai kebutuhan produksi. Upgrade kapan saja dengan pembayaran QRIS atau Virtual Account.
          </p>
        </div>

        <PricingCards />

        <div className="mt-16">
          <h2 className="mb-5 text-lg font-semibold text-zinc-950">Rincian fitur</h2>
          <div className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white shadow-2xs">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-[#FAFAF9] text-zinc-500">
                  <th className="px-5 py-3.5 font-medium">Fitur</th>
                  <th className="px-4 py-3.5 text-center font-medium">Gratis</th>
                  <th className="px-4 py-3.5 text-center font-medium">Kreator</th>
                  <th className="px-4 py-3.5 text-center font-semibold text-orange-600">Pro</th>
                  <th className="px-4 py-3.5 text-center font-medium">Agensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label} className="hover:bg-zinc-50/70">
                    <td className="px-5 py-3 font-medium text-zinc-800">{row.label}</td>
                    <td className="px-4 py-3 text-center">
                      <CellVal val={row.gratis} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <CellVal val={row.kreator} />
                    </td>
                    <td className="bg-orange-50/40 px-4 py-3 text-center">
                      <CellVal val={row.pro} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <CellVal val={row.agensi} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </main>
    </div>
  );
}
