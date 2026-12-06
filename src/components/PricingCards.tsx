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
        <div className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setBilling('monthly')}
            className={`rounded-md px-3.5 py-1.5 font-medium transition ${
              billing === 'monthly' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            Bulanan
          </button>
          <button
            type="button"
            onClick={() => setBilling('yearly')}
            className={`rounded-md px-3.5 py-1.5 font-medium transition ${
              billing === 'yearly' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-200'
            }`}
          >
            Tahunan <span className="ml-1 font-mono text-[10px] text-zinc-400">-20%</span>
          </button>
        </div>

        <span className="text-xs text-zinc-500">
          Kode promo: <code className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-zinc-300">COBA20</code>
        </span>
      </div>

      {/* Crisp 1px bordered grid */}
      <div className="grid gap-px overflow-hidden rounded-xl border border-zinc-800 bg-zinc-800 md:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => {
          const price = billing === 'yearly' ? plan.yearlyPrice : plan.monthlyPrice;
          const isCurrent = user?.plan === plan.id && user?.billing_cycle === billing;
          const isPopular = Boolean(plan.popular);

          return (
            <div
              key={plan.id}
              className={`flex flex-col p-6 ${isPopular ? 'bg-zinc-900/95' : 'bg-[#0C0C0E]'}`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-white">{plan.name}</h3>
                {isPopular && (
                  <span className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-200">
                    Populer
                  </span>
                )}
              </div>

              <p className="mt-2 min-h-[38px] text-xs leading-relaxed text-zinc-500">{plan.description}</p>

              <div className="my-5 border-y border-zinc-800/90 py-4">
                <div className="flex items-baseline gap-1">
                  <span className="text-2xl font-semibold tracking-tight text-white">
                    {price === 0 ? 'Rp 0' : formatRupiah(price)}
                  </span>
                  {price > 0 && <span className="text-xs text-zinc-500">/bln</span>}
                </div>
                <div className="mt-1 font-mono text-[11px] text-zinc-500">
                  {plan.creditsMinutes} menit kredit • {plan.maxResolution}
                </div>
              </div>

              <ul className="mb-6 flex-1 space-y-2.5 text-xs text-zinc-400">
                {plan.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-300" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>

              <button
                type="button"
                onClick={() => handleSelectPlan(plan)}
                className={`w-full rounded-lg py-2 text-xs font-medium transition ${
                  isCurrent
                    ? 'border border-zinc-700 bg-zinc-900 text-zinc-400'
                    : isPopular
                      ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                      : 'border border-zinc-700 bg-zinc-950 text-zinc-100 hover:bg-zinc-900'
                }`}
              >
                {isCurrent ? 'Paket Aktif' : plan.id === 'gratis' ? 'Mulai Gratis' : `Pilih ${plan.name}`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
