import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, Check, CreditCard, Loader2, QrCode, Receipt } from 'lucide-react';
import { api, formatRupiah } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/BrandMark';
import type { Invoice, Plan, User } from '../types';

const PAYMENT_METHODS = [
  { id: 'qris', label: 'QRIS', sub: 'GoPay, OVO, Dana, ShopeePay, m-banking', icon: QrCode },
  { id: 'va', label: 'Virtual Account', sub: 'BCA, Mandiri, BNI, BRI, Permata', icon: Building2 },
  { id: 'card', label: 'Kartu Kredit / Debit', sub: 'Visa, Mastercard, JCB', icon: CreditCard },
];

export function CheckoutPage() {
  const { planId = 'pro' } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, setUser } = useAuth();

  const [plans, setPlans] = useState<Plan[]>([]);
  const [cycle, setCycle] = useState<'monthly' | 'yearly'>(
    searchParams.get('cycle') === 'yearly' ? 'yearly' : 'monthly'
  );
  const [paymentMethod, setPaymentMethod] = useState(PAYMENT_METHODS[0].id);
  const [payConfig, setPayConfig] = useState<{ paymentsEnabled: boolean; sandbox: boolean } | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discountPercent: number; label: string } | null>(
    null
  );
  const [promoMsg, setPromoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [completedInvoice, setCompletedInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    api
      .get<{ plans: Plan[] }>('/api/plans')
      .then((res) => setPlans(res.plans))
      .catch(() => {});
    api
      .get<{ paymentsEnabled: boolean; sandbox: boolean }>('/api/billing/config')
      .then(setPayConfig)
      .catch(() => setPayConfig({ paymentsEnabled: false, sandbox: true }));
  }, []);

  const plan = plans.find((p) => p.id === planId) || plans[2];

  if (!plan) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#EEF0F4]">
        <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
      </div>
    );
  }

  const unitMonthly = cycle === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
  const subtotal = cycle === 'yearly' ? unitMonthly * 12 : unitMonthly;
  const discount = appliedPromo && subtotal > 0 ? Math.round((subtotal * appliedPromo.discountPercent) / 100) : 0;
  const total = Math.max(0, subtotal - discount);

  const handleApplyPromo = async () => {
    setPromoMsg('');
    if (!promoInput.trim()) return;
    try {
      const res = await api.post<{ promo: { code: string; discountPercent: number; label: string } }>(
        '/api/billing/validate-promo',
        { code: promoInput }
      );
      setAppliedPromo(res.promo);
      setPromoMsg(`${res.promo.code} diterapkan (-${res.promo.discountPercent}%).`);
    } catch (err: any) {
      setAppliedPromo(null);
      setPromoMsg(err.message || 'Kode promo tidak valid.');
    }
  };

  const handlePay = async () => {
    setError('');
    setSubmitting(true);
    try {
      const res = await api.post<{ invoice: Invoice | null; user?: User; redirect_url?: string }>('/api/billing/checkout', {
        planId: plan.id,
        billingCycle: cycle,
        paymentMethod,
        promoCode: appliedPromo?.code || '',
      });
      if (res.redirect_url) {
        // Lanjut ke halaman pembayaran aman Midtrans (QRIS / VA / kartu)
        window.location.href = res.redirect_url;
        return;
      }
      if (res.user) setUser(res.user);
      if (res.invoice) setCompletedInvoice(res.invoice);
      else navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Gagal memproses pembayaran.');
    } finally {
      setSubmitting(false);
    }
  };

  if (completedInvoice) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#EEF0F4] px-4 py-12 text-zinc-950">
        <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-7 shadow-lg">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <Check className="h-4 w-4" />
            Paket diperbarui
          </div>
          <h1 className="mt-2 text-xl font-semibold text-zinc-950">Paket {completedInvoice.plan_name} aktif</h1>
          <p className="mt-1 text-xs text-zinc-500">{user?.email}</p>

          <div className="mt-5 space-y-2 border-y border-zinc-200 py-4 text-xs">
            <div className="flex justify-between">
              <span className="text-zinc-500">Invoice</span>
              <span className="font-mono font-medium text-zinc-900">{completedInvoice.invoice_number}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Metode</span>
              <span className="text-zinc-800">{completedInvoice.payment_method}</span>
            </div>
            <div className="flex justify-between border-t border-zinc-100 pt-2.5 text-sm font-semibold">
              <span>Total</span>
              <span className="font-mono text-zinc-950">{formatRupiah(completedInvoice.total_idr)}</span>
            </div>
          </div>

          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="flex-1 rounded-lg bg-orange-600 py-2.5 text-xs font-medium text-white hover:bg-orange-700"
            >
              Dashboard
            </button>
            <Link
              to="/billing"
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <Receipt className="h-3.5 w-3.5" />
              Invoice
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#EEF0F4] px-4 py-10 text-zinc-950 sm:px-6">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8 flex items-center justify-between">
          <Link to="/">
            <BrandMark tone="light" />
          </Link>
          <Link to="/harga" className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950">
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-12">
          <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs lg:col-span-7">
            <h1 className="text-lg font-semibold text-zinc-950">Checkout Paket {plan.name}</h1>

            <div className="mt-5">
              <label className="mb-2 block text-xs font-medium text-zinc-600">Siklus penagihan</label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCycle('monthly')}
                  className={`rounded-xl border p-3 text-left text-xs transition ${
                    cycle === 'monthly'
                      ? 'border-zinc-950 bg-zinc-950 text-white'
                      : 'border-zinc-200 bg-[#EEF0F4] text-zinc-700 hover:border-zinc-300'
                  }`}
                >
                  <div className="font-medium">Bulanan</div>
                  <div className={`mt-0.5 font-mono text-[11px] ${cycle === 'monthly' ? 'text-zinc-300' : 'text-zinc-500'}`}>
                    {formatRupiah(plan.monthlyPrice)}/bln
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCycle('yearly')}
                  className={`rounded-xl border p-3 text-left text-xs transition ${
                    cycle === 'yearly'
                      ? 'border-zinc-950 bg-zinc-950 text-white'
                      : 'border-zinc-200 bg-[#EEF0F4] text-zinc-700 hover:border-zinc-300'
                  }`}
                >
                  <div className="flex items-center justify-between font-medium">
                    <span>Tahunan</span>
                    <span className="font-mono text-[10px] text-orange-500">-20%</span>
                  </div>
                  <div className={`mt-0.5 font-mono text-[11px] ${cycle === 'yearly' ? 'text-zinc-300' : 'text-zinc-500'}`}>
                    {formatRupiah(plan.yearlyPrice)}/bln
                  </div>
                </button>
              </div>
            </div>

            <div className="mt-5">
              <label className="mb-2 block text-xs font-medium text-zinc-600">Metode pembayaran</label>
              <p className="mb-2 text-[11px] text-zinc-500">Pilihan akhir dilakukan di halaman pembayaran aman Midtrans.</p>
              <div className="space-y-2">
                {PAYMENT_METHODS.map((pm) => {
                  const Icon = pm.icon;
                  const active = paymentMethod === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setPaymentMethod(pm.id)}
                      className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left text-xs transition ${
                        active
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-zinc-200 bg-[#EEF0F4] text-zinc-800 hover:border-zinc-300'
                      }`}
                    >
                      <Icon className={`h-4 w-4 ${active ? 'text-orange-400' : 'text-zinc-500'}`} />
                      <div className="flex-1">
                        <div className="font-medium">{pm.label}</div>
                        <div className={`text-[11px] ${active ? 'text-zinc-300' : 'text-zinc-500'}`}>{pm.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="sticky top-8 rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs">
              <h2 className="text-sm font-semibold text-zinc-950">Ringkasan</h2>

              <div className="mt-4">
                <label className="mb-1 block text-xs text-zinc-500">
                  Kode promo (<code className="font-semibold text-zinc-800">COBA20</code>)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                    placeholder="KODE"
                    className="flex-1 rounded-lg border border-zinc-200 bg-[#EEF0F4] px-3 py-1.5 font-mono text-xs uppercase text-zinc-950 outline-none focus:border-zinc-900 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    className="rounded-lg border border-zinc-200 bg-white px-3 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
                  >
                    Pakai
                  </button>
                </div>
                {promoMsg && (
                  <p className={`mt-1.5 text-xs ${appliedPromo ? 'text-emerald-700' : 'text-rose-600'}`}>{promoMsg}</p>
                )}
              </div>

              <div className="mt-5 space-y-2 border-t border-zinc-200 pt-4 text-xs">
                <div className="flex justify-between text-zinc-600">
                  <span>
                    {plan.name} ({cycle === 'yearly' ? '12 bln' : '1 bln'})
                  </span>
                  <span className="font-mono font-medium text-zinc-900">{formatRupiah(subtotal)}</span>
                </div>
                {discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Diskon ({appliedPromo?.code})</span>
                    <span className="font-mono">-{formatRupiah(discount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-200 pt-3 text-sm font-semibold text-zinc-950">
                  <span>Total</span>
                  <span className="font-mono">{formatRupiah(total)}</span>
                </div>
              </div>

              {payConfig && !payConfig.paymentsEnabled && total > 0 && (
                <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                  Pembayaran online belum dibuka. Paket berbayar segera tersedia. Sementara itu kamu tetap bisa memakai paket Gratis.
                </div>
              )}
              {payConfig?.paymentsEnabled && payConfig.sandbox && total > 0 && (
                <div className="mt-4 rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 text-[11px] text-zinc-600">
                  Mode uji (sandbox): tidak ada uang sungguhan yang ditarik.
                </div>
              )}
              {error && (
                <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handlePay}
                disabled={submitting || (total > 0 && payConfig !== null && !payConfig.paymentsEnabled)}
                className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-orange-600 py-2.5 text-xs font-medium text-white shadow-2xs transition hover:bg-orange-700 disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {total === 0 ? 'Aktifkan Paket Gratis' : `Bayar ${formatRupiah(total)}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
