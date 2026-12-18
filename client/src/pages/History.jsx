import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { plural } from '../lib/format.js';
import SkillMasteryPanel from '../components/SkillMasteryPanel.jsx';
import HrCard from '../components/HrCard.jsx';
import { Card, Notice, PageHeader, Pill } from '../components/ui/index.jsx';

// Phase 7 (C5): everything you did, newest first, plus how each skill's estimate moved over time.
const STATUS = { in_progress: ['continue', 'mocha'], completed: ['completed', 'sage'], abandoned: ['ended early', 'outline'] };

/** Phase 9: the 8 HR guides, each can be opened here (counts as seen: the next session offers it as a refresher) */
function HrGuides() {
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(null); // { id, card, draft, name }
  const [error, setError] = useState('');
  useEffect(() => {
    api('/hr/status').then(setStatus).catch(() => {});
  }, []);
  if (!status?.open) return null;
  async function show(id) {
    if (open?.id === id) return setOpen(null);
    setError('');
    try {
      setOpen({ id, ...(await api(`/hr/cards/${id}`)) });
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <Card className="mt-5">
      <h2 className="text-xl">HR guides</h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {status.skills.map((s) => (
          <li key={s.id}>
            <button onClick={() => show(s.id)} className={`rounded-btn border px-3 py-1.5 text-sm ${open?.id === s.id ? 'border-masala bg-flour text-ink' : 'border-line text-masala hover:bg-flour'}`}>
              {s.name}
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-sm text-error">{error}</p>}
      {open && (
        <div className="mt-4">
          <HrCard name={open.name} card={open.card} draft={open.draft} />
        </div>
      )}
    </Card>
  );
}

export default function History() {
  const [analyses, setAnalyses] = useState(null);
  const [interviews, setInterviews] = useState(null);
  const [aptitude, setAptitude] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/analysis')
      .then((d) => setAnalyses(d.analyses))
      .catch((e) => setError(e.message));
    api('/aptitude/sessions')
      .then((d) => setAptitude(d.sessions))
      .catch((e) => setError(e.message));
    api('/interviews')
      .then((d) => setInterviews(d.interviews))
      .catch((e) => setError(e.message));
  }, []);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="History">Your aptitude sessions, technical practice, interviews and analyses, newest first, and how each skill's estimate has moved.</PageHeader>
      {error && <Notice tone="error">{error}</Notice>}

      <Card>
        <h2 className="text-xl">Sessions and interviews</h2>
        {!interviews && !error && <p className="mt-3 text-sm text-ash">Loading…</p>}
        {interviews?.length === 0 && <p className="mt-3 text-sm text-ash">Nothing yet. Your practice sessions will be listed here.</p>}
        {interviews?.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {interviews.map((iv) => {
              const [label, tone] = STATUS[iv.status] || [iv.status, 'outline'];
              return (
                <li key={iv._id}>
                  <Link to={`/interview/${iv._id}`} className="flex items-center justify-between gap-4 rounded-btn px-1 py-3 no-underline hover:bg-flour">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">
                        {iv.adaptive?.domain === 'hr' ? (
                          'HR practice'
                        ) : (
                          <>
                            {iv.mode === 'adaptive' ? (iv.adaptive?.goal === 'assess' ? 'Technical assessment' : 'Technical practice') : 'Mock interview'} ·{' '}
                            {iv.jdTitle || 'Untitled job'}
                          </>
                        )}
                      </p>
                      <p className="text-xs text-ash">
                        {new Date(iv.createdAt).toLocaleDateString()} · {plural(iv.total, iv.adaptive?.domain === 'hr' ? 'answer' : 'question')}
                        {iv.mode !== 'adaptive' && ` · ${iv.mode === 'gap' ? 'gap-focused' : iv.mode}`}
                      </p>
                    </div>
                    <Pill tone={tone}>{iv.status === 'in_progress' ? `continue (Q${iv.currentIndex + 1})` : label}</Pill>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="text-xl">Aptitude sessions</h2>
        {aptitude?.length === 0 && <p className="mt-3 text-sm text-ash">No aptitude sessions yet.</p>}
        {aptitude?.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {aptitude.map((s) => (
              <li key={s._id}>
                <Link to={`/aptitude/${s._id}`} className="flex items-center justify-between gap-4 rounded-btn px-1 py-3 no-underline hover:bg-flour">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">Aptitude · {s.topics.join(', ') || (s.focus ? 'one topic' : 'just started')}</p>
                    <p className="text-xs text-ash">
                      {new Date(s.createdAt).toLocaleDateString()} ·{' '}
                      {s.status === 'in_progress' ? `${s.answered} of ${s.total} answered` : `${s.correct} of ${plural(s.answered, 'answer')} right`}
                    </p>
                  </div>
                  <Pill tone={s.status === 'in_progress' ? 'mocha' : 'sage'}>{s.status === 'in_progress' ? 'continue' : 'completed'}</Pill>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <SkillMasteryPanel chart />
      <HrGuides />

      <Card>
        <h2 className="text-xl">Resume analyses</h2>
        {analyses?.length === 0 && <p className="mt-3 text-sm text-ash">No analyses yet.</p>}
        {analyses?.length > 0 && (
          <ul className="mt-3 divide-y divide-line">
            {analyses.map((a) => (
              <li key={a._id}>
                <Link to={`/analysis/${a._id}`} className="flex items-center justify-between gap-4 rounded-btn px-1 py-3 no-underline hover:bg-flour">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{a.jdTitle || 'Untitled job'}</p>
                    <p className="text-xs text-ash">
                      {new Date(a.createdAt).toLocaleDateString()} · {a.counts.matched} matched · {a.counts.partial} partial · {a.counts.missing} missing
                    </p>
                  </div>
                  <span className="shrink-0 text-sm text-ash">match {a.matchScore}%</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
