import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import AdminLessons from '../components/AdminLessons.jsx';
import AdminHr from '../components/AdminHr.jsx';

// Admin home: today's AI usage per model against the free-tier daily limits.
// (The study-group page from the dropped classmate study, StudyGroupsAdmin.jsx, is intentionally
// not linked anymore — its code and API are kept but not built on.)
export default function AdminHome() {
  const [usage, setUsage] = useState(null);
  const [items, setItems] = useState(null);
  const [jobs, setJobs] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/admin/ai-usage')
      .then(setUsage)
      .catch((e) => setError(e.message));
    api('/admin/item-stats')
      .then(setItems)
      .catch((e) => setError(e.message));
    api('/admin/jobs')
      .then(setJobs)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="space-y-4">
      <div className="rounded-card border border-line bg-card p-6">
        <h1 className="text-3xl">Admin</h1>
        <p className="mt-1 text-sm text-ash-page">AI usage today against the free-tier daily limits.</p>
        {usage && (
          <p className="mt-2 text-xs text-ash-page">
            Quota day {usage.day} (Pacific time) · resets in {usage.resetsIn} · AI mode: <b>{usage.mode}</b>
          </p>
        )}
      </div>
      {error && <p className="text-sm text-error">{error}</p>}
      <AdminLessons />
      <AdminHr />
      {jobs && (
        <div className="rounded-card border border-line bg-card p-6">
          <h2 className="text-xl">Background jobs</h2>
          <p className="mt-1 text-xs text-ash-page">Finished jobs are kept for 7 days.</p>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">
            {jobs.counts.map((c) => (
              <li key={`${c.type}-${c.status}`} className="rounded bg-flour px-2 py-1 tabular-nums text-ink">
                {c.type} · {c.status}: <b>{c.n}</b>
              </li>
            ))}
            {!jobs.counts.length && <li className="text-ash-page">No jobs yet.</li>}
          </ul>
          {jobs.failures.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-ink">
              {jobs.failures.map((f) => (
                <li key={f._id}>
                  <span className={f.status === 'failed' ? 'text-error' : 'text-warn'}>{f.status}</span> · {f.type} ·{' '}
                  {new Date(f.updatedAt).toLocaleString()} · {f.lastError}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {items && (
        <div className="rounded-card border border-line bg-card p-6">
          <h2 className="text-xl">Item bank by difficulty</h2>
          <p className="mt-1 text-xs text-ash-page">
            If the difficulty labels mean something, the mean score should fall from easy to medium to hard.
          </p>
          <table className="mt-3 text-sm">
            <thead>
              <tr className="text-left text-xs text-ash-page">
                <th className="pr-6 font-medium">Level</th>
                <th className="pr-6 font-medium">Items (active)</th>
                <th className="pr-6 font-medium">Answers</th>
                <th className="font-medium">Mean score</th>
              </tr>
            </thead>
            <tbody>
              {items.levels.map((l) => (
                <tr key={l.level}>
                  <td className="pr-6 text-ink">{l.level}</td>
                  <td className="pr-6 tabular-nums text-ink">
                    {l.items} ({l.active})
                  </td>
                  <td className="pr-6 tabular-nums text-ink">{l.answers}</td>
                  <td className="tabular-nums text-ink">{l.meanScore == null ? '–' : Math.round(l.meanScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.recentFailures.length > 0 && (
            <>
              <p className="mt-4 text-xs font-medium uppercase tracking-wide text-ash-page">Recent items that failed the quality check</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-ash-page">
                {items.recentFailures.map((f, i) => (
                  <li key={i}>
                    {f.skill} ({f.level}): {f.notes}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {usage && (
        <div className="overflow-hidden rounded-card border border-line bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-flour text-ash-page">
                <tr>
                  <th className="px-4 py-2 font-medium">Model</th>
                  <th className="px-4 py-2 font-medium">Used today</th>
                  <th className="px-4 py-2 font-medium">Left</th>
                  <th className="px-4 py-2 font-medium">Per minute</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {usage.models.map((m) => {
                  const pct = m.used / m.limit;
                  return (
                    <tr key={m.model}>
                      <td className="px-4 py-2 font-mono text-xs text-ink">{m.model}</td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded bg-flour">
                            <div
                              className={`h-full ${m.exhausted || pct >= 0.9 ? 'bg-error' : pct >= 0.6 ? 'bg-warn' : 'bg-masala'}`}
                              style={{ width: `${Math.min(100, m.exhausted ? 100 : pct * 100)}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-ink">
                            {m.used} / {m.limit}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2 tabular-nums text-ink">
                        {m.exhausted ? <span className="text-error">used up (Google)</span> : m.remaining}
                      </td>
                      <td className="px-4 py-2 tabular-nums text-ash-page">{m.rpm}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
