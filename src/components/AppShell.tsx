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
    <div className="flex h-full flex-col justify-between bg-[#0B0B0D] p-3.5 text-zinc-100">
      <div>
        <div className="mb-5 flex items-center justify-between px-2 py-1">
          <Link to="/" className="hover:opacity-80">
            <BrandMark />
          </Link>
          <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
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
                    ? 'bg-zinc-900 font-medium text-white'
                    : 'text-zinc-400 hover:bg-zinc-900/60 hover:text-zinc-200'
                }`}
              >
                <Icon className={`h-4 w-4 ${active ? 'text-white' : 'text-zinc-500'}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3">
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-950 p-3">
          <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
            <span>Kredit</span>
            <span className="text-zinc-200">
              {user.credits_remaining.toFixed(1)}/{user.credits_minutes}m
            </span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full bg-white transition-all" style={{ width: `${creditPercent}%` }} />
          </div>
          {user.plan !== 'agensi' && (
            <Link
              to="/harga"
              className="mt-3 block w-full rounded-md border border-zinc-700 bg-zinc-900 py-1.5 text-center text-[11px] font-medium text-zinc-200 transition hover:bg-zinc-800 hover:text-white"
            >
              Upgrade paket
            </Link>
          )}
        </div>

        <div className="space-y-1.5 rounded-lg border border-zinc-800/80 bg-zinc-950 p-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-zinc-800 font-mono text-[11px] font-medium text-zinc-200">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-zinc-100">{user.name}</div>
              <div className="truncate text-[10px] text-zinc-500">{user.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-md border border-zinc-800 bg-zinc-900/70 py-1.5 text-[11px] font-medium text-zinc-400 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar (Log Out)
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#09090B] text-zinc-100">
      <aside className="hidden w-56 shrink-0 border-r border-zinc-800/80 lg:block">
        <div className="sticky top-0 h-screen">{SidebarContent}</div>
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/75" onClick={() => setSidebarOpen(false)} />
          <div className="relative z-10 w-60 max-w-full border-r border-zinc-800">{SidebarContent}</div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="relative z-10 m-3 h-9 w-9 rounded-lg bg-zinc-900 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-13 items-center justify-between border-b border-zinc-800/80 bg-[#0B0B0D] px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-md p-1.5 text-zinc-400 hover:text-white"
          >
            <Menu className="h-5 w-5" />
          </button>
          <BrandMark />
          <div className="flex items-center gap-2">
            <Link to="/harga" className="rounded-md bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-950">
              Upgrade
            </Link>
            <UserMenu compact />
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
