import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { plural, masteryText, changeMessage } from '../lib/format.js';

const CATEGORY_LABEL = { technical: 'Technical', project: 'Project', hr: 'HR' };
const SOURCE_LABEL = {
  missing: 'skill gap (missing)',
  partial: 'skill gap (partial)',
  matched: 'resume skill check',
  general: 'general',
  resume: 'your projects',
  hr: 'HR',
  adaptive: 'chosen adaptively',
};
const STATUS_LABEL = { answered: 'answered', skipped: 'skipped', timed_out: 'time ran out', not_reached: 'not reached' };
const KP_STYLE = { covered: 'text-sage-ink', partial: 'text-warn', missing: 'text-ash' };
const KP_ICON = { covered: '✓', partial: '½', missing: '✗' };

/** "62" or "62, range 58–66" — a range, not ±, because 2–3 runs can't support a ± statistic */
function ScoreText({ e }) {
  return (
    <span>
      <span className="text-2xl font-semibold text-ink">{e.score}</span>
      {e.scoreMax > e.scoreMin && (
        <span className="text-sm text-ash-page">
          , range {e.scoreMin}–{e.scoreMax}
        </span>
      )}
    </span>
  );
}

/**
 * The answer with evidence highlighted: green = earned a key point, amber = partly earned it,
 * red = a statement the examiners agreed is wrong. Hover shows why.
 */
