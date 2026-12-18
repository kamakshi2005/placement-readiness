import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { plural, masteryText, rangeHint } from '../lib/format.js';
import LessonCard from './LessonCard.jsx';

const STATUS = {
  not_yet: { label: 'not yet', cls: 'border border-line bg-card text-ash' },
  developing: { label: 'developing', cls: 'bg-mocha/40 text-masala' },
  confirming: { label: 'likely mastered, not yet confirmed (one confirming question in your next practice session)', cls: 'bg-mocha/40 text-masala' },
  mastered: { label: 'mastered', cls: 'bg-sage-tint text-sage-ink' },
};
const PRIOR_SOURCE = {
  missing: 'not on your resume',
  partial: 'a related skill is on your resume',
  matched: 'on your resume',
  unknown: 'not in your resume–JD analysis',
  aptitude: 'every aptitude topic starts here',
};
const pct = (x) => `${Math.round(x * 100)}%`;

/** Why this weight: the parts that made an answer count less than a full answer */
function weightNote(e) {
  const w = e.weightParts;
  const notes = [];
  if (w.confidence < 0.995) notes.push(`score confidence ${w.confidence.toFixed(2)}`);
  if (w.share < 1) notes.push('question tested 2 skills');
  if (w.skipped < 1) notes.push(e.correct != null ? 'time ran out (counted as wrong, half weight)' : 'skipped (counted as 0, half weight)');
  if (w.repeat < 1) notes.push('repeat of a question you had seen the answer to');
  if (w.reliability != null && w.reliability < 1) notes.push(`AI-scored, trusted ×${w.reliability}`);
  // Phase 7: one AI-scored answer can change the odds of "mastered" by at most × / ÷ cap
  const odds = (p) => p / (1 - p);
  if (e.cap && e.pBefore > 0 && e.pBefore < 1 && e.pAfter > 0 && e.pAfter < 1) {
    const f = odds(e.pAfter) / odds(e.pBefore);
    if (Math.abs(Math.log(f)) >= Math.log(e.cap) - 1e-6 && !e.learnBefore) notes.push(`capped: one answer moves the odds at most ×${e.cap}`);
  }
  return notes.length ? notes.join(' · ') : 'full weight';
}

/** Small line chart of the estimate after each answer (starting estimate first). Plain SVG, chart colour. */
function Sparkline({ s }) {
  const pts = [s.prior, ...s.evidence.map((e) => e.pAfter)];
  if (pts.length < 2) return null;
  const W = 160;
  const H = 36;
  const x = (i) => (i / (pts.length - 1)) * (W - 4) + 2;
  const y = (p) => H - 2 - p * (H - 4);
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="shrink-0" role="img" aria-label={`${s.name}: ${pts.map((p) => pct(p)).join(', ')}`}>
      <line x1="2" x2={W - 2} y1={y(0.95)} y2={y(0.95)} className="stroke-sage" strokeDasharray="3 3" strokeWidth="1" />
      <polyline points={pts.map((p, i) => `${x(i)},${y(p)}`).join(' ')} fill="none" className="stroke-chart" strokeWidth="2" strokeLinejoin="round" />
      {pts.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p)} r="2.5" className="fill-chart" />
      ))}
    </svg>
  );
}

/** Phase 8: "Open the lesson" for technical skills that have one (not for practice-only study skills) */
function LessonToggle({ skill }) {
  const [lesson, setLesson] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  async function toggle() {
    if (!open && !lesson) {
      try {
        setLesson((await api(`/lessons/${encodeURIComponent(skill)}`)).lesson);
      } catch (e) {
        return setError(e.message);
      }
    }
    setOpen((o) => !o);
  }
  return (
    <>
      <button onClick={toggle} className="font-medium text-masala hover:text-ink" aria-expanded={open}>
        {open ? '▾ hide the lesson' : '▸ open the lesson'}
      </button>
      {error && <span className="text-error">{error}</span>}
      {open && lesson && (
        <div className="mt-2 w-full">
          <LessonCard lesson={lesson} />
        </div>
      )}
    </>
  );
}

