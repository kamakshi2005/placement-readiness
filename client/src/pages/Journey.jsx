import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { masteryText, plural, pct } from '../lib/format.js';
import { Button, Card, DarkPanel, MasteryBar, Notice, StatusPill, Pill } from '../components/ui/index.jsx';

// Phase 7 (C4): the Placement Journey (replaces the old dashboard). Layout: docs/design/journey.html.
// The order of the rounds is a RECOMMENDATION: every round opens at any time.

const NOTE_KEY = 'ml-note-careful-estimates-v1';
const today = () => new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const shortDate = (d) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Readiness({ r }) {
  return (
    <DarkPanel className="flex flex-1 basis-80 flex-col gap-2.5">
      <p className="text-sm text-ondark-2">Placement readiness</p>
      {r.value == null ? (
        <>
          <p className="font-display text-3xl leading-tight text-ondark">Not measured yet</p>
          <p className="text-sm text-ondark-2">Answer a few practice questions and your readiness appears here, with how sure we are.</p>
        </>
      ) : (
        <>
          <div className="flex items-baseline gap-3">
            <span className="font-display text-5xl leading-none text-ondark">{pct(r.value)}</span>
            {r.range && <span className="text-sm text-ondark-2">likely {Math.round(r.range.low * 100)}–{Math.round(r.range.high * 100)}%</span>}
          </div>
          <MasteryBar p={r.value} range={r.range} dark compact />
        </>
      )}
      <p className="text-[13px] text-ondark-2">
        {r.caption} {r.notCounted}
      </p>
    </DarkPanel>
  );
}

