import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, CreditCard, FolderKanban, LogOut, Settings, Tag } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function UserMenu({ compact = false }: { compact?: boolean }) {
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
        className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-zinc-800 font-mono text-[10px] font-semibold text-zinc-100">
          {initials}
        </span>
        {!compact && (
          <span className="hidden max-w-[110px] truncate text-xs font-medium text-zinc-200 sm:inline">
            {user.name}
          </span>
        )}
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-xl border border-zinc-800 bg-[#0D0D10] shadow-2xl">
          <div className="border-b border-zinc-800/90 px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <div className="truncate text-xs font-medium text-white">{user.name}</div>
              <span className="shrink-0 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {user.planDetails?.name || user.plan}
              </span>
            </div>
            <div className="mt-0.5 truncate text-[11px] text-zinc-500">{user.email}</div>
            <div className="mt-2 font-mono text-[10px] text-zinc-400">
              Sisa kredit: <span className="text-zinc-200">{user.credits_remaining.toFixed(1)}</span> /{' '}
              {user.credits_minutes} menit
            </div>
          </div>

          <div className="p-1.5 text-xs">
            <Link
              to="/dashboard"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
            >
              <FolderKanban className="h-3.5 w-3.5 text-zinc-500" />
              Dashboard Proyek
            </Link>
            <Link
              to="/pengaturan"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
            >
              <Settings className="h-3.5 w-3.5 text-zinc-500" />
              Pengaturan & AI Key
            </Link>
            <Link
              to="/billing"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
            >
              <CreditCard className="h-3.5 w-3.5 text-zinc-500" />
              Tagihan & Invoice
            </Link>
            <Link
              to="/harga"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
            >
              <Tag className="h-3.5 w-3.5 text-zinc-500" />
              Upgrade Paket
            </Link>
          </div>

          <div className="border-t border-zinc-800/90 p-1.5">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium text-rose-400 transition hover:bg-rose-500/10 hover:text-rose-300"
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
