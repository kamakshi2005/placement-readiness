import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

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
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">Admin</h1>
        <p className="mt-1 text-sm text-slate-500">AI usage today against the free-tier daily limits.</p>
        {usage && (
          <p className="mt-2 text-xs text-slate-500">
            Quota day {usage.day} (Pacific time) · resets in {usage.resetsIn} · AI mode: <b>{usage.mode}</b>
          </p>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {jobs && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-semibold text-slate-900">Background jobs</h2>
          <p className="mt-1 text-xs text-slate-500">Finished jobs are kept for 7 days.</p>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">
            {jobs.counts.map((c) => (
              <li key={`${c.type}-${c.status}`} className="rounded bg-slate-100 px-2 py-1 tabular-nums text-slate-700">
                {c.type} · {c.status}: <b>{c.n}</b>
              </li>
            ))}
            {!jobs.counts.length && <li className="text-slate-500">No jobs yet.</li>}
          </ul>
          {jobs.failures.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-slate-700">
              {jobs.failures.map((f) => (
                <li key={f._id}>
                  <span className={f.status === 'failed' ? 'text-red-700' : 'text-amber-700'}>{f.status}</span> · {f.type} ·{' '}
                  {new Date(f.updatedAt).toLocaleString()} · {f.lastError}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {items && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="font-semibold text-slate-900">Item bank by difficulty</h2>
          <p className="mt-1 text-xs text-slate-500">
            If the difficulty labels mean something, the mean score should fall from easy to medium to hard.
          </p>
          <table className="mt-3 text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="pr-6 font-medium">Level</th>
                <th className="pr-6 font-medium">Items (active)</th>
                <th className="pr-6 font-medium">Answers</th>
                <th className="font-medium">Mean score</th>
              </tr>
            </thead>
            <tbody>
              {items.levels.map((l) => (
                <tr key={l.level}>
                  <td className="pr-6 text-slate-800">{l.level}</td>
                  <td className="pr-6 tabular-nums text-slate-700">
                    {l.items} ({l.active})
                  </td>
                  <td className="pr-6 tabular-nums text-slate-700">{l.answers}</td>
                  <td className="tabular-nums text-slate-800">{l.meanScore == null ? '–' : Math.round(l.meanScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.recentFailures.length > 0 && (
            <>
              <p className="mt-4 text-xs font-medium uppercase tracking-wide text-slate-500">Recent items that failed the quality check</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-slate-600">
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
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2 font-medium">Model</th>
                  <th className="px-4 py-2 font-medium">Used today</th>
                  <th className="px-4 py-2 font-medium">Left</th>
                  <th className="px-4 py-2 font-medium">Per minute</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usage.models.map((m) => {
                  const pct = m.used / m.limit;
                  return (
                    <tr key={m.model}>
                      <td className="px-4 py-2 font-mono text-xs text-slate-800">{m.model}</td>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-24 overflow-hidden rounded bg-slate-100">
                            <div
                              className={`h-full ${m.exhausted || pct >= 0.9 ? 'bg-red-500' : pct >= 0.6 ? 'bg-amber-500' : 'bg-slate-600'}`}
                              style={{ width: `${Math.min(100, m.exhausted ? 100 : pct * 100)}%` }}
                            />
                          </div>
                          <span className="tabular-nums text-slate-700">
                            {m.used} / {m.limit}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-2 tabular-nums text-slate-700">
                        {m.exhausted ? <span className="text-red-700">used up (Google)</span> : m.remaining}
                      </td>
                      <td className="px-4 py-2 tabular-nums text-slate-500">{m.rpm}</td>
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
