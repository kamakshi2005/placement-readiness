import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import SkillMasteryPanel from '../components/SkillMasteryPanel.jsx';
import { plural } from '../lib/format.js';

// Placeholder home — the real progress dashboard is Module 7
export default function Dashboard() {
  const { user } = useAuth();
  const [analyses, setAnalyses] = useState(null);
  const [interviews, setInterviews] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/analysis')
      .then((d) => setAnalyses(d.analyses))
      .catch((e) => setError(e.message));
    api('/interviews')
      .then((d) => setInterviews(d.interviews))
      .catch((e) => setError(e.message));
  }, []);

  const STATUS = { in_progress: 'in progress', completed: 'completed', abandoned: 'abandoned' };

  return (
    <div className="space-y-6">
      <div className="rounded-card border border-line bg-card p-6">
        <h1 className="text-3xl">Welcome, {user.name}</h1>
        <p className="mt-1 text-sm text-ash-page">
          {user.isDemo ? (
            <>Demo: open the ready-made analysis and the scored interview below, or start an adaptive practice from the analysis.</>
          ) : (
            <>
              Logged in as <span className="font-medium">{user.email}</span> · role: <span className="font-medium">{user.role}</span>
            </>
          )}
        </p>
        {!user.isDemo && (
          <Link
            to="/analyze"
            className="mt-4 inline-block rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner"
          >
            New resume–JD analysis
          </Link>
        )}
      </div>

      <SkillMasteryPanel />

      {interviews?.length > 0 && (
        <div className="rounded-card border border-line bg-card p-6">
          <h2 className="text-xl">Your interviews</h2>
          <ul className="mt-3 divide-y divide-line">
            {interviews.map((iv) => (
              <li key={iv._id}>
                <Link to={`/interview/${iv._id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-flour">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      Attempt {iv.attemptNumber} · {iv.jdTitle || 'Untitled job'}
                    </p>
                    <p className="text-xs text-ash-page">
                      {new Date(iv.createdAt).toLocaleDateString()} ·{' '}
                      {iv.mode === 'adaptive'
                        ? `adaptive ${iv.adaptive?.goal === 'assess' ? 'assessment' : 'practice'}`
                        : `${iv.phase} · ${iv.mode === 'gap' ? 'gap-focused' : iv.mode}`}{' '}
                      · {plural(iv.total, 'question')}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded px-2 py-0.5 text-xs font-medium ${
                      iv.status === 'in_progress'
                        ? 'bg-mocha/40 text-masala'
                        : iv.status === 'completed'
                          ? 'bg-sage-tint text-sage-ink'
                          : 'bg-flour text-ash-page'
                    }`}
                  >
                    {iv.status === 'in_progress' ? `continue (Q${iv.currentIndex + 1})` : STATUS[iv.status]}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="rounded-card border border-line bg-card p-6">
        <h2 className="text-xl">Your analyses</h2>
        {error && <p className="mt-3 text-sm text-error">{error}</p>}
        {!analyses && !error && <p className="mt-3 text-sm text-ash-page">Loading…</p>}
        {analyses?.length === 0 && <p className="mt-3 text-sm text-ash-page">No analyses yet. Start one to see your skill gaps.</p>}
        {analyses?.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {analyses.map((a) => (
              <li key={a._id}>
                <Link to={`/analysis/${a._id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-flour">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{a.jdTitle || 'Untitled job'}</p>
                    <p className="text-xs text-ash-page">
                      {new Date(a.createdAt).toLocaleDateString()} · {a.counts.matched} matched · {a.counts.partial} partial ·{' '}
                      {a.counts.missing} missing
                    </p>
                  </div>
                  <span className="shrink-0 text-lg font-semibold text-ink">{a.matchScore}%</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
