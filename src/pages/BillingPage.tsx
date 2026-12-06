import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Printer, Receipt, X } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { useAuth } from '../context/AuthContext';
import { api, formatDateId, formatRupiah } from '../lib/api';
import type { Invoice } from '../types';

export function BillingPage() {
  const { user } = useAuth();
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    api
      .get<{ invoices: Invoice[] }>('/api/billing/invoices')
      .then((res) => setInvoices(res.invoices))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedInvoice) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedInvoice(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedInvoice]);

  if (!user) return null;

  return (
    <AppShell>
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="border-b border-zinc-200 pb-4">
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">Tagihan &amp; Invoice</h1>
        </div>

        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center">
          <div>
            <div className="text-xs text-zinc-500">
              Paket aktif: <span className="font-semibold text-zinc-900">{user.planDetails.name}</span> (
              {user.billing_cycle === 'yearly' ? 'Tahunan' : 'Bulanan'})
            </div>
            <div className="mt-1 font-mono text-lg font-semibold text-zinc-950">
              {user.credits_remaining.toFixed(1)} / {user.credits_minutes} menit tersisa
            </div>
            <div className="mt-1 text-xs text-zinc-500">
              {user.planDetails.maxResolution} •{' '}
              {user.planDetails.watermark ? 'Dengan watermark' : 'Tanpa watermark'}
            </div>
          </div>
          <Link
            to="/harga"
            className="rounded-lg bg-orange-600 px-4 py-2 text-center text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700"
          >
            Ubah paket
          </Link>
        </div>

        <div className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xs">
          <div className="border-b border-zinc-200 bg-[#FAFAF9] px-5 py-3 text-xs font-medium text-zinc-600">
            Riwayat invoice ({invoices.length})
          </div>

          {invoices.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">Belum ada invoice.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[580px] text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 bg-[#FAFAF9] text-zinc-500">
                    <th className="px-5 py-2.5 font-medium">Invoice</th>
                    <th className="px-4 py-2.5 font-medium">Tanggal</th>
                    <th className="px-4 py-2.5 font-medium">Paket</th>
                    <th className="px-4 py-2.5 font-medium">Metode</th>
                    <th className="px-4 py-2.5 font-medium">Total</th>
                    <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-zinc-50">
                      <td className="px-5 py-3 font-mono font-medium text-zinc-900">{inv.invoice_number}</td>
                      <td className="px-4 py-3 font-mono text-zinc-500">{formatDateId(inv.created_at)}</td>
                      <td className="px-4 py-3 text-zinc-800">{inv.plan_name}</td>
                      <td className="px-4 py-3 text-zinc-600">{inv.payment_method}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-zinc-950">{formatRupiah(inv.total_idr)}</td>
                      <td className="px-5 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedInvoice(inv)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
                        >
                          <Receipt className="h-3 w-3" />
                          Struk
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {selectedInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-200 pb-3.5">
              <div>
                <div className="text-xs text-zinc-500">Invoice</div>
                <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950">{selectedInvoice.invoice_number}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Pelanggan</span>
                <span className="font-medium text-zinc-900">{user.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Tanggal</span>
                <span className="font-mono text-zinc-700">{formatDateId(selectedInvoice.created_at)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Metode</span>
                <span className="text-zinc-700">{selectedInvoice.payment_method}</span>
              </div>
              <div className="border-t border-zinc-200 pt-2.5">
                <div className="flex justify-between">
                  <span className="text-zinc-600">Subtotal ({selectedInvoice.plan_name})</span>
                  <span className="font-mono text-zinc-900">{formatRupiah(selectedInvoice.subtotal_idr)}</span>
                </div>
                {selectedInvoice.discount_idr > 0 && (
                  <div className="mt-1 flex justify-between text-emerald-700">
                    <span>Diskon ({selectedInvoice.promo_code})</span>
                    <span className="font-mono">-{formatRupiah(selectedInvoice.discount_idr)}</span>
                  </div>
                )}
                <div className="mt-2.5 flex justify-between border-t border-zinc-200 pt-2.5 font-mono text-sm font-semibold text-zinc-950">
                  <span>Total</span>
                  <span>{formatRupiah(selectedInvoice.total_idr)}</span>
                </div>
              </div>
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-zinc-950 py-2 text-xs font-medium text-white hover:bg-zinc-800"
              >
                <Printer className="h-3.5 w-3.5" />
                Cetak / PDF
              </button>
              <button
                type="button"
                onClick={() => setSelectedInvoice(null)}
                className="rounded-lg border border-zinc-200 px-4 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
