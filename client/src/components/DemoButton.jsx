import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

// "Try the demo": a temporary account with fictional data (resume analysis, a scored interview, mastery
// history). No password; it expires after 24 hours.
export default function DemoButton() {
  const { config, startDemo } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!config.demo) return null;

  async function go() {
    setBusy(true);
    setError('');
    try {
      await startDemo();
      navigate('/', { replace: true });
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <div className="mt-6 border-t border-slate-200 pt-4">
      <button
        onClick={go}
        disabled={busy}
        className="w-full rounded-md border border-slate-900 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100 disabled:opacity-60"
      >
        {busy ? 'Preparing your demo…' : 'Try the demo (no sign-up)'}
      </button>
      <p className="mt-2 text-center text-xs text-slate-500">Fictional data · your own temporary copy · deleted after 24 h</p>
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