function RoundCard({ round, index, upNext, j }) {
  const s = round.summary;
  const label = `Round ${index + 1}${upNext ? ' · up next' : ''}`;
  const status = {
    done: ['done'],
    in_progress: ['in_progress'],
    mastered: ['mastered'],
    not_started: ['not_yet', 'Not started'],
    locked: ['not_yet', 'After your resume'],
    coming_soon: ['not_yet', 'Coming soon'],
    not_yet: ['not_yet', 'Not yet'],
    practice_only: ['in_progress', 'Practice only'], // Phase 9 (D5)
  }[round.status] || ['not_yet'];
  const primary = upNext;
  let body = null;
  let action = null;
  if (round.id === 'resume') {
    body = round.counts ? (
      <p className="text-sm text-ash">
        {plural(round.counts.skills, 'skill')} found. {plural(round.counts.gaps, 'gap')} against your target job.
      </p>
    ) : (
      <p className="text-sm text-ash">Upload your resume and a job description to find your skill gaps.</p>
    );
    action = round.analysisId ? { to: `/analysis/${round.analysisId}`, label: 'View skills' } : { to: '/analyze', label: 'Analyse my resume' };
  } else if (round.id === 'aptitude') {
    body =
      s?.practised > 0 ? (
        <>
          <MasteryBar p={s.value} range={s.range} answers={s.practised} />
          <p className="text-xs text-ash">{`${s.practised} of ${plural(s.total, 'topic')} practised${s.mastered ? ` · ${s.mastered} mastered` : ''}`}</p>
        </>
      ) : (
        <p className="text-sm text-ash">
          8 topics: percentages, ratios, time and work and more, each with a short explanation first.
          {round.status === 'coming_soon' && ' Opens in the next update.'}
        </p>
      );
    action = round.status === 'coming_soon' ? null : { to: '/practice#aptitude', label: s?.practised ? 'Continue aptitude' : 'Start aptitude' };
  } else if (round.id === 'technical') {
    body =
      s?.total > 0 ? (
        <>
          <MasteryBar p={s.value} range={s.range} answers={s.practised} />
          <p className="text-xs text-ash">{`${s.practised} of ${plural(s.total, 'skill')} practised`}</p>
        </>
      ) : (
        <p className="text-sm text-ash">Practice questions on your job's skills, chosen to measure what you know.</p>
      );
    action = s?.total > 0 ? { to: '/practice#technical', label: s.practised ? 'Continue technical' : 'Start technical' } : null;
  } else {
    // Phase 9: HR. Practice only (D5): practice numbers, no mastery bar, not counted in readiness
    body =
      round.status === 'coming_soon' ? (
        <p className="text-sm text-ash">Common questions, a short guide for each, then practice with feedback. Opens after its guides are reviewed.</p>
      ) : s?.practiceOnly ? (
        <>
          <p className="text-sm text-ash">
            {s.practised > 0
              ? `${s.practised} of ${plural(s.total, 'skill')} practised · average score ${s.meanScore}`
              : 'Eight common questions, each with a short guide, then feedback and a second try.'}
          </p>
          <p className="text-xs text-ash">{round.note}</p>
        </>
      ) : s?.practised > 0 ? (
        <>
          <MasteryBar p={s.value} range={s.range} answers={s.practised} />
          <p className="text-xs text-ash">{`${s.practised} of ${plural(s.total, 'skill')} practised${s.mastered ? ` · ${s.mastered} mastered` : ''}`}</p>
        </>
      ) : (
        <p className="text-sm text-ash">Eight common questions, each with a short guide, then practice with feedback.</p>
      );
    action = round.status === 'coming_soon' ? null : { to: '/practice#hr', label: s?.practised ? 'Continue HR' : 'Start HR' };
  }
  return (
    <div className={`flex flex-col gap-2.5 rounded-card bg-card p-5 ${upNext ? 'border-2 border-masala' : 'border border-line'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-ash">{label}</span>
        <StatusPill status={status[0]} label={status[1]} />
      </div>
      <h3 className="text-xl">{round.name}</h3>
      {body}
      {action && (
        <Button to={action.to} variant={primary ? 'primary' : 'quiet'} className={primary ? 'mt-auto' : 'mt-auto self-start !px-0'}>
          {action.label}
        </Button>
      )}
    </div>
  );
}

export default function Journey() {
  const { user } = useAuth();
  const [j, setJ] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState(() => !localStorage.getItem(NOTE_KEY));

  useEffect(() => {
    api('/journey')
      .then(setJ)
      .catch((e) => setError(e.message));
  }, []);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!j) return <p className="text-ash-page">Loading your journey…</p>;

  const upNext = j.nextStep.round;
  const firstName = (user.name || '').split(' ')[0];
  return (
    <div className="flex flex-col gap-7">
      {j.carefulNote && note && (
        <Notice className="flex flex-wrap items-center justify-between gap-3">
          <span>We made mastery estimates more careful: one answer now moves a skill less than before. Your answers are unchanged.</span>
          <button
            type="button"
            className="text-sm font-semibold text-masala underline"
            onClick={() => {
              localStorage.setItem(NOTE_KEY, '1');
              setNote(false);
            }}
          >
            Got it
          </button>
        </Notice>
      )}

      <section className="flex flex-wrap items-stretch gap-6">
        <div className="flex min-w-0 flex-[999_1_520px] flex-col justify-center gap-2">
          <p className="text-sm text-ash-page">{today()}</p>
          <h1 className="text-4xl leading-tight sm:text-5xl">Welcome back, {firstName}</h1>
          <p className="max-w-xl text-[17px] text-ash-page">{j.nextStep.text}</p>
        </div>
        <Readiness r={j.readiness} />
      </section>

      <section className="flex flex-col gap-3.5">
        <h2 className="text-2xl">Your rounds</h2>
        <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(240px,1fr))]">
          {j.rounds.map((r, i) => (
            <RoundCard key={r.id} round={r} index={i} upNext={r.id === upNext} j={j} />
          ))}
        </div>
      </section>

      <section className="grid items-start gap-4 lg:grid-cols-[3fr_2fr]">
        <DarkPanel className="flex flex-col gap-4">
          <h2 className="text-2xl !text-ondark">Practise next</h2>
          {j.practiseNext.length === 0 && <p className="text-sm text-ondark-2">Nothing to practise right now: everything you have is mastered.</p>}
          {j.practiseNext.map((k) => (
            <MasteryBar key={k.skill} name={`${k.name} · ${k.domain === 'aptitude' ? 'Aptitude' : 'Technical'}`} p={k.p} range={k.range} answers={k.answers} status={k.status} dark />
          ))}
          {j.practiseNext.length > 0 && (
            <Link to="/practice" className="self-start text-sm font-semibold text-ondark underline">
              Go to practice
            </Link>
          )}
        </DarkPanel>
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <h2 className="text-xl">Recent wins</h2>
            {j.recentWins.length === 0 && <p className="text-sm text-ash">Your wins from the last two weeks show up here: a skill mastered, or up 15 points or more.</p>}
            {j.recentWins.map((w) => (
              <div key={w.skill} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sage-tint text-sm text-sage-ink" aria-hidden="true">
                  ✓
                </span>
                <div>
                  <p className="font-medium text-ink">{w.kind === 'mastered' ? `You mastered ${w.name}` : `${w.name} is up to ${pct(w.p)}`}</p>
                  <p className="text-sm text-ash">
                    {w.kind === 'mastered' ? `It was ${pct(w.from)} two weeks ago.` : `On ${shortDate(w.since)} it was ${pct(w.from)}.`} Now {masteryText(w.p, w.range)}.
                  </p>
                </div>
              </div>
            ))}
          </Card>
          <Card className="flex flex-col gap-1.5">
            <p className="font-semibold text-masala">Why the ranges?</p>
            <p className="text-sm text-ash">
              Every number is an estimate, and the range says how sure we are. Aptitude answers are checked exactly, so those ranges shrink fast.
              Technical answers are judged by AI, so we stay more careful there until you've answered more.
              {j.hrRound?.open && j.hrRound.practiceOnly && ' HR answers get feedback but no estimate for now, so HR has no range and is not counted.'}
            </p>
          </Card>
          {j.jdTitle && (
            <p className="text-xs text-ash-page">
              Technical skills from your latest analysis: <span className="font-medium">{j.jdTitle}</span>. <Pill tone="outline">required skills count double</Pill>
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
