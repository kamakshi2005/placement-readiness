import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';

// Phase 6: "Delete my data" (analyses, interviews, answers, scores, mastery; the account optionally)
export default function Account() {
  const { user, setUser } = useAuth();
  const navigate = useNavigate();
  const [deleteAccount, setDeleteAccount] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  async function remove(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/auth/me/data', { method: 'DELETE', body: { confirm, deleteAccount } });
      if (r.accountDeleted) {
        setUser(null);
        navigate('/login', { replace: true });
        return;
      }
      setDone(r.deleted);
      setConfirm('');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-card border border-line bg-card p-6">
        <h1 className="text-3xl">Account</h1>
        <p className="mt-1 text-sm text-ash-page">
          {user.name} · {user.isDemo ? 'temporary demo account' : user.email}
        </p>
      </div>

      <form onSubmit={remove} className="rounded-card border border-error/40 bg-card p-6">
        <h2 className="text-xl">Delete my data</h2>
        <p className="mt-1 text-sm text-ash-page">
          Permanently deletes your resume analyses (incl. the stored resume text with contact details removed), interviews, answers,
          scores and skill mastery from this app's database. This cannot be undone. Text already sent to the AI provider (Google Gemini) is
          outside this app's control.
        </p>
        {user.role !== 'admin' && (
          <label className="mt-3 flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={deleteAccount} onChange={(e) => setDeleteAccount(e.target.checked)} />
            Also delete my account (log out and remove my name, email and password)
          </label>
        )}
        <label className="mt-3 block text-sm">
          <span className="text-ink">Type DELETE to confirm</span>
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
            className="mt-1 w-48 rounded-btn border border-mocha bg-white px-3.5 py-2.5 outline-none focus:border-error focus:ring-1 focus:ring-error"
          />
        </label>
        {error && <p className="mt-2 text-sm text-error">{error}</p>}
        {done && (
          <p className="mt-2 text-sm text-sage-ink">
            Deleted {done.analyses} analyses, {done.interviews} interviews, {done.answers} answers and {done.mastery} skill records.
          </p>
        )}
        <button
          type="submit"
          disabled={busy || confirm !== 'DELETE'}
          className="mt-4 rounded-btn bg-error px-4 py-2 text-sm font-medium text-card hover:bg-error/90 disabled:opacity-50"
        >
          {busy ? 'Deleting…' : deleteAccount ? 'Delete my data and account' : 'Delete my data'}
        </button>
      </form>
    </div>
  );
}
