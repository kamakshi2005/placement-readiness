import { Link, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3">
          <Link to="/" className="font-semibold text-slate-900">
            Placement Readiness
          </Link>
          <nav className="flex items-center gap-4 text-sm">
            {!user?.isDemo && (
              <Link to="/analyze" className="text-slate-600 hover:text-slate-900">
                Analyze
              </Link>
            )}
            {user?.role === 'admin' && (
              <Link to="/admin" className="text-slate-600 hover:text-slate-900">
                Admin
              </Link>
            )}
            <Link to="/account" className="text-slate-500 hover:text-slate-900" title="Account and data">
              {user?.name}
            </Link>
            <button
              onClick={handleLogout}
              className="rounded-md border border-slate-300 px-3 py-1 text-slate-700 hover:bg-slate-100"
            >
              Log out
            </button>
          </nav>
        </div>
      </header>
      {user?.isDemo && (
        <div className="bg-sky-50 px-4 py-2 text-center text-xs text-sky-900">
          Demo account with fictional data · expires {new Date(user.demoExpiresAt).toLocaleString()} · new analyses and fixed interviews
          are turned off
        </div>
      )}
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
