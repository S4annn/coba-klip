import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import { api, formatRupiah } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { Plan } from '../types';

export function PricingCards() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [billing, setBilling] = useState<'monthly' | 'yearly'>('monthly');

  useEffect(() => {
    api
      .get<{ plans: Plan[] }>('/api/plans')
      .then((res) => setPlans(res.plans))
      .catch(() => {});
  }, []);

  const handleSelectPlan = (plan: Plan) => {
    if (!user) {
      if (plan.id === 'gratis') {
        navigate('/daftar');
      } else {
        navigate(`/daftar?plan=${plan.id}&cycle=${billing}`);
      }
      return;
    }
    if (user.plan === plan.id && user.billing_cycle === billing) {
      navigate('/dashboard');
      return;
    }
    navigate(`/checkout/${plan.id}?cycle=${billing}`);
  };

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs shadow-2xs">
          <button
            type="button"
            onClick={() => setBilling('monthly')}
            className={`rounded-md px-3.5 py-1.5 font-medium transition ${
              billing === 'monthly' ? 'bg-zinc-950 text-white' : 'text-zinc-500 hover:text-zinc-900'
            }`}
          >
            Bulanan
          </button>
          <button
            type="button"
            onClick={() => setBilling('yearly')}
            className={`rounded-md px-3.5 py-1.5 font-medium transition ${
              billing === 'yearly' ? 'bg-zinc-950 text-white' : 'text-zinc-500 hover:text-zinc-900'
            }`}
          >
            Tahunan <span className="ml-1 font-mono text-[10px] text-orange-500">-20%</span>
          </button>
        </div>

        <span className="text-[13px] text-zinc-500">
          Pengguna baru diskon 20% dengan kode{' '}
          <code className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 font-semibold text-zinc-900">
            COBA20
          </code>
        </span>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => {
          const price = billing === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
          const isCurrent = user?.plan === plan.id && user?.billing_cycle === billing;
          const isPopular = Boolean(plan.popular);

          return (
            <div
              key={plan.id}
              className={`flex flex-col rounded-2xl border p-6 transition ${
                isPopular
                  ? 'border-zinc-950 bg-zinc-950 text-white shadow-xl'
                  : 'border-zinc-200 bg-white text-zinc-950 shadow-2xs'
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-[20px] font-bold">{plan.name}</h3>
                {isPopular && (
                  <span className="rounded-full bg-sun px-2.5 py-0.5 text-[12px] font-semibold text-ink">
                    Paling dipilih
                  </span>
                )}
              </div>

              <p className={`mt-2 min-h-[44px] text-[14px] leading-relaxed ${isPopular ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {plan.description}
              </p>

              <div className={`my-5 border-y py-4 ${isPopular ? 'border-zinc-800' : 'border-zinc-100'}`}>
                <div className="flex items-baseline gap-1">
                  <span className="font-display text-[30px] font-extrabold tracking-[-0.03em]">
                    {price === 0 ? 'Rp 0' : formatRupiah(price)}
                  </span>
                  {price > 0 && (
                    <span className={`text-[14px] ${isPopular ? 'text-zinc-400' : 'text-zinc-500'}`}>/bulan</span>
                  )}
                </div>
                <div className={`mt-1 text-[13px] ${isPopular ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {plan.creditsMinutes.toLocaleString('id-ID')} menit render per bulan
                </div>
              </div>

              <ul className={`mb-6 flex-1 space-y-2.5 text-[14px] ${isPopular ? 'text-zinc-300' : 'text-zinc-600'}`}>
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className={`mt-[3px] h-4 w-4 shrink-0 ${isPopular ? 'text-orange-400' : 'text-orange-600'}`} />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => handleSelectPlan(plan)}
                className={`w-full rounded-xl py-3 text-[14px] font-semibold transition ${
                  isCurrent
                    ? isPopular
                      ? 'border border-zinc-700 bg-zinc-900 text-zinc-400'
                      : 'border border-zinc-200 bg-zinc-100 text-zinc-500'
                    : isPopular
                      ? 'bg-orange-600 text-white hover:bg-orange-500'
                      : 'bg-zinc-950 text-white hover:bg-zinc-800'
                }`}
              >
                {isCurrent ? 'Paket kamu sekarang' : plan.id === 'gratis' ? 'Mulai gratis' : `Pilih ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
