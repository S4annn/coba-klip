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
      className={`sticky top-0 z-50 backdrop-blur-md ${
        isLanding ? 'dark-nav border-b border-white/8 bg-night/80' : 'bg-paper/85'
      }`}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <BrandMark tone={isLanding ? 'dark' : 'light'} />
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
            className="rounded-md p-1.5 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950"
            aria-label="Menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-zinc-200 bg-[#EEF0F4] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3 text-sm text-zinc-700">
            <Link to="/" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
              Beranda
            </Link>
            <Link to="/harga" onClick={() => setMobileOpen(false)} className="py-1 font-medium">
              Harga
            </Link>
            <div className="mt-2 flex flex-col gap-2 border-t border-zinc-200 pt-3">
              {user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-zinc-950 py-2 text-center text-xs font-medium text-white"
                  >
                    Dashboard Proyek
                  </Link>
                  <Link
                    to="/pengaturan"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-zinc-200 bg-white py-2 text-center text-xs text-zinc-800"
                  >
                    Pengaturan &amp; AI Key
                  </Link>
                  <button
                    type="button"
                    onClick={handleMobileLogout}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 py-2 text-xs font-medium text-rose-700"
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
                    className="rounded-lg border border-zinc-200 bg-white py-2 text-center text-xs font-medium text-zinc-800"
                  >
                    Masuk
                  </Link>
                  <Link
                    to="/daftar"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-orange-600 py-2 text-center text-xs font-medium text-white"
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
