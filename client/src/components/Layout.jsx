import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { Logo, Pill } from './ui/index.jsx';

const NAV = [
  { to: '/', label: 'Journey', end: true },
  { to: '/practice', label: 'Practice' },
  { to: '/history', label: 'History' },
];

/** Name menu: the name ONCE (Phase 7, B5: it used to read "Admin Admin"), an admin pill, then the links */
function UserMenu({ user, onLogout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const initial = (user?.name || '?').trim()[0]?.toUpperCase();
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-full border border-line bg-card py-1 pl-1 pr-3 text-sm text-ink hover:border-mocha"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-masala text-xs font-semibold text-card">{initial}</span>
        <span className="hidden max-w-[10rem] truncate sm:inline">{user?.name}</span>
        {user?.role === 'admin' && <Pill tone="mocha">admin</Pill>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-2 w-48 overflow-hidden rounded-btn border border-line bg-card py-1 text-sm">
          <p className="truncate px-4 py-2 text-xs text-ash">{user?.isDemo ? 'Demo account' : user?.email}</p>
          {!user?.isDemo && (
            <Link role="menuitem" to="/analyze" className="block px-4 py-2 text-ink hover:bg-flour">New resume analysis</Link>
          )}
          <Link role="menuitem" to="/account" className="block px-4 py-2 text-ink hover:bg-flour">Account and data</Link>
          {user?.role === 'admin' && (
            <Link role="menuitem" to="/admin" className="block px-4 py-2 text-ink hover:bg-flour">Admin</Link>
          )}
          <button role="menuitem" type="button" onClick={onLogout} className="block w-full px-4 py-2 text-left text-ink hover:bg-flour">
            Log out
          </button>
        </div>
      )}
    </div>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-flour">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/" aria-label="MasteryLens home">
            <Logo />
          </Link>
          <nav className="order-3 flex w-full gap-1 text-sm sm:order-2 sm:w-auto" aria-label="Main">
            {NAV.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `rounded-full px-4 py-1.5 font-medium ${isActive ? 'bg-masala text-card' : 'text-masala hover:bg-flour'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
          <div className="order-2 sm:order-3">
            <UserMenu user={user} onLogout={handleLogout} />
          </div>
        </div>
      </header>
      {user?.isDemo && (
        <div className="border-b border-line bg-mocha/40 px-4 py-2 text-center text-xs text-masala">
          Demo account with sample data · expires {new Date(user.demoExpiresAt).toLocaleString()} · new analyses and fixed interviews are
          turned off
        </div>
      )}
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