function HighlightedAnswer({ text, keyPoints, errors, generic = [] }) {
  const spans = [
    // Phase 9 (HR): phrasing a majority of the examiners found generic / memorised-sounding
    ...generic.map((g) => ({ start: g.start, end: g.end, kind: 'generic', note: 'Sounds memorised: say it with your own example' })),
    ...errors.map((e) => ({ start: e.start, end: e.end, kind: 'error', note: `Incorrect: ${e.explanation}` })),
    ...keyPoints.flatMap((k) =>
      k.evidence.map((s) => ({ start: s.start, end: s.end, kind: k.label, note: `Key point (${k.label}): ${k.text}` }))
    ),
  ];
  if (!spans.length) return <span>{text}</span>;

  // Cut the text at every span boundary; each piece takes the most important span covering it
  // (error > covered > partial), and its tooltip lists all notes for that piece.
  const priority = { error: 3, covered: 2, partial: 1, generic: 0.5 };
  const cuts = [...new Set([0, text.length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  const pieces = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    const covering = spans.filter((s) => s.start <= a && s.end >= b);
    const top = covering.sort((x, y) => priority[y.kind] - priority[x.kind])[0];
    pieces.push({ text: text.slice(a, b), kind: top?.kind, note: [...new Set(covering.map((s) => s.note))].join('\n') });
  }
  const style = {
    error: 'bg-card text-ink underline decoration-warn decoration-wavy decoration-2',
    covered: 'bg-sage-tint',
    partial: 'bg-mocha/40',
    generic: 'bg-transparent underline decoration-masala decoration-dotted decoration-2 underline-offset-2',
  };
  return pieces.map((p, i) =>
    p.kind ? (
      <mark key={i} title={p.note} className={`rounded-sm text-inherit ${style[p.kind]}`}>
        {p.text}
      </mark>
    ) : (
      <span key={i}>{p.text}</span>
    )
  );
}

/** A 0–4 (or 0–1) dimension as a bar, with the runs' min–max shown as a thin band */
function DimBar({ label, d, max }) {
  if (!d) return null;
  const pct = (x) => `${(x / max) * 100}%`;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-24 shrink-0 text-ash-page">{label}</span>
      <div className="relative h-2 flex-1 rounded bg-flour">
        <div className="absolute inset-y-0 left-0 rounded bg-masala" style={{ width: pct(d.value) }} />
        {d.max > d.min && (
          <div
            className="absolute -inset-y-0.5 rounded border border-masala"
            style={{ left: pct(d.min), width: `calc(${pct(d.max)} - ${pct(d.min)})` }}
            title={`runs ranged ${d.min}–${d.max}`}
          />
        )}
      </div>
      <span className="w-12 shrink-0 text-right tabular-nums text-ink">
        {max === 1 ? `${Math.round(d.value * 100)}%` : `${d.value}/4`}
      </span>
    </div>
  );
}

function ModelAnswer({ sessionId, index, alreadyShown }) {
  const [ref, setRef] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  async function toggle() {
    if (!open && !ref) {
      try {
        const d = await api(`/interviews/${sessionId}/answers/${index}/reference`, { method: 'POST' });
        setRef(d.reference);
      } catch (e) {
        return setError(e.message);
      }
    }
    setOpen((o) => !o);
  }

  return (
    <div className="mt-3">
      <button onClick={toggle} className="text-sm font-medium text-ink underline-offset-2 hover:underline">
        {open ? '▾ Hide model answer' : '▸ Show model answer'}
      </button>
      {!open && !alreadyShown && (
        <span className="ml-2 text-xs text-ash-page">(viewing it is recorded, so later practice can account for it)</span>
      )}
      {error && <p className="text-xs text-error">{error}</p>}
      {open && ref && (
        <div className="mt-2 rounded-btn border border-line bg-flour p-3 text-sm text-ink">
          <p className="whitespace-pre-line">{ref.answer}</p>
        </div>
      )}
    </div>
  );
}

// Phase 4: why a follow-up was asked (shown after the interview, not during it)
export const PURPOSE_TEXT = {
  clarify: 'to clarify something you wrote',
  deepen: 'to go one step deeper into something you wrote',
  challenge: 'to check a statement you made',
  missing: 'about an important area your answer did not mention',
};

/** Phase 4 note under a follow-up / retry: what it means for averages and mastery */
function DependentNote({ it, followUpsAffectMastery }) {
  if (it.kind === 'retry' && it.category === 'hr') {
    return <p className="mt-1 text-xs text-ash-page">A second attempt using the feedback: not part of the averages.</p>;
  }
  if (it.kind === 'retry') {
    return (
      <p className="mt-1 text-xs text-ash-page">
        A second attempt after a hint: not part of the averages, and it counts as weaker evidence of mastery than an unaided answer (half weight, and a good score
        is expected more often with a hint).
      </p>
    );
  }
  if (it.kind === 'followup') {
    return (
      <p className="mt-1 text-xs text-ash-page">
        A follow-up is not part of the averages.{' '}
        {it.category === 'hr'
          ? 'HR answers never affect skill mastery.'
          : followUpsAffectMastery
            ? 'It counts towards skill mastery at half weight (it is not independent of your answer before it).'
            : 'For now it does not change your skill mastery (follow-ups are still being reviewed).'}
      </p>
    );
  }
  return null;
}

/** Phase 9: HR practice only (D5): practice numbers per skill instead of mastery */
export function HrPracticeSummary({ a }) {
  const done = a.targets.filter((t) => t.practice?.answers > 0);
  return (
    <div className="mt-4 space-y-2">
      {a.endReason && <p className="text-sm text-ink">{a.endReason}</p>}
      <p className="text-xs text-ash-page">HR is practice only for now: your answers get feedback but are not counted in readiness.</p>
      {done.length > 0 && (
        <table className="text-sm">
          <thead>
            <tr className="text-left text-xs text-ash-page">
              <th className="pr-6 font-medium">HR skill</th>
              <th className="pr-6 font-medium">Answers</th>
              <th className="font-medium">Average score</th>
            </tr>
          </thead>
          <tbody>
            {done.map((t) => (
              <tr key={t.skill}>
                <td className="pr-6 text-ink">{t.name}</td>
                <td className="pr-6 tabular-nums text-ash-page">{t.practice.answers}</td>
                <td className="tabular-nums text-ink">{t.practice.mean}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// exported: practice mode shows the same card right after each answer
export function AnswerCard({ sessionId, it, number, followUpsAffectMastery = false }) {
  const e = it.evaluation;
  const kind = it.kind || 'main';
  const hr = !!e?.rubric || (it.category === 'hr' && it.skillSource === 'hr'); // Phase 9: HR practice answer
  const title = kind === 'followup' ? 'Follow-up' : kind === 'retry' ? (hr ? 'Second attempt, using the feedback' : 'Second attempt, with a hint') : `Q${number ?? it.index + 1}`;
  return (
    <div className={`rounded-card border bg-card p-5 ${kind === 'main' ? 'border-line' : 'ml-4 border-line border-l-4 border-l-mocha sm:ml-8'}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium text-ink">
          {title} · {CATEGORY_LABEL[it.category]}
        </span>
        {!hr && <span className="rounded bg-flour px-2 py-0.5 text-ash-page">{it.difficulty}</span>}
        {!hr && <span className="rounded bg-flour px-2 py-0.5 text-ash-page">{SOURCE_LABEL[it.skillSource]}</span>}
        {it.skills.map((s) => (
          <span key={s} className="rounded bg-mocha/40 px-2 py-0.5 text-masala">{s}</span>
        ))}
      </div>
      <p className="mt-2 text-ink">{it.text}</p>
      {kind === 'followup' && it.followUp ? (
        <p className="mt-1 text-xs text-ash-page">
          Why we asked this: {PURPOSE_TEXT[it.followUp.purpose] || 'a follow-up on your answer'}
          {it.followUp.quote && <>, about your words “{it.followUp.quote}”</>}.
        </p>
      ) : (
        kind === 'main' && it.selection?.reason && <p className="mt-1 text-xs text-ash-page">Why this question: {it.selection.reason}</p>
      )}
      {kind === 'retry' && it.hint && (
        <p className="mt-1 rounded-btn bg-mocha/40 px-3 py-1.5 text-xs text-masala">
          <span className="font-medium">{hr ? 'Next step shown:' : 'Hint shown:'}</span> {it.hint}
        </p>
      )}
      <DependentNote it={{ ...it, kind }} followUpsAffectMastery={followUpsAffectMastery} />

      <div className="mt-3 flex flex-wrap items-baseline gap-3">
        {e ? <ScoreText e={e} /> : <span className="text-sm text-ash-page">Scoring…</span>}
        {it.answer && it.answer.status !== 'answered' && (
          <span className="rounded bg-mocha/40 px-2 py-0.5 text-xs font-medium text-masala">{STATUS_LABEL[it.answer.status]}</span>
        )}
        {e?.uncertain && (
          <span className="rounded bg-mocha/40 px-2 py-0.5 text-xs font-medium text-masala" title={e.uncertainReasons.join('\n')}>
            uncertain score
          </span>
        )}
      </div>
      {e?.uncertain && <p className="mt-1 text-xs text-masala">{e.uncertainReasons.join(' ')}</p>}
      {e?.method === 'auto' && <p className="mt-1 text-xs text-ash-page">Scored 0 automatically ({e.autoReason}).</p>}

      {it.answer?.text?.trim() && (
        <div className="mt-3 whitespace-pre-line rounded-btn bg-flour p-3 text-sm leading-relaxed text-ink">
          {e?.method === 'llm' ? <HighlightedAnswer text={it.answer.text} keyPoints={e.keyPoints} errors={e.errors} generic={e.genericSpans} /> : it.answer.text}
        </div>
      )}

      {e?.method === 'llm' && (
        <div className="mt-4 grid gap-5 md:grid-cols-2">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-ash-page">{hr ? 'What a good answer shows' : 'Key points'}</p>
            <ul className="mt-2 space-y-1 text-sm">
              {e.keyPoints.map((k) => (
                <li key={k.id} className="flex gap-2">
                  <span className={`w-4 shrink-0 font-semibold ${KP_STYLE[k.label]}`} title={k.label}>{KP_ICON[k.label]}</span>
                  <span className="text-ink">
                    {k.text}
                    {k.unresolved && <span className="ml-1 text-xs text-masala">(examiners split)</span>}
                  </span>
                </li>
              ))}
            </ul>
            {e.errors.length > 0 && (
              <>
                <p className="mt-3 text-xs font-medium uppercase tracking-wide text-ash-page">Incorrect statements</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-warn">
                  {e.errors.map((x, i) => (
                    <li key={i}>
                      "{x.text}" — {x.explanation}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-wide text-ash-page">Rubric</p>
            {hr ? (
              <>
                <DimBar label="Specific (30%)" d={e.dimensions.specificity} max={4} />
                <DimBar label="On the question (25%)" d={e.dimensions.relevance} max={4} />
                <DimBar label="Structure (20%)" d={e.dimensions.structure} max={4} />
                <DimBar label="Your own words (15%)" d={e.dimensions.authenticity} max={4} />
                <DimBar label="Length (10%)" d={e.dimensions.length} max={1} />
                {e.dimensions.length?.band && (
                  <p className="text-xs text-ash-page">
                    {e.dimensions.length.words} words; aim for about {e.dimensions.length.band[0]}–{e.dimensions.length.band[1]}.
                  </p>
                )}
              </>
            ) : (
              <>
                <DimBar label="Coverage (40%)" d={e.dimensions.coverage} max={1} />
                <DimBar label="Correctness (30%)" d={e.dimensions.correctness} max={4} />
                <DimBar label="Depth (20%)" d={e.dimensions.depth} max={4} />
                <DimBar label="Clarity (10%)" d={e.dimensions.clarity} max={4} />
              </>
            )}
            <p className="pt-1 text-xs text-ash-page">
              Scored {e.runs.length}× independently ({e.runs.map((r) => `${r.variant}: ${r.overall}`).join(', ')}).
              {e.refSimilarity != null && ` Similarity to model answer: ${e.refSimilarity.toFixed(2)} (not part of the score).`}
            </p>
          </div>
        </div>
      )}

      {e && (e.feedback?.strengths?.length > 0 || e.feedback?.improvements?.length > 0 || e.feedback?.jdGaps?.length > 0) && (
        <div className="mt-4 grid gap-4 text-sm md:grid-cols-2">
          {e.feedback.strengths?.length > 0 && (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-sage-ink">Strengths</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
                {e.feedback.strengths.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            </div>
          )}
          {(e.feedback.improvements?.length > 0 || e.feedback.jdGaps?.length > 0) && (
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-warn">To improve</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
                {e.feedback.improvements?.map((s, i) => <li key={i}>{s}</li>)}
                {e.feedback.jdGaps?.map((s, i) => <li key={`jd${i}`} className="text-ash-page">{s}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {hr && e?.nextStep && (
        <p className="mt-4 rounded-btn bg-flour px-3.5 py-2.5 text-sm text-ink">
          <span className="font-semibold text-masala">Next step:</span> {e.nextStep}
        </p>
      )}
      {hr && e?.scriptHint && (
        <p className="mt-2 text-xs text-ash-page">
          Parts of this answer are close to a common memorised answer. Interviewers hear those often; your own example stands out more. (Not part of the score.)
        </p>
      )}
      {e && kind !== 'retry' && !hr && <ModelAnswer sessionId={sessionId} index={it.index} alreadyShown={it.answer?.referenceShown} />}
    </div>
  );
}

const pctTxt = (x) => `${Math.round(x * 100)}%`;

/** Adaptive sessions: mastery of each target skill at the start vs now, and "study first" notes */
export function AdaptiveSummary({ a }) {
  if (a.domain === 'hr' && a.practiceOnly) return <HrPracticeSummary a={a} />;
  return (
    <div className="mt-4 space-y-2">
      {a.endReason && <p className="text-sm text-ink">{a.endReason}</p>}
      <table className="text-sm">
        <thead>
          <tr className="text-left text-xs text-ash-page">
            <th className="pr-6 font-medium">Skill</th>
            <th className="pr-6 font-medium">Mastery at start</th>
            <th className="font-medium">Now</th>
          </tr>
        </thead>
        <tbody>
          {a.targets.map((t) => {
            const d = t.pNow - t.pStart;
            return (
              <tr key={t.skill}>
                <td className="pr-6 text-ink">{t.name}</td>
                <td className="pr-6 tabular-nums text-ash-page">{pctTxt(t.pStart)}</td>
                <td className="tabular-nums text-ink">
                  {masteryText(t.pNow, t.range)}{' '}
                  {Math.abs(d) >= 0.01 && <span className={d > 0 ? 'text-sage-ink' : 'text-ash'}>({d > 0 ? '+' : ''}{Math.round(d * 100)})</span>}
                  {t.status === 'mastered' && <span className="ml-1 text-xs text-sage-ink">mastered</span>}
                  {t.status === 'confirming' && <span className="ml-1 text-xs text-masala">likely mastered, not yet confirmed</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
        {a.targets.some((t) => changeMessage(t.name, t.pStart, t.pNow)) && (
          <tfoot>
            <tr>
              <td colSpan={3} className="pt-3 text-sm text-ink">
                {a.targets.map((t) => changeMessage(t.name, t.pStart, t.pNow)).filter(Boolean).slice(0, 3).join(' ')}
              </td>
            </tr>
          </tfoot>
        )}
      </table>
      {a.stopped?.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-xs text-masala">
          {a.stopped.map((s) => (
            <li key={s.skill}>{s.reason}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function InterviewResults({ interview }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  // Poll while scoring runs in the background
  useEffect(() => {
    let stop = false;
    let timer;
    const load = async () => {
      try {
        const d = await api(`/interviews/${interview._id}/results`);
        if (stop) return;
        setData(d);
        if (['pending', 'running'].includes(d.scoring.status)) timer = setTimeout(load, 3000);
        // waiting for the daily AI quota: the server retries every 15 min, so check back slowly
        else if (d.scoring.status === 'waiting_quota') timer = setTimeout(load, 60000);
      } catch (e) {
        if (!stop) setError(e.message);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [interview._id]);

  if (error) return <p className="text-sm text-error">{error}</p>;
  if (!data) return <p className="text-sm text-ash-page">Loading results…</p>;

  const busy = ['pending', 'running'].includes(data.scoring.status);
  return (
    <div className="space-y-4">
      <div className="rounded-card border border-line bg-card p-6">
        <h1 className="text-3xl">
          {data.adaptive?.domain === 'hr'
            ? `HR practice ${interview.status === 'abandoned' ? 'ended early' : 'complete'}`
            : `Interview ${interview.status === 'abandoned' ? 'abandoned' : 'complete'}`}
        </h1>
        <p className="mt-1 text-sm text-ash-page">
          {data.adaptive?.domain !== 'hr' && `Attempt ${interview.attemptNumber} · `}
          {data.adaptive?.domain === 'hr' ? 'HR practice' : interview.mode === 'adaptive' ? `adaptive ${data.adaptive?.goal === 'assess' ? 'assessment' : 'practice'}` : interview.mode === 'gap' ? 'gap-focused' : interview.mode} ·{' '}
          {plural(data.items.filter((it) => (it.kind || 'main') === 'main').length, 'question')}
          {data.items.some((it) => it.kind === 'followup') && ` + ${data.items.filter((it) => it.kind === 'followup').length} follow-up(s)`}
          {data.items.some((it) => it.kind === 'retry') && ` + ${data.items.filter((it) => it.kind === 'retry').length} second attempt(s)`}
        </p>

        {data.adaptive && <AdaptiveSummary a={data.adaptive} />}

        {busy && (
          <div className="mt-4" role="status" aria-live="polite">
            <p className="text-sm text-ink">
              Scoring your answers… {data.scoring.done ?? 0} of {data.scoring.total ?? '?'} done
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded bg-track">
              <div className="h-full rounded bg-masala transition-all" style={{ width: `${((data.scoring.done || 0) / (data.scoring.total || 1)) * 100}%` }} />
            </div>
            <p className="mt-2 text-xs text-ash-page">
              Each answer is scored 2–3 times independently to check how certain the score is. This usually takes 1–3 minutes; you can leave and come back.
            </p>
          </div>
        )}
        {data.scoring.status === 'waiting_quota' && (
          <p className="mt-3 rounded-btn bg-mocha/40 p-3 text-sm text-masala" role="status">
            {data.scoring.error} Your answers are saved; you can leave this page.
          </p>
        )}
        {data.scoring.status === 'failed' && (
          <p className="mt-3 text-sm text-error">Some answers could not be scored: {data.scoring.error}</p>
        )}
        {data.scoring.status === 'none' && <p className="mt-3 text-sm text-ash-page">This interview has not been scored.</p>}

        {data.overall != null && !busy && (
          <div className="mt-4 flex flex-wrap items-end gap-6">
            <div>
              <p className="text-sm text-ash-page">Overall</p>
              <p className="text-4xl font-semibold text-ink">{data.overall}</p>
            </div>
            {data.skills.length > 0 && (
              <table className="text-sm">
                <thead>
                  <tr className="text-left text-xs text-ash-page">
                    <th className="pr-6 font-medium">Skill</th>
                    <th className="pr-6 font-medium">Score</th>
                    <th className="font-medium">Questions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.skills.map((s) => (
                    <tr key={s.skill}>
                      <td className="pr-6 text-ink">{s.skill}</td>
                      <td className="pr-6 tabular-nums text-ink">
                        {s.score}
                        {s.uncertain && <span className="ml-1 text-xs text-masala">uncertain</span>}
                      </td>
                      <td className="tabular-nums text-ash-page">{s.questions}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
        {!busy && data.overall != null && data.adaptive?.domain === 'hr' && (
          <p className="mt-3 text-xs text-ash-page">
            Highlights in your answers: <mark className="bg-sage-tint text-ink">green</mark> showed what a good answer needs, <mark className="bg-mocha/40 text-ink">rose</mark> partly,{' '}
            <span className="underline decoration-masala decoration-dotted decoration-2 underline-offset-2">dotted underline</span> sounds memorised. Hover for details.
          </p>
        )}
        {!busy && data.overall != null && data.adaptive?.domain !== 'hr' && (
          <p className="mt-3 text-xs text-ash-page">
            Highlights in your answers: <mark className="bg-sage-tint text-ink">green</mark> earned a key point,{' '}
            <mark className="bg-mocha/40 text-ink">rose</mark> partly, <mark className="bg-card text-ink underline decoration-warn decoration-wavy decoration-2">wavy underline</mark> was judged incorrect. Hover for details.
          </p>
        )}
      </div>

      {/* follow-ups and retries are nested under their main question */}
      {data.items
        .filter((it) => (it.kind || 'main') === 'main')
        .map((it, n) => (
          <div key={it.index} className="space-y-2">
            <AnswerCard sessionId={interview._id} it={it} number={n + 1} />
            {data.items
              .filter((x) => x.kind && x.kind !== 'main' && x.parentIndex === it.index)
              .map((x) => (
                <AnswerCard key={x.index} sessionId={interview._id} it={x} followUpsAffectMastery={data.followUpsAffectMastery} />
              ))}
          </div>
        ))}
    </div>
  );
}
