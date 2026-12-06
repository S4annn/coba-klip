import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { CreditCard, FolderKanban, LogOut, Menu, Settings, Tag, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { UserMenu } from './UserMenu';

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!user) return null;

  const navItems = [
    { to: '/dashboard', label: 'Proyek', icon: FolderKanban },
    { to: '/billing', label: 'Tagihan', icon: CreditCard },
    { to: '/pengaturan', label: 'Pengaturan', icon: Settings },
    { to: '/harga', label: 'Paket', icon: Tag },
  ];

  const creditPercent = Math.min(
    100,
    Math.round((user.credits_remaining / Math.max(1, user.credits_minutes)) * 100)
  );

  const initials = user.name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between bg-white p-3.5 text-zinc-900">
      <div>
        <div className="mb-5 flex items-center justify-between px-2 py-1">
          <Link to="/" className="hover:opacity-80">
            <BrandMark tone="light" />
          </Link>
          <span className="rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-orange-700">
            {user.planDetails?.name || user.plan}
          </span>
        </div>

        <nav className="space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition ${
                  active
                    ? 'bg-zinc-950 font-medium text-white shadow-sm'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-orange-400' : 'text-zinc-400'}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3">
        <div className="rounded-xl border border-zinc-200 bg-[#EEF0F4] p-3">
          <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
            <span>Kredit</span>
            <span className="font-semibold text-zinc-900">
              {user.credits_remaining.toFixed(1)}/{user.credits_minutes}m
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200">
            <div className="h-full bg-orange-600 transition-all" style={{ width: `${creditPercent}%` }} />
          </div>
          {user.plan !== 'agensi' && (
            <Link
              to="/harga"
              className="mt-3 block w-full rounded-lg border border-zinc-200 bg-white py-1.5 text-center text-[11px] font-medium text-zinc-800 shadow-2xs transition hover:border-zinc-300 hover:bg-zinc-50"
            >
              Upgrade paket
            </Link>
          )}
        </div>

        <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-[#EEF0F4] p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-zinc-900 font-mono text-[11px] font-semibold text-white">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-zinc-900">{user.name}</div>
              <div className="truncate text-[10px] text-zinc-500">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white py-1.5 text-[11px] font-medium text-zinc-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar (Log Out)
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#EEF0F4] text-zinc-950">
      <aside className="hidden w-56 shrink-0 border-r border-zinc-200 lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-zinc-950/50 backdrop-blur-xs" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 w-60 max-w-full border-r border-zinc-200">{SidebarContent}</div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="relative z-10 m-3 h-9 w-9 rounded-lg bg-white p-2 text-zinc-900 shadow-lg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 items-center justify-between border-b border-zinc-200 bg-white px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950"
          >
            <Menu className="h-5 w-5" />
          </button>
          <BrandMark tone="light" />
          <div className="flex items-center gap-2">
            <Link to="/harga" className="rounded-md bg-orange-600 px-2.5 py-1 text-[11px] font-medium text-white">
              Upgrade
            </Link>
            <UserMenu compact tone="light" />
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
