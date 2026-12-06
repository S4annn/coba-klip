import { Navbar } from '../components/Navbar';
import { PricingCards } from '../components/PricingCards';
import { Check, Minus } from 'lucide-react';

const COMPARISON_ROWS = [
  { label: 'Kredit proses video / bulan', gratis: '30 menit', kreator: '180 menit', pro: '600 menit', agensi: '2.000 menit' },
  { label: 'Batas proyek aktif', gratis: '3 proyek', kreator: '30 proyek', pro: '200 proyek', agensi: '1.000 proyek' },
  { label: 'Resolusi export maksimal', gratis: '720p', kreator: '1080p HD', pro: '1080p 60fps', agensi: '1080p / 4K' },
  { label: 'Tanpa Watermark', gratis: false, kreator: true, pro: true, agensi: true },
  { label: 'Impor YouTube Instan + Transkrip', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'AI Director (Gemini / Groq / OpenAI)', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Semua Rasio & Preset Subtitle', gratis: true, kreator: true, pro: true, agensi: true },
  { label: 'Invoice Resmi', gratis: false, kreator: true, pro: true, agensi: true },
];

function CellVal({ val }: { val: string | boolean }) {
  if (typeof val === 'boolean') {
    return val ? (
      <Check className="mx-auto h-3.5 w-3.5 text-zinc-200" />
    ) : (
      <Minus className="mx-auto h-3.5 w-3.5 text-zinc-700" />
    );
  }
  return <span className="font-mono text-xs text-zinc-300">{val}</span>;
}

export function PricingPage() {
  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
        <div className="mb-10 max-w-xl">
          <h1 className="text-3xl font-semibold tracking-tight text-white sm:text-4xl">Harga</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-zinc-400">
            Pilih kuota sesuai kebutuhan produksi. Upgrade kapan saja dengan pembayaran QRIS atau Virtual Account.
          </p>
        </div>

        <PricingCards />

        <div className="mt-16">
          <h2 className="mb-5 text-lg font-semibold text-white">Rincian fitur</h2>
          <div className="overflow-x-auto rounded-xl border border-zinc-800 bg-[#0C0C0E]">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950 text-zinc-500">
                  <th className="px-5 py-3.5 font-medium">Fitur</th>
                  <th className="px-4 py-3.5 text-center font-medium">Gratis</th>
                  <th className="px-4 py-3.5 text-center font-medium">Kreator</th>
                  <th className="px-4 py-3.5 text-center font-semibold text-white">Pro</th>
                  <th className="px-4 py-3.5 text-center font-medium">Agensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label} className="hover:bg-zinc-900/40">
                    <td className="px-5 py-3 text-zinc-300">{row.label}</td>
                    <td className="px-4 py-3 text-center">
                      <CellVal val={row.gratis} />
                    </td>
                    <td className="px-4 py-3 text-center">
                      <CellVal val={row.kreator} />
                    </td>
                    <td className="bg-zinc-900/50 px-4 py-3 text-center">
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
