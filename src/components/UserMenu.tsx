import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, CreditCard, FolderKanban, LogOut, Settings, Tag } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function UserMenu({ compact = false, tone = 'light' }: { compact?: boolean; tone?: 'light' | 'dark' }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  if (!user) return null;

  const isDark = tone === 'dark';
  const initials = user.name
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const handleLogout = async () => {
    setOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-2 rounded-lg border px-2 py-1 text-left transition ${
          isDark
            ? 'border-zinc-800 bg-zinc-950 hover:border-zinc-700 hover:bg-zinc-900'
            : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50'
        }`}
      >
        <span
          className={`flex h-6 w-6 items-center justify-center rounded-md font-mono text-[10px] font-semibold ${
            isDark ? 'bg-zinc-800 text-zinc-100' : 'bg-zinc-900 text-white'
          }`}
        >
          {initials}
        </span>
        {!compact && (
          <span
            className={`hidden max-w-[110px] truncate text-xs font-medium sm:inline ${
              isDark ? 'text-zinc-200' : 'text-zinc-800'
            }`}
          >
            {user.name}
          </span>
        )}
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''} ${
            isDark ? 'text-zinc-500' : 'text-zinc-400'
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border shadow-xl ${
            isDark ? 'border-zinc-800 bg-[#0D0D10]' : 'border-zinc-200 bg-white'
          }`}
        >
          <div className={`border-b px-3.5 py-3 ${isDark ? 'border-zinc-800/90' : 'border-zinc-100'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className={`truncate text-xs font-semibold ${isDark ? 'text-white' : 'text-zinc-950'}`}>
                {user.name}
              </div>
              <span
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                  isDark
                    ? 'border-zinc-800 bg-zinc-900 text-zinc-300'
                    : 'border-orange-200 bg-orange-50 text-orange-700'
                }`}
              >
                {user.planDetails?.name || user.plan}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-zinc-500">{user.email}</div>
            <div className="mt-2 font-mono text-[10px] text-zinc-500">
              Sisa kredit:{' '}
              <span className={isDark ? 'text-zinc-200' : 'font-semibold text-zinc-900'}>
                {user.credits_remaining.toFixed(1)}
              </span>{' '}
              / {user.credits_minutes} menit
            </div>
          </div>

          <div className="p-1.5 text-xs">
            {[
              { to: '/dashboard', label: 'Dashboard Proyek', icon: FolderKanban },
              { to: '/pengaturan', label: 'Pengaturan & AI Key', icon: Settings },
              { to: '/billing', label: 'Tagihan & Invoice', icon: CreditCard },
              { to: '/harga', label: 'Upgrade Paket', icon: Tag },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setOpen(false)}
                  className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 transition ${
                    isDark
                      ? 'text-zinc-300 hover:bg-zinc-900 hover:text-white'
                      : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 text-zinc-400" />
                  {item.label}
                </Link>
              );
            })}
          </div>

          <div className={`border-t p-1.5 ${isDark ? 'border-zinc-800/90' : 'border-zinc-100'}`}>
            <button
              type="button"
              onClick={handleLogout}
              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition ${
                isDark
                  ? 'text-rose-400 hover:bg-rose-500/10 hover:text-rose-300'
                  : 'text-rose-600 hover:bg-rose-50 hover:text-rose-700'
              }`}
            >
              <LogOut className="h-3.5 w-3.5" />
              Keluar (Log Out)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
