// Phase 8: lesson review for the admin (Kamakshi): status, AI check, links, item coverage; approve or flag.
// All lessons for the Phase 10 study's skills must be approved before Phase 10.
import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import LessonCard from './LessonCard.jsx';

const TONE = { approved: 'bg-sage-tint text-sage-ink', ai_checked: 'bg-mocha/40 text-masala', flagged: 'bg-flour text-ink ring-1 ring-warn', failed: 'bg-flour text-ash' };

function Row({ l, onChange }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function act(path, body) {
    setBusy(true);
    setError('');
    try {
      onChange((await api(`/admin/lessons/${l._id}/${path}`, { method: 'POST', body })).lesson);
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }
  const ok = l.links.filter((x) => x.ok);
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2">
          <b className="text-ink">{l.name}</b>
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${TONE[l.status]}`}>{l.status.replace('_', ' ')}</span>
          {l.writer?.lastResort && <span className="text-xs text-ash-page">backup model</span>}
        </span>
        <span className="flex flex-wrap gap-2">
          {['ai_checked', 'edited', 'flagged'].includes(l.status) && (
            <button disabled={busy} onClick={() => act('approve', {})} className="rounded-btn bg-masala px-3 py-1.5 text-xs font-semibold text-card disabled:opacity-50">
              Approve
            </button>
          )}
          {['ai_checked', 'edited', 'approved'].includes(l.status) && (
            <button
              disabled={busy}
              onClick={() => {
                const reason = window.prompt('Why flag this lesson? (it will no longer be shown to students)');
                if (reason) act('flag', { reason });
              }}
              className="rounded-btn border-[1.5px] border-masala px-3 py-1.5 text-xs font-semibold text-masala disabled:opacity-50"
            >
              Flag
            </button>
          )}
          <button onClick={() => setOpen((o) => !o)} className="text-xs font-medium text-ash-page hover:text-ink">
            {open ? '▾ hide' : '▸ read'}
          </button>
        </span>
      </div>
      <p className="mt-1 text-xs text-ash-page">
        v{l.version} · writer {l.writer?.model} · check {l.check?.passed ? 'passed' : 'not passed'} ({l.check?.model}) · links {ok.length} ok of{' '}
        {l.links.length} · items covered {l.coverage.covered}/{l.coverage.items}
        {l.flaggedReason && ` · flagged: ${l.flaggedReason}`}
      </p>
      {error && <p className="text-xs text-error">{error}</p>}
      {open && (
        <div className="mt-2 space-y-2">
          {l.check?.notes && <p className="rounded-btn bg-flour p-2 text-xs text-ink">AI check notes: {l.check.notes}</p>}
          <LessonCard lesson={{ ...l, note: null, links: ok.map((x) => ({ url: x.finalUrl || x.url, title: x.title, host: x.host })) }} />
          <LessonCard lesson={{ ...l, note: null, links: [] }} kind="simpler" />
          {l.links.some((x) => !x.ok) && (
            <ul className="text-xs text-ash-page">
              {l.links.filter((x) => !x.ok).map((x) => (
                <li key={x.url}>
                  rejected: {x.url} ({x.reason})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}

export default function AdminLessons() {
  const [lessons, setLessons] = useState(null);
  const [arms, setArms] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('/admin/lessons')
      .then((d) => setLessons(d.lessons))
      .catch((e) => setError(e.message));
    api('/admin/study-arms')
      .then(setArms)
      .catch(() => {});
  }, []);
  if (error) return <p className="text-sm text-error">{error}</p>;
  if (!lessons) return null;
  const replace = (nl) => setLessons((ls) => ls.map((l) => (l._id === nl._id ? { ...l, ...nl } : l)));
  const approved = lessons.filter((l) => l.status === 'approved').length;
  return (
    <div className="rounded-card border border-line bg-card p-6">
      <h2 className="text-xl">Lessons</h2>
      <p className="mt-1 text-xs text-ash-page">
        {approved} of {lessons.length} approved. Every lesson for the Phase 10 study's skills must be approved first. Study arms:{' '}
        <b>{arms?.on ? `on (${arms.assignments.length} skill groups assigned)` : 'off (everyone gets teach-first)'}</b>.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {lessons.map((l) => (
          <Row key={l._id} l={l} onChange={replace} />
        ))}
        {!lessons.length && <li className="py-2 text-sm text-ash-page">No lessons yet (npm run lessons:write).</li>}
      </ul>
    </div>
  );
}
