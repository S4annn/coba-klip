import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';
import { UserMenu } from './UserMenu';

export function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isLanding = location.pathname === '/';

  const handleMobileLogout = async () => {
    setMobileOpen(false);
    await logout();
    navigate('/');
  };

  return (
    <header
      className="sticky top-0 z-50 border-b border-zinc-200/70 bg-white/90 backdrop-blur-md"
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <BrandMark tone="light" />
        </Link>

        <nav className="hidden items-center gap-6 text-[14px] font-medium text-zinc-600 md:flex">
          {isLanding ? (
            <>
              <a href="#studio" className="transition-colors hover:text-zinc-950">
                Studio
              </a>
              <a href="#cara-kerja" className="transition-colors hover:text-zinc-950">
                Cara kerja
              </a>
              <a href="#harga" className="transition-colors hover:text-zinc-950">
                Harga
              </a>
              <a href="#faq" className="transition-colors hover:text-zinc-950">
                FAQ
              </a>
            </>
          ) : (
            <>
              <Link to="/" className="transition-colors hover:text-zinc-950">
                Beranda
              </Link>
              <Link to="/harga" className="transition-colors hover:text-zinc-950">
                Harga
              </Link>
            </>
          )}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          {user ? (
            <>
              <Link
                to="/dashboard"
                className="rounded-lg bg-zinc-950 px-3.5 py-1.5 text-[14px] font-medium text-white transition hover:bg-zinc-800"
              >
                Dashboard
              </Link>
              <UserMenu tone="light" />
            </>
          ) : (
            <>
              <Link
                to="/masuk"
                className="rounded-lg px-3 py-1.5 text-[14px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-950"
              >
                Masuk
              </Link>
              <Link
                to="/daftar"
                className="rounded-lg border-2 border-ink bg-ink px-3.5 py-1.5 text-[14px] font-semibold text-white transition hover:bg-cut"
              >
                Coba gratis
              </Link>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          {user && <UserMenu compact tone="light" />}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="grid h-11 w-11 place-items-center rounded-md text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
            aria-label={mobileOpen ? 'Tutup menu' : 'Buka menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-zinc-200 bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1 text-[15px] text-zinc-800">
            {isLanding ? (
              <>
                {[
                  ['#cara-kerja', 'Cara kerja'],
                  ['#studio', 'Studio'],
                  ['#harga', 'Harga'],
                  ['#faq', 'FAQ'],
                ].map(([href, label]) => (
                  <a key={href} href={href} onClick={() => setMobileOpen(false)} className="flex min-h-11 items-center font-medium">
                    {label}
                  </a>
                ))}
              </>
            ) : (
              <>
                <Link to="/" onClick={() => setMobileOpen(false)} className="flex min-h-11 items-center font-medium">
                  Beranda
                </Link>
                <Link to="/harga" onClick={() => setMobileOpen(false)} className="flex min-h-11 items-center font-medium">
                  Harga
                </Link>
              </>
            )}
            <div className="mt-2 flex flex-col gap-2 border-t border-zinc-200 pt-3">
              {user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center justify-center rounded-lg bg-zinc-950 text-sm font-medium text-white"
                  >
                    Dashboard Proyek
                  </Link>
                  <Link
                    to="/pengaturan"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center justify-center rounded-lg border border-zinc-200 bg-white text-sm text-zinc-800"
                  >
                    Pengaturan &amp; AI Key
                  </Link>
                  <button
                    type="button"
                    onClick={handleMobileLogout}
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 text-sm font-medium text-rose-700"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Keluar
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/masuk"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center justify-center rounded-lg border border-zinc-200 bg-white text-sm font-medium text-zinc-800"
                  >
                    Masuk
                  </Link>
                  <Link
                    to="/daftar"
                    onClick={() => setMobileOpen(false)}
                    className="flex min-h-11 items-center justify-center rounded-lg bg-orange-600 text-sm font-semibold text-white"
                  >
                    Coba gratis
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
