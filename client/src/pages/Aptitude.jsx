import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { changeMessage, masteryText, pct, plural } from '../lib/format.js';
import { Button, Card, DarkPanel, MasteryBar, Notice, PageHeader, Pill } from '../components/ui/index.jsx';

// Phase 7 (D3): one aptitude session — question + topic card (docs/design/aptitude-question.html), the worked
// solution after every answer, and the results page (docs/design/aptitude-results.html). No AI: answers are
// checked on the server in code, and the right option is only sent after you answer.

const LEVEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** The topic card (dark panel): formulas, simple words, a worked example, traps, and "explain it another way" */
function TopicCard({ card, simpler, onSimpler, highlight }) {
  const [worked, setWorked] = useState(false);
  if (!card) return null;
  return (
    <DarkPanel className={`flex flex-col gap-3 ${highlight ? 'ring-2 ring-mocha ring-offset-2 ring-offset-flour' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] text-ondark-2">Topic card</span>
        {card.draft && <Pill tone="dark">Draft · being reviewed</Pill>}
      </div>
      <h2 className="text-2xl text-ondark">{card.title}</h2>
      <ul className="flex flex-col gap-1.5">
        {card.formulas.map((f) => (
          <li key={f.fn} className="rounded-btn bg-masala-inner px-3 py-2 text-sm text-ondark">
            {f.text}
            {f.note && <span className="mt-1 block text-[13px] text-ondark-2">{f.note}</span>}
          </li>
        ))}
      </ul>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ondark-2">In simple words</p>
        <p className="mt-1 text-sm text-ondark">{card.simple}</p>
      </div>
      <div>
        <button type="button" onClick={() => setWorked((w) => !w)} className="text-sm font-semibold text-ondark underline-offset-2 hover:underline">
          {worked ? '▾' : '▸'} Worked example
        </button>
        {worked && (
          <div className="mt-2 text-sm text-ondark">
            <p>{card.worked.question}</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-ondark-2">
              {card.worked.steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </div>
        )}
      </div>
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ondark-2">Common {plural(card.traps.length, 'trap').replace(/^\d+ /, '')}</p>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-ondark">
          {card.traps.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      {simpler ? (
        <div className="rounded-btn bg-masala-inner px-3 py-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ondark-2">Another way to see it</p>
          <p className="mt-1 text-sm text-ondark">{card.simpler}</p>
        </div>
      ) : (
        <button type="button" onClick={onSimpler} className="self-start text-sm font-semibold text-ondark underline underline-offset-2">
          Explain it another way
        </button>
      )}
    </DarkPanel>
  );
}

function Countdown({ seconds, onZero }) {
  const [left, setLeft] = useState(seconds);
  const fired = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (left === 0 && !fired.current) {
      fired.current = true;
      onZero();
    }
  }, [left, onZero]);
  return <span className={left <= 10 ? 'font-semibold text-masala' : ''}>{`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`}</span>;
}

function Question({ id, view, onDone, onView }) {
  const q = view.current;
  const [choice, setChoice] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [simpler, setSimpler] = useState(q.cardFirst === 'simpler');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shown = useRef(Date.now());

  const submit = useCallback(
    async (timeout = false) => {
      setBusy(true);
      setError('');
      try {
        const body = timeout ? { index: q.index, timeout: true } : { index: q.index, choice };
        setFeedback(await api(`/aptitude/sessions/${id}/answer`, { method: 'POST', body: { ...body, simplerShown: simpler, ms: Date.now() - shown.current } }));
      } catch (e) {
        setError(e.message);
      } finally {
        setBusy(false);
      }
    },
    [id, q.index, choice, simpler]
  );

  const answered = !!feedback;
  const timed = !!view.settings.timer;

  // Timed sessions: the topic card comes first, on its own; the question (and its clock) starts when it is closed
  if (q.waitingForCard)
    return (
      <>
        <PageHeader back={{ to: '/', label: 'Journey' }} title={`Aptitude · question ${q.number} of ${q.total}`}>
          The timer starts when you close the card.
        </PageHeader>
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <p className="text-sm text-ash-page">
            {q.cardFirst === 'simpler' ? "Two tricky ones in a row: here's the idea explained another way." : `New topic: ${q.topicName}. Take your time with the card; the clock is stopped.`}
          </p>
          <TopicCard card={q.card} simpler={simpler} onSimpler={() => setSimpler(true)} />
          {error && <Notice tone="error">{error}</Notice>}
          <Button
            variant="primary"
            className="self-end"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                onView(await api(`/aptitude/sessions/${id}/start`, { method: 'POST', body: { index: q.index } }), simpler);
              } catch (e) {
                setError(e.message);
                setBusy(false);
              }
            }}
          >
            {`Start the question (${q.timeLimitSec} s)`}
          </Button>
        </div>
      </>
    );

  const optionClass = (i) => {
    if (!answered) return choice === i ? 'border-masala bg-flour ring-1 ring-masala' : 'border-line bg-white hover:border-mocha';
    if (i === feedback.correctIndex) return 'border-sage bg-sage-tint text-sage-ink';
    if (i === feedback.chosenIndex) return 'border-mocha bg-flour';
    return 'border-line bg-white opacity-70';
  };
  const change = feedback?.change;

  return (
    <>
      <PageHeader back={{ to: '/', label: 'Journey' }} title={`Aptitude · question ${q.number} of ${q.total}`}>
        {q.timeLimitSec && !answered ? <Countdown key={q.index} seconds={q.secondsLeft ?? q.timeLimitSec} onZero={() => submit(true)} /> : view.settings.timer ? 'Timed' : 'Timer off'}
      </PageHeader>
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-masala">{q.topicName}</span>
            <Pill tone="outline">{LEVEL[q.level]}</Pill>
          </div>
          <p className="text-lg leading-relaxed text-ink">{q.stem}</p>
          <div role="radiogroup" aria-label="Options" className="flex flex-col gap-2">
            {q.options.map((o, i) => (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={choice === i}
                disabled={answered || busy}
                onClick={() => setChoice(i)}
                className={`flex items-center gap-3 rounded-btn border px-4 py-3 text-left text-ink transition-colors ${optionClass(i)}`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-mocha text-xs font-semibold text-masala">{'ABCD'[i]}</span>
                <span>{o}</span>
                {answered && i === feedback.correctIndex && <span className="ml-auto text-xs font-semibold">✓ right answer</span>}
                {answered && i === feedback.chosenIndex && i !== feedback.correctIndex && <span className="ml-auto text-xs text-ash">your answer</span>}
              </button>
            ))}
          </div>
          {error && <Notice tone="error">{error}</Notice>}

          {!answered ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <details className="text-xs text-ash">
                <summary className="cursor-pointer">Why this question?</summary>
                <p className="mt-1 max-w-md">{q.reason}</p>
              </details>
              <Button variant="primary" disabled={choice == null || busy} onClick={() => submit(false)}>
                {busy ? 'Checking…' : 'Check answer'}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 border-t border-line pt-4">
              <p className="font-display text-xl text-masala">
                {feedback.timedOut ? "Time's up. Here's how it works." : feedback.correct ? "Nice, that's right." : 'Not quite. Here’s how it works.'}
              </p>
              {feedback.mistake && <p className="text-sm text-ink">{feedback.mistake}</p>}
              <div>
                <p className="text-sm font-semibold text-masala">How it works</p>
                <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-sm text-ink">
                  {feedback.solutionSteps.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ol>
              </div>
              {change && (
                <div className="rounded-btn bg-flour px-4 py-3 text-sm text-ink">
                  <p>
                    <b>{change.name}:</b> {pct(change.before)} → {masteryText(change.after, change.range)}
                    {feedback.status === 'mastered' && <span className="ml-2 font-semibold text-sage-ink">Mastered</span>}
                  </p>
                  {changeMessage(change.name, change.before, change.after) && <p className="mt-1 text-ash-page">{changeMessage(change.name, change.before, change.after)}</p>}
                </div>
              )}
              <Button variant="primary" className="self-end" onClick={onDone}>
                {feedback.done ? 'See results' : 'Next question'}
              </Button>
            </div>
          )}
        </Card>
        {timed && !answered ? (
          // the clock is running: the card comes back after you answer (it was shown before the question)
          <p className="text-sm text-ash-page">The topic card is hidden while the clock runs; it is back as soon as you answer.</p>
        ) : (
          <div className={q.cardFirst && !timed ? 'order-first lg:order-none' : ''}>
            {q.cardFirst === 'card' && !answered && <p className="mb-2 text-sm text-ash-page">New topic: a quick look at the card first helps.</p>}
            {q.cardFirst === 'simpler' && !answered && <p className="mb-2 text-sm text-ash-page">Two tricky ones in a row: here's the idea explained another way.</p>}
            <TopicCard card={q.card} simpler={simpler} onSimpler={() => setSimpler(true)} highlight={!!q.cardFirst && !answered && !timed} />
          </div>
        )}
      </div>
      {!answered && (
        <EndSession id={id} onEnded={onDone} />
      )}
    </>
  );
}

function EndSession({ id, onEnded }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <Button variant="quiet" className="mt-4 !px-0" onClick={() => setConfirm(true)}>
        End session early
      </Button>
    );
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-ash-page">
      End now? Your answers so far are kept and you'll see your results.
      <Button size="sm" variant="outline" onClick={async () => { await api(`/aptitude/sessions/${id}/end`, { method: 'POST' }); onEnded(); }}>
        Yes, end it
      </Button>
      <Button size="sm" variant="quiet" onClick={() => setConfirm(false)}>
        Keep going
      </Button>
    </div>
  );
}

function Results({ r }) {
  const { user } = useAuth();
  const first = (user?.name || '').split(' ')[0];
  const [next, then] = r.practiseNext;
  return (
    <>
      <PageHeader back={{ to: '/', label: 'Journey' }} eyebrow={`Aptitude session · ${plural(r.answered, 'question')} · ${r.correct} correct${r.endedEarly ? ' · ended early' : ''}`} title={`${r.headline}${first ? `, ${first}` : ''}.`}>
        {r.message}
      </PageHeader>
      {r.mastered.map((m) => (
        <Notice key={m.id} tone="success" className="mb-4">
          <b>{m.name} mastered</b> · {masteryText(m.p, m.range)}. You can skip it in future sessions.
        </Notice>
      ))}
      <div className="grid items-start gap-5 lg:grid-cols-[3fr_2fr]">
        <Card className="flex flex-col gap-4">
          <h2 className="text-xl">Mastery by topic</h2>
          {r.topics.map((t) =>
            t.answers ? (
              <MasteryBar key={t.id} name={t.name} p={t.p} range={t.range} answers={t.answers} status={t.status} compact />
            ) : (
              <div key={t.id} className="flex justify-between text-sm">
                <span className="font-medium text-ink">{t.name}</span>
                <span className="text-ash">Not practised yet</span>
              </div>
            )
          )}
          <p className="text-xs text-ash">Bars show our best estimate. The range is how sure we are — it narrows as you answer more.</p>
        </Card>
        <div className="flex flex-col gap-4">
          {next && (
            <DarkPanel className="flex flex-col gap-2">
              <span className="text-[13px] text-ondark-2">Practise next</span>
              <h2 className="text-2xl text-ondark">{next.name}</h2>
              <p className="text-sm text-ondark-2">
                {then ? `Then ${then.name}. ` : ''}We'll show the topic card first.
              </p>
              <Link to={`/practice?topic=${next.id}#aptitude`} className="mt-1 self-start rounded-btn bg-card px-5 py-3 text-sm font-semibold text-masala no-underline hover:bg-flour">
                Practise {next.name.toLowerCase()}
              </Link>
            </DarkPanel>
          )}
          {r.strongest.length > 0 && (
            <Card>
              <span className="text-[13px] text-ash">Strongest topic</span>
              <p className="mt-1 text-ink">{r.strongest.map((s) => s.name).join(', then ')}.</p>
            </Card>
          )}
          <Button to="/" variant="quiet" className="self-start !px-0">
            Back to journey
          </Button>
        </div>
      </div>
      {r.questions.length > 0 && (
        <Card className="mt-5">
          <details>
            <summary className="cursor-pointer text-lg font-display text-masala">Your answers ({r.questions.length})</summary>
            <ol className="mt-3 flex flex-col gap-4">
              {r.questions.map((q) => (
                <li key={q.number} className="border-t border-line pt-3 text-sm">
                  <p className="text-xs text-ash">
                    {q.number}. {q.topicName} · {LEVEL[q.level]} · {q.timedOut ? 'time ran out' : q.correct ? 'right' : 'not quite'}
                  </p>
                  <p className="mt-1 text-ink">{q.stem}</p>
                  <p className="mt-1 text-ink">
                    Answer: <b>{q.options[q.correctIndex]}</b>
                    {!q.correct && q.chosenIndex != null && <span className="text-ash"> (you chose {q.options[q.chosenIndex]})</span>}
                  </p>
                  {q.mistake && <p className="mt-1 text-ash">{q.mistake}</p>}
                </li>
              ))}
            </ol>
          </details>
        </Card>
      )}
    </>
  );
}

export default function Aptitude() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [view, setView] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setError('');
    api(`/aptitude/sessions/${id}`)
      .then((v) => {
        setView(v);
        window.scrollTo(0, 0);
      })
      .catch((e) => (e.status === 404 ? navigate('/practice', { replace: true }) : setError(e.message)));
  }, [id, navigate]);
  useEffect(load, [load]);

  if (error) return <Notice tone="error">{error}</Notice>;
  if (!view) return <p className="text-ash-page">Loading…</p>;
  if (view.status === 'completed') return <Results r={view.results} />;
  if (!view.current) return <p className="text-ash-page">Loading…</p>;
  // key includes waitingForCard, so starting a timed question re-mounts it (fresh "shown" time for the answer)
  return <Question key={`${view.current.index}-${!!view.current.waitingForCard}`} id={id} view={view} onDone={load} onView={setView} />;
}
