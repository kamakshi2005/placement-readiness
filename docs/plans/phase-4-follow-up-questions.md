# Phase 4 plan: follow-up questions

Status: **approved 2026-11-29 and implemented** (see CLAUDE.md "Phase 4" and the Decision log for the additions and
deviations: 15 s time-box, hint-leak check, follow-ups count towards the limits, FOLLOWUP_AFFECTS_MASTERY,
follow-ups/retries stored as questions of their own, hinted guess capped at 0.40).

## 1. Goal (in plain words)
Today every question stands alone: the student answers and the interview moves on. Phase 4 adds
two kinds of follow-up that react to **what the student actually wrote**:

1. **Probing follow-up** (realism; assessment and fixed modes): like a real interviewer, ask one
   short question that digs into the student's own answer: clarify a vague claim, go deeper on
   something they said, challenge a statement that looks wrong, or ask about an important point
   they left out.
2. **Scaffolding** (practice mode): when a weak skill gets a low score, offer **one hint and a
   second attempt** at the same question, so practice can reach higher success without changing
   the difficulty level (the Phase 3 limit: easy questions give only ~43–52 % success on weak
   skills).

Both must keep mastery honest: an answer given after a probe or a hint is **not** the same
evidence as an unaided first answer (section 5).

## 2. Context and constraints
- Fixed interviews score answers **at the end** (background); adaptive sessions score **each
  answer immediately**. Practice shows feedback (key points + model answer) right after scoring.
- Free tier: flash 20 requests/day (question writing; already used by analyses, fixed interviews
  and bank batches) → **follow-ups and hints run on the lite models** (500/day each).
- Mid-interview AI calls add waiting time: lite calls take 2–10 s, occasionally ~45–60 s when a
  model hangs and is retried.

## 3. Use 1: probing follow-up (assessment + fixed modes)
**When.** After a main answer, the code decides if a probe is allowed; then the AI decides if a
probe is worthwhile:
- allowed if: the answer was submitted (not skipped / timed out empty), has ≥ 25 words, the
  question has no follow-up yet, and the session has used fewer than its follow-up budget
  (fixed: **3 per interview**; assessment: **3 per session**, counted inside the 10-question cap);
- the probe call returns `worthProbing: false` when the answer is complete and clear, or too thin
  to probe (a probe of an empty answer is pointless — a weak answer is already clear evidence).

**What the probe call does** (one lite call, task `probe`, prompt `f1`): it reads the question, the
key points, the student's answer and — in assessment mode, where the answer is already scored — the
missing key points and accepted errors. It returns:
- `purpose`: `clarify` (vague claim) · `deepen` (something they said, one level further) ·
  `challenge` (a statement that looks wrong) · `missing` (an important key point not mentioned);
- `quote`: the exact words from the student's answer the follow-up refers to (verified against
  the answer like Phase 1 evidence; a probe whose quote can't be found is dropped);
- `question`: ONE question (≤ 35 words; same single-question code check as Module 3);
- a short reference answer + 2–4 key points for scoring the follow-up answer.

**Rules for the probe prompt:** refer to the student's own words; never state the answer or a key
point in the question (a `missing` probe asks *about* the area — "How would you handle
authentication here?" — not "Did you know JWT tokens expire?"); never ask for code.

**Flow.** Fixed mode: the follow-up is shown right after the main answer, before the next planned
question ("Thinking of a follow-up…" while the lite call runs; if it fails or times out, the
interview simply continues — a follow-up is optional). Assessment: same, using the evaluation that
already exists. Timer: **90 s** for follow-ups. Follow-up answers are scored like any answer
(fixed: at the end; assessment: immediately).

**What the student sees afterwards:** the follow-up nested under its main question, with "Why we
asked this" (purpose + the quoted words from their answer) and its own score and evidence.

## 4. Use 2: scaffolding in practice mode (hint + second attempt)
**When.** In practice mode, after the first attempt is scored: if the skill was **weak before the
answer (P < 50 %)** and the score is **below 60**, the student gets a choice:
"Score 35. Try once more with a hint, or see the full feedback?" (one hint, one retry per
question; never for strong skills, never after a good score).

**Order matters.** The full feedback (key points, model answer) would give the second attempt away,
so: **score only → hint → second attempt → then full feedback for both attempts.** If the student
chooses "see feedback", it is shown as today and there is no retry.

**The hint.** A hint points towards the most important key point the first attempt missed,
without stating it ("Think about what happens to the session when the server restarts."). To save
quota, hints are **written with each bank item** (one per key point, prompt `b2`) and checked once by
the existing quality check (`c2`: does the hint avoid giving the key point away?). Items already in
the bank get their hints added lazily by one lite call per item the first time they are needed,
then stored. Which hint: the first missing key point in the item's own order (the writer lists key
points most important first).