function SkillRow({ s, masteredAt, chart, hasLesson }) {
  const [open, setOpen] = useState(false);
  const st = STATUS[s.status];
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="font-medium text-ink">{s.name}</span>
          <span className={`rounded px-2 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span>
        </div>
        <span className="flex items-center gap-3 text-sm text-ink">
          {chart && <Sparkline s={s} />}
          <b>{masteryText(s.p, s.range)}</b>
        </span>
      </div>

      {/* bar: filled = P(mastered); outlined band = range; tick = mastery threshold */}
      <div className="relative mt-2 h-2.5 rounded bg-track" aria-hidden="true">
        <div className="absolute inset-y-0 left-0 rounded bg-masala" style={{ width: pct(s.p) }} />
        <div
          className="absolute -inset-y-0.5 rounded border border-masala"
          style={{ left: pct(s.range.low), width: `calc(${pct(s.range.high)} - ${pct(s.range.low)})` }}
        />
        <div className="absolute -inset-y-1 w-px bg-sage" style={{ left: pct(masteredAt) }} title={`mastered at ${pct(masteredAt)}`} />
      </div>

      {rangeHint(s) && <p className="mt-1 text-xs text-ash">{rangeHint(s)}</p>}
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-ash-page">
        <span>
          Based on {plural(s.answers, 'answer')}
          {s.uncertainAnswers > 0 && `, ${s.uncertainAnswers} with a less certain score`} · started at {pct(s.prior)} ({PRIOR_SOURCE[s.priorSource]})
        </span>
        <span className="flex flex-wrap items-center gap-3">
          <button onClick={() => setOpen((o) => !o)} className="font-medium text-ash-page hover:text-ink" aria-expanded={open}>
            {open ? '▾ hide why' : '▸ why'}
          </button>
        </span>
      </div>
      {hasLesson && (
        <div className="mt-1 flex flex-wrap text-xs">
          <LessonToggle skill={s.skill} />
        </div>
      )}

      {open && (
        <ol className="mt-2 space-y-1.5 rounded-btn bg-flour p-3 text-xs text-ink">
          {s.evidence.map((e, i) => (
            <li key={i}>
              {e.learnBefore && (
                <div className="text-ash-page">
                  ↳ {e.learnBefore === true ? 'learning since your last interview' : 'learning from feedback or a lesson'}: {pct(e.pBefore)} before this answer
                </div>
              )}
              <span className="font-medium">{e.correct != null ? (e.status === 'timed_out' ? 'time ran out' : e.correct ? 'right' : 'not quite') : `score ${e.score}`}</span> on "{e.question.length > 90 ? `${e.question.slice(0, 90)}…` : e.question}" — counted ×
              {e.weight.toFixed(2)} ({weightNote(e)}) — <span className="tabular-nums">{pct(e.pBefore)} → {pct(e.pAfter)}</span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

export default function SkillMasteryPanel({ chart = false }) {
  const [data, setData] = useState(null);
  const [lessons, setLessons] = useState(new Set());
  const [error, setError] = useState('');

  useEffect(() => {
    api('/mastery?refresh=1')
      .then((d) => {
        // Phase 9: practice-only HR skills have no estimate (P stays at the start); they are shown on the HR round instead
        d = { ...d, skills: d.skills.filter((s) => !(s.domain === 'hr' && s.practiceOnly)) };
        setData(d);
        const tech = d.skills.filter((s) => (s.domain || 'technical') === 'technical').map((s) => s.skill);
        if (tech.length)
          api(`/lessons?skills=${encodeURIComponent(tech.join(','))}`)
            .then((r) => setLessons(new Set(r.skills)))
            .catch(() => {}); // lessons are optional here
      })
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="text-sm text-error">{error}</p>;
  if (!data || !data.skills.length) return null; // nothing to show before the first scored interview

  return (
    <div className="rounded-card border border-line bg-card p-6">
      <h2 className="text-xl">Your skills</h2>
      <p className="mt-1 text-xs text-ash-page">
        How likely it is that you have mastered each skill and aptitude topic, from your answers (Bayesian Knowledge Tracing). The range
        shows how much this depends on the model's assumptions; it narrows as you answer more. Weakest first.
      </p>
      <ul className="mt-2 divide-y divide-line">
        {data.skills.map((s) => (
          <SkillRow key={s.skill} s={s} masteredAt={data.masteredAt} chart={chart} hasLesson={lessons.has(s.skill)} />
        ))}
      </ul>
    </div>
  );
}
