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
    <header className="sticky top-0 z-50 border-b border-zinc-800/80 bg-[#09090B]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="transition-opacity hover:opacity-80">
          <BrandMark />
        </Link>

        <nav className="hidden items-center gap-6 text-[13px] text-zinc-400 md:flex">
          {isLanding ? (
            <>
              <a href="#preview" className="transition-colors hover:text-zinc-100">
                Studio
              </a>
              <a href="#kemampuan" className="transition-colors hover:text-zinc-100">
                Fitur
              </a>
              <a href="#harga" className="transition-colors hover:text-zinc-100">
                Harga
              </a>
              <a href="#faq" className="transition-colors hover:text-zinc-100">
                FAQ
              </a>
            </>
          ) : (
            <>
              <Link to="/" className="transition-colors hover:text-zinc-100">
                Beranda
              </Link>
              <Link to="/harga" className="transition-colors hover:text-zinc-100">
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
                className="rounded-lg bg-white px-3.5 py-1.5 text-[13px] font-medium text-zinc-950 transition hover:bg-zinc-200"
              >
                Dashboard
              </Link>
              <UserMenu />
            </>
          ) : (
            <>
              <Link
                to="/masuk"
                className="rounded-lg px-3 py-1.5 text-[13px] text-zinc-400 transition hover:text-white"
              >
                Masuk
              </Link>
              <Link
                to="/daftar"
                className="rounded-lg bg-white px-3.5 py-1.5 text-[13px] font-medium text-zinc-950 transition hover:bg-zinc-200"
              >
                Daftar
              </Link>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 md:hidden">
          {user && <UserMenu compact />}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-white"
            aria-label="Menu"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="border-t border-zinc-800/80 bg-[#09090B] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3 text-sm text-zinc-300">
            <Link to="/" onClick={() => setMobileOpen(false)} className="py-1">
              Beranda
            </Link>
            <Link to="/harga" onClick={() => setMobileOpen(false)} className="py-1">
              Harga
            </Link>
            <div className="mt-2 flex flex-col gap-2 border-t border-zinc-800 pt-3">
              {user ? (
                <>
                  <Link
                    to="/dashboard"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-white py-2 text-center text-xs font-medium text-zinc-950"
                  >
                    Dashboard Proyek
                  </Link>
                  <Link
                    to="/pengaturan"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-zinc-800 py-2 text-center text-xs text-zinc-200"
                  >
                    Pengaturan Akun
                  </Link>
                  <button
                    type="button"
                    onClick={handleMobileLogout}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 py-2 text-xs font-medium text-rose-300"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Keluar (Log Out)
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/masuk"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-zinc-800 py-2 text-center text-zinc-200"
                  >
                    Masuk
                  </Link>
                  <Link
                    to="/daftar"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-white py-2 text-center font-medium text-zinc-950"
                  >
                    Daftar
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
