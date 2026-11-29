import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import InterviewResults, { AnswerCard } from '../components/InterviewResults.jsx';
import { useBusyTimer } from '../components/ProgressPanel.jsx';

const CATEGORY_LABEL = { technical: 'Technical', project: 'Project', hr: 'HR' };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const pct = (x) => `${Math.round(x * 100)}%`;

/** Adaptive sessions: live mastery of the target skills */
function MasteryBars({ adaptive }) {
  if (!adaptive) return null;
  const stopped = new Set((adaptive.stopped || []).map((s) => s.skill));
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Your target skills · {adaptive.goal === 'assess' ? 'assessment' : 'practice'}
      </p>
      <ul className="mt-2 space-y-1.5">
        {adaptive.targets.map((t) => (
          <li key={t.skill} className="flex items-center gap-2 text-xs">
            <span className="w-28 shrink-0 truncate text-slate-700" title={t.name}>{t.name}</span>
            <div className="relative h-2 flex-1 rounded bg-slate-100">
              <div className={`absolute inset-y-0 left-0 rounded ${t.status === 'mastered' ? 'bg-green-600' : 'bg-slate-600'}`} style={{ width: pct(t.pNow) }} />
              <div className="absolute -inset-y-0.5 w-px bg-green-600" style={{ left: '95%' }} title="mastered at 95%" />
            </div>
            <span className="w-24 shrink-0 text-right tabular-nums text-slate-700">
              {pct(t.pNow)}
              {stopped.has(t.skill) && <span className="ml-1 text-amber-700">· study first</span>}
              {t.status === 'mastered' && <span className="ml-1 text-green-700">· done</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------------- live question ----------------
function LiveQuestion({ id, payload, onUpdate }) {
  const { question, total, adaptive } = payload;
  const [text, setText] = useState('');
  const [left, setLeft] = useState(payload.remainingSec);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const deadline = useRef(Date.now() + payload.remainingSec * 1000);
  const sentRef = useRef(false);
  const waited = useBusyTimer(sending && !!adaptive);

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

  const low = left <= 30;
  const max = adaptive ? adaptive.maxQuestions : total;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex items-center justify-between text-sm">
        <span className="text-slate-500">
          Question {question.index + 1} of {adaptive ? `up to ${max}` : total} ·{' '}
          <span className="font-medium text-slate-700">{adaptive ? question.skill : CATEGORY_LABEL[question.category]}</span>
        </span>
        <span
          className={`tabular-nums rounded px-2 py-0.5 font-medium ${low ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'}`}
          aria-live={low ? 'polite' : 'off'}
        >
          {mmss(left)}
        </span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-slate-100">
        <div className="h-full rounded bg-slate-700" style={{ width: `${(question.index / max) * 100}%` }} />
      </div>

      <p className="mt-5 whitespace-pre-line text-lg text-slate-900">{question.text}</p>
      {question.reason && (
        <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="font-medium">Why this question?</span> {question.reason}
        </p>
      )}

      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={sending}
        rows={8}
        maxLength={5000}
        autoFocus
        placeholder="Type your answer here…"
        className="mt-4 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-slate-500 focus:ring-1 focus:ring-slate-500"
      />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          onClick={() => send('submit')}
          disabled={sending || !text.trim()}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {sending ? (adaptive ? 'Scoring…' : 'Saving…') : !adaptive && question.index + 1 === total ? 'Submit and finish' : 'Submit answer'}
        </button>
        <button
          onClick={() => window.confirm('Skip this question? It will be scored as 0 and you cannot come back to it.') && send('skip')}
          disabled={sending}
          className="rounded-md border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Skip
        </button>
        {sending && adaptive ? (
          <span className="text-xs text-slate-500" role="status" aria-live="polite">
            Scoring your answer and choosing the next question… {waited}s (usually 5–20 s; longer if new questions are written)
          </span>
        ) : (
          <span className="text-xs text-slate-500">When the timer ends, what you have typed is submitted automatically.</span>
        )}
      </div>
    </div>
  );
}

// ---------------- practice: feedback right after each answer ----------------
function PracticeFeedback({ id, result, next, onNext }) {
  const it = {
    index: result.questionIndex,
    category: 'technical',
    text: result.questionText,
    skills: result.questionSkill ? [result.questionSkill] : [],
    skillSource: 'adaptive',
    difficulty: result.questionLevel,
    selection: { reason: result.questionReason },
    answer: { text: result.answerText, status: result.answerStatus, referenceShown: false },
    evaluation: result.evaluation,
  };
  const changes = (result.masteryChange || []).filter((m) => Math.abs(m.after - m.before) >= 0.005);
  const done = next.status !== 'in_progress';
  return (
    <div className="space-y-3">
      <AnswerCard sessionId={id} it={it} />
      {changes.length > 0 && (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Mastery change</p>
          <ul className="mt-1">
            {changes.map((m) => (
              <li key={m.skill} className="tabular-nums text-slate-700">
                {m.name}:{' '}
                {m.beforeLearning != null && (
                  <span className="text-slate-500" title="Seeing feedback counts as a small learning step before your next answer">
                    {pct(m.beforeLearning)} + learning from feedback ={' '}
                  </span>
                )}
                {pct(m.before)} → <b>{pct(m.after)}</b>{' '}
                <span className={m.after > m.before ? 'text-green-700' : 'text-red-700'}>
                  ({m.after > m.before ? '+' : ''}
                  {Math.round((m.after - m.before) * 100)})
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.ended && <p className="text-sm text-slate-700">{result.ended}</p>}
      <button onClick={onNext} autoFocus className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800">
        {done ? 'See session results' : 'Next question'}
      </button>
    </div>
  );
}

export default function Interview() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [live, setLive] = useState(null); // payload from /current while in progress
  const [feedback, setFeedback] = useState(null); // practice: { result, next } shown before the next question
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  const showSummary = useCallback(async () => {
    setLive(null);
    setFeedback(null);
    const { interview } = await api(`/interviews/${id}`);
    setSummary(interview);
    window.scrollTo(0, 0);
  }, [id]);

  const proceed = useCallback(
    (payload) => {
      setFeedback(null);
      if (payload.status === 'in_progress') {
        setLive(payload);
        window.scrollTo(0, 0);
      } else showSummary();
    },
    [showSummary]
  );

  const handleUpdate = useCallback(
    (payload) => {
      // practice: show the scored answer first, then continue on "Next question"
      if (payload.lastResult?.evaluation) {
        setLive(null);
        setFeedback({ result: payload.lastResult, next: payload });
        window.scrollTo(0, 0);
        return;
      }
      proceed(payload);
    },
    [proceed]
  );

  useEffect(() => {
    api(`/interviews/${id}/current`).then(handleUpdate).catch((e) => setError(e.message));
  }, [id, handleUpdate]);

  async function abandon() {
    if (!window.confirm('Abandon this session? Unanswered questions will be scored as 0. This cannot be undone.')) return;
    try {
      await api(`/interviews/${id}/abandon`, { method: 'POST' });
      showSummary();
    } catch (e) {
      setError(e.message);
    }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (summary) {
    return (
      <div className="space-y-4">
        <button onClick={() => navigate('/')} className="text-sm text-slate-500 hover:text-slate-900">← Dashboard</button>
        <InterviewResults interview={summary} />
      </div>
    );
  }
  if (feedback) {
    return (
      <div className="space-y-3">
        <PracticeFeedback id={id} result={feedback.result} next={feedback.next} onNext={() => proceed(feedback.next)} />
        <MasteryBars adaptive={feedback.next.adaptive} />
      </div>
    );
  }
  if (!live) return <p className="text-sm text-slate-500">Loading…</p>;

  return (
    <div className="space-y-3">
      {/* key = question index: a fresh component (empty answer box, new timer) per question */}
      <LiveQuestion key={live.question.index} id={id} payload={live} onUpdate={handleUpdate} />
      <MasteryBars adaptive={live.adaptive} />
      <div className="flex justify-between text-xs text-slate-500">
        <Link to="/" className="hover:text-slate-900">Leave for now (the timer keeps running)</Link>
        <button onClick={abandon} className="hover:text-red-700">Abandon session</button>
      </div>
    </div>
  );
}
