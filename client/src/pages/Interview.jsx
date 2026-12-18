import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import InterviewResults, { AnswerCard } from '../components/InterviewResults.jsx';
import { useBusyTimer } from '../components/ProgressPanel.jsx';
import { plural, masteryText, changeMessage } from '../lib/format.js';
import LessonCard from '../components/LessonCard.jsx';
import HrCard from '../components/HrCard.jsx';

const CATEGORY_LABEL = { technical: 'Technical', project: 'Project', hr: 'HR' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pct = (x) => `${Math.round(x * 100)}%`;

/** Adaptive sessions: live mastery of the target skills */
function MasteryBars({ adaptive }) {
  if (!adaptive) return null;
  if (adaptive.domain === 'hr' && adaptive.practiceOnly) return <HrPracticeBars adaptive={adaptive} />;
  const stopped = new Set((adaptive.stopped || []).map((s) => s.skill));
  return (
    <div className="rounded-card border border-line bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ash-page">
        Your target skills · {adaptive.goal === 'assess' ? 'assessment' : 'practice'}
      </p>
      <ul className="mt-2 space-y-1.5">
        {adaptive.targets.map((t) => (
          <li key={t.skill} className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 truncate text-ink" title={t.name}>{t.name}</span>
            <div className="relative h-2 flex-1 rounded bg-flour">
              <div className={`absolute inset-y-0 left-0 rounded ${t.status === 'mastered' ? 'bg-sage' : 'bg-masala'}`} style={{ width: pct(t.pNow) }} />
              <div className="absolute -inset-y-0.5 w-px bg-sage" style={{ left: '95%' }} title="mastered at 95%" />
            </div>
            <span className="w-24 shrink-0 text-right tabular-nums text-ink">
              {pct(t.pNow)}
              {stopped.has(t.skill) && <span className="ml-1 text-warn">· study first</span>}
              {t.status === 'mastered' && <span className="ml-1 text-sage-ink">· done</span>}
              {t.status === 'confirming' && <span className="ml-1 text-masala" title="Above 95 %. One confirming question in your next practice session decides.">· likely mastered, not yet confirmed</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Phase 9: HR practice only (D5): what was practised and the average scores, no mastery bars */
function HrPracticeBars({ adaptive }) {
  return (
    <div className="rounded-card border border-line bg-card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-ash-page">HR skills · practice only, not counted in readiness</p>
      <ul className="mt-2 grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
        {adaptive.targets.map((t) => (
          <li key={t.skill} className="flex justify-between gap-2">
            <span className="truncate text-ink" title={t.name}>{t.name}</span>
            <span className="shrink-0 tabular-nums text-ash-page">
              {t.practice?.answers ? `${plural(t.practice.answers, 'answer')} · average ${t.practice.mean}` : 'not practised yet'}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------- live question (main question, follow-up, or second attempt) ----------------
function LiveQuestion({ id, payload, onUpdate }) {
  const { question, adaptive } = payload;
  const kind = question.kind || 'main';
  // a second attempt starts from the first answer, so the student can improve it
  const [text, setText] = useState(kind === 'retry' ? question.firstAnswer || '' : '');
  const [left, setLeft] = useState(payload.remainingSec);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const deadline = useRef(Date.now() + payload.remainingSec * 1000);
  const sentRef = useRef(false);
  const waited = useBusyTimer(sending);

  const send = useCallback(
    async (action) => {
      if (sentRef.current) return; // never send twice (button + timer)
      sentRef.current = true;
      setSending(true);
      setError('');
      try {
        onUpdate(await api(`/interviews/${id}/answer`, { method: 'POST', body: { index: question.index, text, action } }));
      } catch (err) {
        if (err.status === 409 && err.data?.current) return onUpdate(err.data.current); // stale tab
        sentRef.current = false;
        setSending(false);
        setError(err.message);
      }
    },
    [id, question.index, text, onUpdate]
  );

  // Countdown from the SERVER's remaining time; auto-submit what is typed when it hits 0
  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.max(0, Math.round((deadline.current - Date.now()) / 1000));
      setLeft(s);
      if (s === 0) send('timeout');
    }, 250);
    return () => clearInterval(t);
  }, [send]);

  // Warn before closing/reloading — the timer keeps running on the server
  useEffect(() => {
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  // Phase 8: "I haven't learned this yet" on a quick check -> no score, the lesson comes next
  async function notLearned() {
    if (sentRef.current) return;
    sentRef.current = true;
    setSending(true);
    setError('');
    try {
      onUpdate(await api(`/interviews/${id}/not-learned`, { method: 'POST', body: { index: question.index } }));
    } catch (err) {
      if (err.status === 409 && err.data?.current) return onUpdate(err.data.current);
      sentRef.current = false;
      setSending(false);
      setError(err.message);
    }
  }

  const quickCheck = question.purpose === 'quick_check';
  const hr = adaptive?.domain === 'hr'; // Phase 9: HR practice
  // untimed HR questions: no clock, except in the last 2 minutes of the 20-minute safety limit
  const showClock = !question.untimed || left <= 120;
  const low = left <= 30;
  const max = question.mainTotal;
  const heading =
    kind === 'followup'
      ? `Follow-up to question ${question.number}`
      : kind === 'retry'
        ? `Second attempt · question ${question.number}`
        : `${quickCheck ? 'Quick check · question' : 'Question'} ${question.number} of ${adaptive && !hr ? `up to ${max}` : max}`;
  // what the wait after submitting is for (fixed interviews: a follow-up may be written, ≤ 15 s)
  const busyText = !adaptive ? 'The interviewer is thinking…' : 'Sending…';
  const done = Math.max(0, question.number - (kind === 'main' ? 1 : 0));
  return (
    <div className="rounded-card border border-line bg-card p-6">
      <div className="flex items-center justify-between text-sm">
        <span className="text-ash-page">
          {heading} · <span className="font-medium text-ink">{adaptive ? question.skill : CATEGORY_LABEL[question.category]}</span>
        </span>
        {showClock && (
          <span
            className={`tabular-nums rounded px-2 py-0.5 font-medium ${low ? 'bg-card text-warn ring-1 ring-warn' : 'bg-flour text-ink'}`}
            aria-live={low ? 'polite' : 'off'}
          >
            {mmss(left)}
          </span>
        )}
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-flour">
        <div className="h-full rounded bg-masala" style={{ width: `${(done / max) * 100}%` }} />
      </div>

      {kind === 'followup' && question.quote && (
        <p className="mt-5 border-l-2 border-line pl-3 text-sm italic text-ash-page">You wrote: “{question.quote}”</p>
      )}
      <p className={`${kind === 'followup' && question.quote ? 'mt-2' : 'mt-5'} whitespace-pre-line text-lg text-ink`}>{question.text}</p>
      {kind === 'retry' && question.hint && (
        <p className="mt-3 rounded-btn bg-mocha/40 px-3 py-2 text-sm text-masala">
          <span className="font-medium">{hr ? 'Next step from the feedback:' : 'Hint:'}</span> {question.hint}
        </p>
      )}
      {question.reason && (
        <div className="mt-3 rounded-btn bg-flour px-3.5 py-2.5 text-sm text-ink">
          <span className="font-semibold text-masala">Why this question?</span> {question.reason}
          {question.reasonDetails && (
            <details className="mt-1 text-xs text-ash-page">
              <summary className="cursor-pointer">More detail</summary>
              <p className="mt-1">{question.reasonDetails}</p>
            </details>
          )}
        </div>
      )}

      {hr && (
        <p className="mt-3 text-xs text-ash-page">
          Answer as you would speak, with your own real experience. Use general words for private matters (“a family reason”, “a health issue”); don’t include
          phone numbers or addresses.
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={sending}
        rows={8}
        maxLength={5000}
        autoFocus
        placeholder={kind === 'retry' ? 'Improve or rewrite your first answer…' : 'Type your answer here…'}
        className="mt-4 w-full rounded-btn border border-mocha bg-white px-3.5 py-2.5 outline-none focus:border-masala focus:ring-1 focus:ring-masala"
      />
      {error && <p className="mt-2 text-sm text-error">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          onClick={() => send('submit')}
          disabled={sending || !text.trim()}
          className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50"
        >
          {sending ? (adaptive ? 'Scoring…' : 'Saving…') : 'Submit answer'}
        </button>
        <button
          onClick={() => window.confirm('Skip this question? It will be scored as 0 and you cannot come back to it.') && send('skip')}
          disabled={sending}
          className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
        >
          Skip
        </button>
        {quickCheck && question.notLearnedOffer && (
          <button
            onClick={notLearned}
            disabled={sending}
            className="rounded-btn px-3 py-3 text-sm font-semibold text-masala underline-offset-2 hover:underline disabled:opacity-50"
          >
            I haven’t learned this yet
          </button>
        )}
        {sending ? (
          <span className="text-xs text-ash-page" role="status" aria-live="polite">
            {busyText} {waited}s
          </span>
        ) : (
          !question.untimed && <span className="text-xs text-ash-page">When the timer ends, what you have typed is submitted automatically.</span>
        )}
      </div>
    </div>
  );
}

// ---------------- Phase 6: the AI work runs as a background job; this shows it while the page polls ----------------
function Working({ work, onRetry }) {
  const waited = useBusyTimer(true);
  const failed = work.job?.status === 'failed';
  const quota = work.job?.status === 'waiting_quota';
  return (
    <div className="rounded-card border border-line bg-card p-6" role="status" aria-live="polite">
      {!failed && !quota && <div className="mb-3 h-1 overflow-hidden rounded bg-flour"><div className="h-full w-1/3 animate-pulse rounded bg-masala" /></div>}
      <p className={`text-sm ${failed ? 'text-error' : 'text-ink'}`}>{work.message}</p>
      {!failed && !quota && <p className="mt-1 text-xs text-ash-page">{waited}s · you can leave this page; the work continues on the server.</p>}
      {work.canRetry && (
        <button onClick={onRetry} className="mt-3 rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner">
          Try again now
        </button>
      )}
    </div>
  );
}

// ---------------- practice: hint + second attempt offer (score only, no feedback yet) ----------------
function RetryOffer({ id, offer, onUpdate }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  async function choose(accept) {
    setBusy(accept ? 'retry' : 'feedback');
    setError('');
    try {
      onUpdate(await api(`/interviews/${id}/retry`, { method: 'POST', body: { accept } }));
    } catch (err) {
      if (err.status === 409 && err.data?.current) return onUpdate(err.data.current);
      setBusy('');
      setError(err.message);
    }
  }
  // Phase 9 (HR): the feedback was already shown; offer a second attempt using its next step
  if (offer.feedbackFirst) {
    return (
      <div className="rounded-card border border-line bg-card p-6">
        <p className="text-xs font-medium uppercase tracking-wide text-ash-page">{offer.skill}</p>
        <p className="mt-2 text-ink">{offer.questionText}</p>
        <p className="mt-3 text-sm text-ink">
          Score <b>{offer.score}</b>. Want to try again using the feedback?
        </p>
        {offer.hint && (
          <p className="mt-2 rounded-btn bg-flour px-3 py-2 text-sm text-ink">
            <span className="font-semibold text-masala">Next step:</span> {offer.hint}
          </p>
        )}
        {error && <p className="mt-2 text-sm text-error">{error}</p>}
        <HrRetryButtons busy={busy} choose={choose} />
      </div>
    );
  }
  return <TechRetryOffer offer={offer} busy={busy} error={error} choose={choose} />;
}

/** Phase 9 (HR): "Try again using the feedback" / "Next question" */
function HrRetryButtons({ busy, choose }) {
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-3">
        <button onClick={() => choose(true)} disabled={!!busy} className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50">
          {busy === 'retry' ? 'Preparing…' : 'Try again using the feedback'}
        </button>
        <button
          onClick={() => choose(false)}
          disabled={!!busy}
          className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
        >
          {busy === 'feedback' ? 'Loading…' : 'Next question'}
        </button>
      </div>
      <p className="mt-3 text-xs text-ash-page">Rewriting an answer is good HR practice. A second attempt is not part of your averages.</p>
    </>
  );
}

/** Technical practice: hint + second attempt offer (score only, no feedback yet) */
function TechRetryOffer({ offer, busy, error, choose }) {
  return (
    <div className="rounded-card border border-line bg-card p-6">
      <p className="text-xs font-medium uppercase tracking-wide text-ash-page">
        {offer.skill} · {offer.level}
      </p>
      <p className="mt-2 text-ink">{offer.questionText}</p>
      <p className="mt-4 text-lg text-ink">
        Score <b>{offer.score}</b>
        {offer.scoreMin != null && offer.scoreMax != null && offer.scoreMax > offer.scoreMin && (
          <span className="text-sm text-ash-page">
            {' '}
            (range {offer.scoreMin}–{offer.scoreMax})
          </span>
        )}
      </p>
      <p className="mt-1 text-sm text-ash-page">
        Try once more with a hint, or see the full feedback now? The feedback shows the key points and the model answer, so it comes after your second attempt.
      </p>
      {error && <p className="mt-2 text-sm text-error">{error}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          onClick={() => choose(true)}
          disabled={!!busy}
          autoFocus
          className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50"
        >
          {busy === 'retry' ? 'Preparing…' : 'Try again with a hint'}
        </button>
        <button
          onClick={() => choose(false)}
          disabled={!!busy}
          className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
        >
          {busy === 'feedback' ? 'Loading…' : 'See the feedback'}
        </button>
      </div>
      <p className="mt-3 text-xs text-ash-page">A hinted second attempt counts as weaker evidence of mastery than an unaided answer.</p>
    </div>
  );
}

// ---------------- practice (Phase 8): a lesson or the simpler re-teach, before the next question ----------------
function PendingLesson({ id, lesson, onUpdate }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(!lesson.refresher); // a refresher is offered first, the lesson shown on request
  async function choose(action) {
    setBusy(action);
    setError('');
    try {
      onUpdate(await api(`/interviews/${id}/lesson`, { method: 'POST', body: { action } }));
    } catch (err) {
      if (err.status === 409 && err.data?.current) return onUpdate(err.data.current);
      setBusy('');
      setError(err.message);
    }
  }
  if (lesson.kind === 'hr_card') return <HrPending lesson={lesson} open={open} setOpen={setOpen} busy={busy} error={error} choose={choose} />;
  const simpler = lesson.kind === 'simpler';
  if (!open) {
    return (
      <div className="space-y-3">
        <div className="rounded-card border border-line bg-card p-5">
          <h2 className="font-display text-lg text-ink">Want a quick refresher on {lesson.name}?</h2>
          <p className="mt-1 text-sm text-ash">You have seen this lesson before. Read it again, or go straight to the question.</p>
        </div>
        {error && <p className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setOpen(true)}
            disabled={!!busy}
            autoFocus
            className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50"
          >
            Show the lesson
          </button>
          <button
            onClick={() => choose('skip')}
            disabled={!!busy}
            className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
          >
            {busy === 'skip' ? 'Preparing…' : lesson.offerCheck ? 'Go to the question (a quick check)' : 'Go to the question'}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">
        {simpler
          ? `That one was hard. Here is ${lesson.name} explained another way; your next question on it is a little easier.`
          : lesson.reason === 'drop'
            ? `Your last answers on ${lesson.name} suggest it needs another look, so here is a short lesson. Your next question is on it.`
            : lesson.offerCheck
            ? `${lesson.name} looks new for you, so here is a short lesson first. Already know it? Take a quick check instead.`
            : `Here is a short lesson on ${lesson.name}. Your next question is on it.`}
      </p>
      <LessonCard lesson={lesson} kind={lesson.kind} />
      {error && <p className="text-sm text-error">{error}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => choose('continue')}
          disabled={!!busy}
          autoFocus
          className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50"
        >
          {busy === 'continue' ? 'Preparing…' : 'I’ve read it: next question'}
        </button>
        {lesson.offerCheck && (
          <button
            onClick={() => choose('check_me')}
            disabled={!!busy}
            className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
          >
            {busy === 'check_me' ? 'Preparing…' : 'I already know this: check me'}
          </button>
        )}
      </div>
      <p className="text-xs text-ash-page">No timer while you read. The next question’s timer starts when it appears.</p>
    </div>
  );
}

/** Phase 9: the HR guide card before a skill's first question (a refresher when seen before) */
function HrPending({ lesson, open, setOpen, busy, error, choose }) {
  if (!open) {
    return (
      <div className="rounded-card border border-line bg-card p-6">
        <h2 className="font-display text-lg text-ink">Want a quick refresher on {lesson.name}?</h2>
        <p className="mt-1 text-sm text-ash">You have seen this guide before. Read it again, or go straight to the question.</p>
        {error && <p className="mt-2 text-sm text-error">{error}</p>}
        <div className="mt-4 flex flex-wrap gap-3">
          <button onClick={() => setOpen(true)} disabled={!!busy} className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50">
            Show the guide
          </button>
          <button
            onClick={() => choose('skip')}
            disabled={!!busy}
            className="rounded-btn border-[1.5px] border-masala bg-card px-5 py-3 text-sm font-semibold text-masala hover:bg-flour disabled:opacity-50"
          >
            {busy === 'skip' ? 'Preparing…' : 'Go to the question'}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">Next up: {lesson.name}. Here is a short guide first; your question comes right after it.</p>
      <HrCard name={lesson.name} card={lesson.card} draft={lesson.draft} />
      {error && <p className="text-sm text-error">{error}</p>}
      <button onClick={() => choose('continue')} disabled={!!busy} className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner disabled:opacity-50">
        {busy === 'continue' ? 'Preparing…' : 'I\'ve read it: go to the question'}
      </button>
    </div>
  );
}

// ---------------- practice: feedback right after each answer (both attempts after a retry) ----------------
function PracticeFeedback({ id, result, next, onNext, onChoose }) {
  const [busy, setBusy] = useState('');
  const hrOffer = next.retryOffer?.feedbackFirst; // Phase 9 (HR): "Try again using the feedback" comes with the feedback
  const practiceOnly = (result.masteryChange || []).some((m) => m.practiceOnly);
  const cards = (result.cards || []).map((c) => ({
    index: c.questionIndex,
    kind: c.kind,
    category: c.evaluation?.rubric ? 'hr' : 'technical',
    text: c.questionText,
    skills: c.questionSkill ? [c.questionSkill] : [],
    skillSource: c.evaluation?.rubric ? 'hr' : 'adaptive',
    difficulty: c.questionLevel,
    selection: { reason: c.questionReason },
    hint: c.hint,
    answer: { text: c.answerText, status: c.answerStatus, referenceShown: false },
    evaluation: c.evaluation,
  }));
  const [first, second] = cards;
  const changes = (result.masteryChange || []).filter((m) => Math.abs(m.after - m.before) >= 0.005);
  const done = next.status !== 'in_progress';
  // after a hinted retry: the improvement comes FIRST; if mastery still drops or stays low, say why in one line
  const gain = second?.evaluation && first?.evaluation ? second.evaluation.score - first.evaluation.score : null;
  const skillChange = (result.masteryChange || []).find((m) => m.name === first?.skills?.[0]);
  const masteryLow = skillChange && (skillChange.after <= skillChange.before || skillChange.after < 0.4);
  return (
    <div className="space-y-3">
      {gain != null && (
        <div className="rounded-card border border-line bg-card p-4">
          <p className={`text-2xl font-semibold ${gain > 0 ? 'text-sage-ink' : 'text-ink'}`}>
            Second attempt {gain > 0 ? '+' : ''}
            {plural(gain, 'point')}
          </p>
          <p className="text-sm text-ash-page">
            {first.evaluation.score} → {second.evaluation.score} {practiceOnly ? 'using the feedback' : 'with the hint'}.
          </p>
          {gain > 0 && masteryLow && !practiceOnly && (
            <p className="mt-1 text-sm text-ink">
              Mastery stays low because your first, unaided answer counts fully, while an answer given after a hint counts only half and is
              easier to get right without knowing the topic.
            </p>
          )}
        </div>
      )}
      {cards.map((it) => (
        <AnswerCard key={it.index} sessionId={id} it={it} />
      ))}
      {changes.length > 0 && (
        <div className="rounded-card border border-line bg-card p-4 text-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-ash-page">Mastery change{second ? ' (both attempts)' : ''}</p>
          <ul className="mt-1">
            {changes.map((m) => (
              <li key={m.skill} className="tabular-nums text-ink">
                {m.name}:{' '}
                {m.beforeLearning != null && (
                  <span className="text-ash-page" title="Reading a lesson or seeing feedback counts as a small learning step before your next answer">
                    {pct(m.beforeLearning)} + learning from the lesson or feedback ={' '}
                  </span>
                )}
                {pct(m.before)} → <b>{masteryText(m.after, m.range)}</b>{' '}
                <span className={m.after > m.before ? 'text-sage-ink' : 'text-ash'}>
                  ({m.after > m.before ? '+' : ''}
                  {Math.round((m.after - m.before) * 100)})
                </span>
              </li>
            ))}
          </ul>
          {/* Phase 7 (addition A): encouraging words for big changes; the numbers above stay as they are */}
          {changes.map((m) => changeMessage(m.name, m.before, m.after)).filter(Boolean).slice(0, 2).map((t) => (
            <p key={t} className="mt-2 text-ink">{t}</p>
          ))}
        </div>
      )}
      {practiceOnly && (
        <p className="text-xs text-ash-page">HR is practice only for now: this answer gets feedback but does not change your readiness.</p>
      )}
      {result.ended && <p className="text-sm text-ink">{result.ended}</p>}
      {hrOffer ? (
        <HrRetryButtons
          busy={busy}
          choose={async (accept) => {
            setBusy(accept ? 'retry' : 'feedback');
            await onChoose(accept);
            setBusy('');
          }}
        />
      ) : (
      <button onClick={onNext} autoFocus className="rounded-btn bg-masala px-5 py-3 text-sm font-semibold text-card hover:bg-masala-inner">
        {done ? 'See session results' : next.lesson ? 'Continue' : 'Next question'}
      </button>
      )}
    </div>
  );
}

export default function Interview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [live, setLive] = useState(null); // payload from /current while in progress
  const [feedback, setFeedback] = useState(null); // practice: { result, next } shown before the next question
  const [offer, setOffer] = useState(null); // practice: hint + second attempt on offer
  const [lesson, setLesson] = useState(null); // practice (Phase 8): a lesson waiting to be read
  const [working, setWorking] = useState(null); // Phase 6: { work, adaptive } while a background step runs
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');
  const poll = useRef({ timer: null, delay: 1500 });
  // each step's feedback is shown once (a refresh after "Next question" must not show it again)
  const seenKey = `pr-seen-step-${id}`;
  const seenStep = (stepId) => sessionStorage.getItem(seenKey) === String(stepId);
  const markSeen = (stepId) => sessionStorage.setItem(seenKey, String(stepId));
  useEffect(() => () => clearTimeout(poll.current.timer), []);

  const showSummary = useCallback(async () => {
    setWorking(null);
    setLive(null);
    setFeedback(null);
    setOffer(null);
    setLesson(null);
    const { interview } = await api(`/interviews/${id}`);
    setSummary(interview);
    window.scrollTo(0, 0);
  }, [id]);

  const proceed = useCallback(
    (payload) => {
      setFeedback(null);
      setOffer(null);
      setLesson(null);
      setWorking(null);
      if (payload.status === 'in_progress' && payload.lesson) {
        setLive(null);
        setLesson({ ...payload.lesson, adaptive: payload.adaptive });
        window.scrollTo(0, 0);
      } else if (payload.status === 'in_progress' && payload.retryOffer) {
        setLive(null);
        setOffer(payload.retryOffer);
        window.scrollTo(0, 0);
      } else if (payload.status === 'in_progress') {
        setLive(payload);
        window.scrollTo(0, 0);
      } else showSummary();
    },
    [showSummary]
  );

  const handleUpdate = useCallback(
    (payload) => {
      clearTimeout(poll.current.timer);
      // Phase 6: the server is still scoring / choosing -> show progress and ask again soon (1.5 s, slowing to 5 s)
      if (payload.status === 'in_progress' && payload.working) {
        setLive(null);
        setOffer(null);
        setLesson(null);
        setFeedback(null);
        setWorking({ work: payload.working, adaptive: payload.adaptive });
        const s = payload.working.job?.status;
        if (s !== 'failed' && s !== 'waiting_quota') {
          poll.current.timer = setTimeout(
            () => api(`/interviews/${id}/current`).then(handleUpdate).catch((e) => setError(e.message)),
            poll.current.delay
          );
          poll.current.delay = Math.min(5000, poll.current.delay * 1.3);
        }
        return;
      }
      poll.current.delay = 1500;
      // practice: show the scored answer(s) first, then continue on "Next question"
      const lr = payload.lastResult;
      if (lr?.cards?.length && !seenStep(lr.id)) {
        setWorking(null);
        setLive(null);
        setOffer(null);
        setLesson(null);
        setFeedback({ result: lr, next: payload });
        window.scrollTo(0, 0);
        return;
      }
      proceed(payload);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [proceed, id]
  );

  useEffect(() => {
    api(`/interviews/${id}/current`).then(handleUpdate).catch((e) => setError(e.message));
  }, [id, handleUpdate]);

  const retryStep = () => api(`/interviews/${id}/current?retry=1`).then(handleUpdate).catch((e) => setError(e.message));

  async function abandon() {
    if (!window.confirm('Abandon this session? Unanswered questions will be scored as 0. This cannot be undone.')) return;
    try {
      await api(`/interviews/${id}/abandon`, { method: 'POST' });
      showSummary();
    } catch (e) {
      setError(e.message);
    }
  }

  if (error) return <p className="text-sm text-error">{error}</p>;
  if (summary) {
    return (
      <div className="space-y-4">
        <button onClick={() => navigate('/')} className="text-sm text-ash-page hover:text-ink">← Journey</button>
        <InterviewResults interview={summary} />
      </div>
    );
  }
  if (feedback) {
    return (
      <div className="space-y-3">
        <PracticeFeedback
          id={id}
          result={feedback.result}
          next={feedback.next}
          onNext={() => {
            markSeen(feedback.result.id);
            proceed(feedback.next);
          }}
          onChoose={async (accept) => {
            markSeen(feedback.result.id);
            try {
              handleUpdate(await api(`/interviews/${id}/retry`, { method: 'POST', body: { accept } }));
            } catch (err) {
              if (err.status === 409 && err.data?.current) return handleUpdate(err.data.current);
              setError(err.message);
            }
          }}
        />
        <MasteryBars adaptive={feedback.next.adaptive} />
      </div>
    );
  }
  if (lesson) {
    return (
      <div className="space-y-3">
        <PendingLesson id={id} lesson={lesson} onUpdate={handleUpdate} />
        <MasteryBars adaptive={lesson.adaptive} />
        <div className="flex justify-between text-xs text-ash-page">
          <Link to="/" className="hover:text-ink">Leave for now</Link>
          <button onClick={abandon} className="hover:text-ink">Abandon session</button>
        </div>
      </div>
    );
  }
  if (offer) {
    return (
      <div className="space-y-3">
        <RetryOffer id={id} offer={offer} onUpdate={handleUpdate} />
        <div className="flex justify-end text-xs text-ash-page">
          <button onClick={abandon} className="hover:text-ink">Abandon session</button>
        </div>
      </div>
    );
  }
  if (working) {
    return (
      <div className="space-y-3">
        <Working work={working.work} onRetry={retryStep} />
        <MasteryBars adaptive={working.adaptive} />
        <div className="flex justify-between text-xs text-ash-page">
          <Link to="/" className="hover:text-ink">Leave for now</Link>
          <button onClick={abandon} className="hover:text-ink">Abandon session</button>
        </div>
      </div>
    );
  }
  if (!live) return <p className="text-sm text-ash-page">Loading…</p>;

  return (
    <div className="space-y-3">
      {/* key = question index: a fresh component (empty answer box, new timer) per question */}
      <LiveQuestion key={live.question.index} id={id} payload={live} onUpdate={handleUpdate} />
      <MasteryBars adaptive={live.adaptive} />
      <div className="flex justify-between text-xs text-ash-page">
        <Link to="/" className="hover:text-ink">Leave for now (the timer keeps running)</Link>
        <button onClick={abandon} className="hover:text-ink">Abandon session</button>
      </div>
    </div>
  );
}