**Second attempt.** The student sees the question again with their first answer and the hint, and
writes a revised answer (timer 120 s). It is scored like any answer. Feedback then shows both
attempts side by side and how the hint changed the score.

## 5. Mastery: hinted and probed answers are weaker evidence
Phase 2–3 mastery treats each answer as independent evidence about the skill. Two things break
that for the new answers:

**Hinted second attempts** carry less information about mastery, for two reasons:
1. **A hint makes a good answer more likely even without mastery.** In BKT terms the hint raises
   *guess* (P(score ≥ 60 | not mastered)). So the retry is read with a **hinted guess**:
   `guess_hint = guess + 0.25 · (1 − guess)` (easy 0.35 → 0.51, medium 0.20 → 0.40, hard 0.08 → 0.31),
   slip unchanged. A good hinted answer therefore moves mastery up much less than the same score
   unaided; a **poor** hinted answer is still strong evidence against mastery (even with help,
   the student couldn't do it).
2. **The retry is not independent of the first attempt** (same question, same minute, same
   misunderstanding) → its evidence weight is **halved** (× 0.5, on top of the scoring
   confidence), like the Phase 2 near-duplicate rule.

**Probing follow-ups** are about the same question and asked straight after it → also **correlated**
with the main answer → weight **× 0.5**. A `missing` probe also cues the topic (like a mild hint)
→ it uses the hinted guess as well; `clarify` / `deepen` / `challenge` probes use the normal
level values.

No learning step is applied before a retry or a follow-up: they come before any feedback.

All of this goes into the evidence "why" log, e.g. *"score 72 on a hinted second attempt — counted
× 0.48 (hint, second attempt) and read with a higher chance of a good score without mastery"*.

## 6. Data and API
- **Answer**: new `kind: 'main' | 'followup' | 'retry'` (default `main`); the unique index becomes
  (session, questionIndex, kind). Existing documents get `kind: 'main'`; a one-time index
  migration replaces the old (session, questionIndex) index (no data is deleted).
- **InterviewSession question**: `followUp` (text, purpose, verified quote span, reference + key
  points — server-only —, time limit, shown-at, model/version/prompt) and `hint` (key point id,
  text, shown-at); the session pointer gets a `stage` (`main | followup | retry`) so the existing
  timer / refresh / timed-out logic works per stage.
- **Item**: each key point may carry a `hint`; `promptVersion b2` for new items, `hintsVersion`
  for backfilled hints.
- **Mastery evidence**: `kind` + `hinted` on each evidence item; weights and guess as in section 5.
- **API**: unchanged routes. After a main answer the response may contain `followUp` (fixed /
  assessment) or `retryOffer` (practice: score + hint available); `POST /answer` takes
  `kind: 'followup' | 'retry'`; a new `POST /api/interviews/:id/decline-retry` shows the feedback
  without a retry.
- **Results**: follow-ups and retries nested under their main question; per-skill tables count
  them with their weights.

## 7. Quota budget
| Use | Calls | Where |
|---|---|---|
| Probe decision + writing | 1 lite call per eligible main answer (≤ 3 probes/session; the call is also made when it decides *not* to probe, so ≤ ~6 calls per session) | `probe` → 3.5-flash-lite, fallback 3.1-flash-lite |
| Scoring a follow-up / retry answer | 2–3 lite calls each | existing scoring tasks |
| Hints for new bank items | 0 extra (written in the same flash batch; checked in the same lite check) | `questions`, `item_check` |
| Hints for existing items | 1 lite call per item, once | `hint` → lite |
| **Per session (worst case)** | fixed or assessment: ~6 + 3 × 3 ≈ **15 lite**; practice: ~5 retries × 3 + a few backfills ≈ **20 lite**; **0 extra flash** | |

Building and testing: ~37 hint backfills (batched, ~4 calls) + live checks (~3 probes, ~3 retries)
≈ **40–60 lite calls** (≈ 10 % of one lite model's day) and **0–1 flash** (only if new items are
needed). Everything else is unit tests and simulation (no AI). New live calls are recorded as
fixtures.

## 8. Testing and validation (acceptance criteria)
- **Unit tests**: probe gating (skipped / short answers, budget, one per question); quote
  verification drops invented quotes; stage machine (main → followup → next; main → retry →
  feedback; decline-retry); retry offered only for weak skills (P < 50 %) with score < 60; hint =
  first missing key point; evidence weights and hinted guess (a good hinted retry moves mastery
  less than the same unaided score; a poor hinted retry still moves it down; higher score never
  weaker evidence); index migration on a copy.
- **Simulation** (extend `sim:adaptive` practice check, no AI): simulated students where a hint
  truly raises a non-master's success chance; report (a) practice success with scaffolding vs
  without, (b) mastery accuracy and false-mastery rate when hinted answers are **discounted** (this
  plan) vs **treated as unaided** — to show the discount is needed.
- **Probe quality check (live, small)**: ~10 recorded probes reviewed in the report: does the quote
  exist, is it one question, does it avoid giving the answer away, does the purpose fit.
- **Live end-to-end**: a fixed interview with probes, an assessment with a probe, a practice
  session with a hint + retry and with a declined retry; browser check of both flows.

## 9. Defaults (approved together with this plan unless changed)
1. Probes in **fixed and assessment** modes only; scaffolding in **practice** only.
2. Probe budget **3 per session**, at most 1 per main question; eligible answers ≥ 25 words; the
   AI may decline to probe. Probes include HR questions in fixed interviews (realism), but HR
   follow-ups never affect mastery (no skill).
3. Retry offer only when the skill was **< 50 % before** the answer and the score is **< 60**;
   one hint, one retry per question; the student can decline.
4. Hints written with bank items (`b2`) and checked (`c2`); existing items backfilled lazily.
5. Evidence: retries × 0.5 with hinted guess = guess + 0.25·(1 − guess); probes × 0.5, `missing`
   probes also hinted; no learning step before a retry or follow-up.
6. Timers: follow-up 90 s, retry 120 s.
7. Models: `probe` and `hint` tasks on lite (3.5-flash-lite first); no new flash usage.

## 10. Risks
- **Waiting mid-interview**: a probe adds one lite call (usually 2–10 s, sometimes ~60 s) between
  questions; mitigated by the timeout + "continue without a follow-up" fallback.
- **Probes or hints that give the answer away** would inflate scores; the prompt rules, the
  quote check and the hint check reduce but don't eliminate this; the hinted-guess discount limits
  the damage to mastery.
- **More complex session flow** (stages per question) — more places for timer/refresh bugs; covered
  by the stage-machine tests.
- **The hint discount values are assumptions** (guess + 25 %, × 0.5); only real data can calibrate
  them. The simulation shows sensitivity, not truth.
- **Lite models write the probes**: lower quality than flash; reviewed in the probe quality check.

## 11. Out of scope for Phase 4
Chains of follow-ups (more than one per question), voice, follow-ups in practice mode (practice
uses hints instead), the Phase 5 study, a job queue (Phase 6).
