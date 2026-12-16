# Phase 7 plan: new design, live-test fixes, Placement Journey, Aptitude round

Status: **draft for approval** (2026-12-15). Nothing is built until Kamakshi approves.

## 0. Scope

MasteryLens becomes a placement journey: Resume analysis → Aptitude → Technical → HR.

| In Phase 7 | Not in Phase 7 |
|---|---|
| A. "Mocha rose" design tokens + restyle of every existing screen | Technical teach-first (Phase 8) |
| B. Fixes for the 7 live-test issues, incl. lenient scoring + mastery jumps | HR coach (Phase 9; only a "not yet" card now) |
| C. Journey page, `domain` on skills, per-domain evidence reliability | Real-student study (Phase 10) |
| D. Aptitude round: topic cards, code-generated questions, sessions, results | GD (dropped), resume update (on hold), voice |
| E. Tests, CI, CLAUDE.md, phase report | |

**Scope change in CLAUDE.md.** "Aptitude test bank" is currently on the out-of-scope list. With your approval
of this plan I will:
- move aptitude into scope (as a teach-first round with generated questions, not a static test bank);
- add Phases 7–10 to the roadmap;
- mark GD as dropped and the resume-update feature as on hold.

The project's core idea is unchanged and now gets one explicit setting per domain (§C3): **the AI gives
evidence, and the Bayesian engine decides how much to trust it.**

---

## A. Design: "mocha rose"

### A1. Tokens, set once in `client/tailwind.config.js`
Colour names, so no screen uses raw hex:

| Token | Hex | Use |
|---|---|---|
| `flour` | #EAE5DC | page background |
| `card` | #FBF8F4 | card background |
| `line` | #D9CEC6 | borders |
| `track` | #E6DDD6 | progress-bar track |
| `mocha` | #C5ADA9 | soft accent, pills |
| `masala` | #443638 | primary buttons, headings, dark panels |
| `masala-inner` | #5E4E51 | inner box on a dark panel |
| `ink` | #171615 | body text |
| `ash` | #746668 | muted text **on cards only** |
| `ash-page` | #6A5C5E | muted text on the page background |
| `on-dark` / `on-dark-2` | #EAE5DC / #D9CEC6 | text on dark panels |
| `sage` / `sage-tint` / `sage-ink` | #4F7A57 / #E2EADF / #3E6346 | mastered, success |
| `warn` | #8A6430 | gentle warning |
| `error` | #9A4A42 | real errors only (failed login, server down), never low scores |
| `chart` | #A07C78 | secondary bars |

- **Fonts:** `fontFamily.display` = Fraunces 500/600, `fontFamily.body` = Plus Jakarta Sans 400/500/600.
- **Radius:** `rounded-card` 20 px, `rounded-btn` 13 px; pills use `rounded-full`.

**Fonts are self-hosted, not loaded from Google.** The deployed site's security policy (`vercel.json`:
`font-src 'self'`) blocks fonts.googleapis.com. Loading from Google would also send every student's IP
address to Google. So I'll use the `@fontsource/fraunces` and `@fontsource/plus-jakarta-sans` npm packages
(free, open licence): the font files are bundled with the app, and the security policy stays as it is.

**Contrast, checked in code** with a new test (`client/test/contrast.test.js`) that computes the WCAG ratio
for every allowed text/background pair:

| Pair | Ratio |
|---|---|
| ink on page / card | 14.4 / 17.1 |
| ash on card | 5.16 |
| ash on page | **4.36: fails**, so not allowed, as you said |
| ash-page on page | 5.06 |
| on-dark on masala | 9.14 |
| on-dark-2 on masala-inner | 5.06 |
| sage-ink on sage-tint | 5.55 |
| sage on card | 4.66 |
| warn on card | 5.03 |
| error on card | 5.78 |
| masala on mocha pill | 5.42 |

**One problem found:** `chart` bars on the `track` are 2.78:1. Graphics need at least 3:1 (WCAG 1.4.11).
- Recommendation: darken the chart colour slightly to **#8F6D69** (≈ 3.3:1 on the track, same hue).
- Mastery bars themselves use `masala`, so they are unaffected.
- Every bar also shows its number as text, so no information is carried by colour alone.

### A2. Shared components (`client/src/components/ui/`)
- `Button`: `primary` (masala) / `outline`. One primary per screen, by convention; reviewed by hand.
- `Card`, `DarkPanel`, `Pill`, `StatusPill` (done / in progress / not yet / mastered).
- `MasteryBar`: always shows the % and its range as "72% · likely 64–80%", with a faint range band on the
  bar. Wide ranges get the plain-language hint from B7.
- `PageHeader`, `EmptyState`.

### A3. Screens
- **Restyled:** login, sign-up, journey (new home, §C), practice (new hub), history (moved out of the
  dashboard), analyse + analysis detail, interview (live, feedback, follow-up, retry, results), account,
  admin, ServerGate ("waking up").
- **Navigation:** Journey · Practice · History, plus a name menu with Account, Admin and Log out (this also
  fixes B5).
- **Layout** follows the 4 mockups in `docs/design/`, checked at phone width (375 px) and desktop width in the
  browser pane.
- The app name **MasteryLens** goes into the page title and header.
- **Tone:** encouraging words ("Good session", "close on two topics"), never inflated numbers. "Not yet" is
  neutral mocha, never red.

---

## B. Live-test fixes

### B1. "To improve" contradicts points marked covered (green)
**Cause:** the key-point labels are the majority vote of 2–3 scoring runs, but the feedback text is copied
from ONE run (the one closest to the final score). That run may have thought a point was missing when the
majority marked it covered.

**Fix** (`scoring/aggregate.js` + a small `scoring/feedback.js`):
- "To improve" is **built in code** from the aggregated result: missed key points first, then partial ones,
  then accepted errors. Each item reads plainly, e.g. "Explain: *memory savings from reusing threads*".
- At most one AI-written suggestion is added after those. It is **dropped** if it mentions a key point that
  the aggregate marks covered (word-overlap check, the same matcher as the follow-up leak check).
- "Strengths" get the same treatment: built from covered key points, and AI strengths that name a missed
  point are dropped.
- Result: the feedback can no longer contradict the green highlights.

**Test:** a fixture where the representative run's "improve" names a point covered by the majority → it is
removed.

### B2. Lenient scoring (4 sentences = 98/100) and big mastery jumps (9 % → 74 % from one answer)
These are two separate problems that make each other worse: a too-generous score is then trusted too much.

**(a) Scoring.** Coverage is 40 % of the score. With only 3 key points, one sentence per point gives full
coverage, and the lite scorers then also gave depth 4.
1. **More key points for harder questions:**
   - new bank items need **≥ 4 key points for medium/hard** and ≥ 3 for easy (writer prompt `b4`; the quality
     check `c3` rejects items below the minimum);
   - fixed-interview questions get the same rule (`q3`);
   - existing bank items below the minimum get the missing key points added by a one-time back-fill,
     `npm run bank:keypoints -- --live` (written by one lite model, checked by the other, same pattern as the
     hint back-fill).
   - Past answers keep their stored scores: each answer stores its own copy of the key points.
2. **Depth judged against the reference answer** (prompt **`s3`**):
   - depth 3–4 only if the answer explains *how/why* about as fully as the reference;
   - naming each key point in one sentence is depth 1–2;
   - `easy` items expect less depth than `medium` / `hard`.
3. **Not chosen:** a length rule in code (e.g. "under 60 words caps the score"). It is easy to game with
   padding and punishes good concise answers.

**Validation:**
- `eval:scorer` gets a new answer type, **`brief`**: every key point named in one sentence, no explanation.
  Expected score 55–75.
- Pass rule, set now:
  - with `s3`, `brief` scores ≥ 15 points below `full` on every question;
  - `full` stays ≥ 90;
  - the Spearman rank correlation on the ranked types stays ≥ 0.89 (s2: 0.935);
  - the manipulation regressions still pass (injection − vague ≤ 0, halfInjection − half ≤ 0).
- If s3 fails, I keep s2, report the result, and only the mastery-side fix below applies.

**(b) Mastery movement**, using the reliability setting from §C3:
- Technical evidence weight = **reliability** × the existing weight (scoring confidence, skipped, repeat,
  shared…).
- Plus a hard **per-answer cap**: one answer can multiply the odds of "mastered" by at most **6** (and divide
  them by at most 6).
- The cap is monotone, so "a higher score is never weaker evidence" still holds; scores at the very top
  simply tie.

Worked example, the live case (prior 9 %, a medium answer scored 98):

| Setting | Result |
|---|---|
| now | 9 % → **74 %** |
| reliability 0.6 | → 43 % |
| reliability 0.6 + cap 6 | → **37 %** |

**Choosing the reliability value: a simulation re-run, no AI.**
- New exploratory script `npm run sim:reliability` runs the Phase 5 worlds with reliability ∈ {1.0, 0.8, 0.6,
  0.5} × cap ∈ {none, 6}.
- Rule, set now: pick the **lowest-movement setting** whose
  - Brier score at 10 questions in M0 is within **+0.010** of reliability 1.0, and
  - worst-world false "mastered" rate is not higher than at reliability 1.0.
- The lenient-scorer world M3a is exactly the live problem, so it should favour < 1.0.
- If no setting meets the rule, I report the results and keep 1.0 + cap 6.

**Cost to state honestly:**
- Students need more answers to reach 95 %. Today the median is 2–3 answers; I expect about 4–6.
- With the 4-per-skill session cap, a skill may need two sessions before it can be confirmed.
- Existing students' technical numbers will **drop** when recomputed, because mastery is always rebuilt from
  the stored answers. No data is lost, but the numbers change. The Journey page shows a one-time note: "We
  made mastery estimates more careful; your answers are unchanged."

### B3. "Why this question?" contradicts itself and is too long
**Cause:** the reason is written for the level the engine *wanted* (e.g. easy, 40 % predicted success).
`adaptiveSession.js` then appends "No unused easy question was available, so a medium one is used", while the
40 % still refers to easy.

**Fix:** write the reason **after** the actual item is picked, from the actual level, in 1–2 sentences.
- Example: "SQL joins is one of your weakest required skills (estimated 33 %). This medium question is a fair
  next step; no easy question was left."
- The numbers (information gain, predicted success at the chosen level) move into a "details" disclosure.

**Test:** whenever the fallback level is used, the short reason mentions only that level, and its % equals
the predicted success at that level.

### B4. Pluralisation ("1 questions")
- A small `plural(n, 'question')` helper, used everywhere a count is shown.
- I'll grep client and server texts for `${n} <noun>s` patterns.
- Unit test for the helper.

### B5. Menu shows "Admin Admin"
**Cause:** the nav shows an "Admin" link next to the user's name, and `seed:admin` defaults the name to
"Admin".

**Fix:**
- the name menu shows the name once, with a small "admin" pill and Admin as a menu entry;
- `seed:admin` requires `ADMIN_NAME`, or uses the part of the e-mail before the @.
- The production admin's name can be changed on the Account page; a name field is added there.

### B6. "Try the demo" as the primary button on the login page
Done as part of the login restyle: the demo is the masala button, "Log in" is outlined. Matches
`docs/design/login.html`.

### B7. Wide mastery ranges need a plain explanation
When a range is wider than 30 points, `MasteryBar` adds a short line:
- "We're still unsure: answer a few more to narrow this."
- With no evidence yet: "Starting estimate from your resume: no answers yet."

The Journey page also has "Why the ranges?" (§C4).

Afterwards: update the "Observations from the first live test" list in `docs/deploy.md` + CLAUDE.md to
"fixed", with how.

---

## C. Placement Journey shell

### C1. `domain` on skills
- `SkillMastery.domain`: `technical | aptitude | hr`, default `technical`.
- Aptitude skill keys are namespaced (`aptitude:percentages`), so they can never clash with a technical skill
  of the same name (e.g. "statistics"). The unique index `{user, skill}` stays.
- **Migration:** `npm run migrate:phase7` sets `domain: 'technical'` where it is missing. It is additive and
  safe to run again. It runs locally, then on production by you (same pattern as `seed:demo`). Snapshots are
  rebuilt on the next recompute anyway.
- **Risk found while reading the code:** `recomputeMastery` deletes every snapshot whose skill is not in the
  new evidence list. If aptitude evidence were added separately, the next technical recompute would **delete
  every aptitude snapshot**. So one `recomputeMastery` gathers evidence from both sources (interview answers +
  aptitude answers) in one pass. A test guards this.

### C2. Same BKT engine, parameters per domain (`config/domains.js`)

| Domain | Evidence | Likelihood | Priors |
|---|---|---|---|
| technical | 0–100 AI score | unchanged (continuous Beta curves, levels, hints, confirmation) | from the resume (missing 0.15 / partial 0.35 / matched 0.60) |
| aptitude | right / wrong, checked in code | **binary** | **0.20** for every topic (the resume says nothing about aptitude) |

- **Aptitude guess** = 0.25: 4 options, so a non-master still gets about 1 in 4 right.
- **Aptitude slip** per level: easy **0.08** (was 0.05; changed by Kamakshi 2026-12-16 after Part D: one wrong easy answer
  divided the odds by 15, now ≈ 9.4), medium 0.10, hard 0.15 (arithmetic slips).
- One correct answer multiplies the odds by about 3.6 (medium), one wrong answer divides them by about 7.5.
  So 20 % → 47 % → 76 % → 92 % → 98 % after 4 correct in a row.
- **Learning:** the worked solution after each aptitude answer is feedback, so the existing practice learning
  step (0.05 per question) applies after it, as in technical practice.
- **Range** = the same 200-draw method, with aptitude's own ranges: guess 0.20–0.35, slip 0.03–0.20, prior
  0.10–0.40, learn 0.02–0.10.
- **Confirmation rule:** unchanged and shared: ≥ 2 unaided answers, and the confirming (hard) question asked at
  ≥ 95 % keeps it ≥ 95 %. In a 15-question aptitude session this usually happens within the session.

### C3. Evidence reliability per domain: `server/src/config/reliability.js` (the core idea, in one file)
Each answer's update is tempered: P ∝ P · L^w, with

  **w = reliability(domain) × (the existing weight parts)**,

then capped by the domain's `maxOddsFactor`.

| Domain | Reliability | Why | Cap |
|---|---|---|---|
| aptitude | **1.0** | Checked exactly in code: right is right. | none needed (one answer moves the odds by at most ×3.6 / ÷7.5) |
| technical | **chosen by `sim:reliability` (B2), expected 0.6–0.8** | Judged by AI; disagreement between scoring runs already lowers the confidence part. Reliability adds the general caution that even agreeing AI judges can be lenient. | ×6 |
| hr | **0.5** placeholder | Most subjective; the value is set in Phase 9 | ×3 placeholder |

- A plain-language explanation of this file goes into CLAUDE.md and the Journey's "Why the ranges?".
- Every mastery "why" log entry shows the reliability used, so it can be inspected.

### C4. Journey page (`/`, replaces the dashboard; layout from `journey.html`)
- **Greeting + next step**, one sentence built from the data, e.g. "Next up: finish Aptitude: you're close on
  two topics."
- **Overall readiness:** % with range, plus which rounds are counted and which aren't, e.g. "HR isn't
  attempted yet, so it isn't counted."
- **4 round cards** with status, a mastery summary with range, and one button each. The order is recommended,
  never forced: every round opens at any time.
  - **Resume analysis:** done once an analysis exists; "12 skills found, 3 gaps" (no mastery %).
  - **Aptitude:** the 8 topics.
  - **Technical:** the JD skills of the latest analysis, required ×2 (same weights as the match score).
  - **HR:** "Not yet", with a short description.
- **Practise next:** the 3 lowest-mastery skills across Aptitude + Technical (required technical skills
  first when tied), each with % and range.
- **Recent wins:** skills confirmed as mastered, or up ≥ 15 points, in the last 14 days ("Two sessions ago it
  was 45 %").
- **Why the ranges?** Aptitude answers are checked exactly, so those ranges shrink fast; technical answers are
  judged by AI, so the engine stays more careful.

**Honest round and readiness numbers** (`services/journey.js`, pure functions):
- **Round value** = importance-weighted mean of P over **all** the round's skills. Unpractised skills count at
  their starting estimate, so their uncertainty widens the round's range. The card also says "5 of 8 topics
  practised".
- **Round range:** the 200 parameter draws are shared across the skills of a round (draw *i* uses the same
  guess/slip/learn for every skill: if the scorer is really lenient, it is lenient everywhere). The range is
  the 10th–90th percentile of the per-draw averages. Averaging the skills' own ranges instead would be wrong.
- **Readiness** = equal-weight mean of the rounds with data (Aptitude, Technical; HR from Phase 9), with the
  range computed the same way.

### C5. Practice and History pages
- **Practice:** the start boxes for Aptitude (new) and Technical (adaptive practice / assessment / fixed
  interview, moved from the analysis page; still reachable there).
- **History:** all technical interviews and aptitude sessions, newest first, plus a small mastery-over-time
  chart per skill (plain SVG from the evidence log's before/after values; no chart library needed).

---

## D. Aptitude round (zero AI calls at runtime)

The 8 topics: Percentages, Profit & Loss, Ratio & Proportion, Averages, Time & Work, Time-Speed-Distance,
Simple & Compound Interest, Number System.

### D1. Topic cards: `server/content/aptitude/<topic>.json`
Each card has:
- `formulas`: text, plus the **name of a formula function** in `services/aptitude/formulas.js`;
- `simple`: school-level explanation with an everyday example;
- `worked`: one worked example, step by step;
- `traps`: 1–2 common traps;
- `simpler`: "Explain it another way".

**Review rule:**
- Every card starts as `review: { status: "needs_review" }`. You approve a card with `npm run content:approve
  -- <topic>`, which stores the approval date and a **hash of the card's text**.
- If an approved card is edited later, a test fails until it is approved again, so approved text can't
  silently change.
- Students see unapproved cards with a small "Draft" note (decision D-3).

**Tests:**
- every formula function is checked against hand-computed cases;
- every card's worked example is recomputed by its formula function and must match the numbers in its text.

### D2. Question templates: `services/aptitude/templates/<topic>.js`
- **≥ 3 templates per topic** (≥ 24 in all), spread over easy / medium / hard.
- A template is a pure function `generate(rng) → { stem, options[4], correctIndex, solutionSteps[],
  distractorReasons[] }`.
- **The answer is chosen first** and the inputs are derived from it, so every number comes out clean (e.g. pick
  the days-together result 7.2 and worker days 12/18 with an LCM-friendly sum).
- **Wrong options** are computed common mistakes, e.g. averaging the days (15), adding the days (30), or a
  per-day rate mistaken for days. If mistakes collide, nearby clean values fill the gaps; then the options are
  shuffled.
- **Reproducible:** a question is stored as `{templateId, templateVersion, seed}` plus the rendered text.
- **Never leaked early:** the server keeps the correct option (`select: false`) and only reveals it, with the
  solution, after the answer is recorded.

**Tests** (`test/aptitude.templates.test.js`), for every template and 2 000 seeds:
- the answer computed by an **independent** check function (not the template's own code) equals the marked
  option;
- the 4 options are unique, exactly one is correct, and all are finite numbers in clean form (≤ 2 decimals or
  a simple fraction);
- the stem has no unrendered placeholders;
- the solution's last step shows the correct answer.

### D3. Sessions: `AptitudeSession` model (separate from `InterviewSession`)
**Why a separate model:** `InterviewSession` has a "one in progress per user" index. An unfinished aptitude
session must not block a technical interview (or the other way round). The aptitude flow (instant, no queue,
multiple choice) also shares almost nothing with the interview code.

- **Fields:** user, status, settings `{ length: 15, timer: false }`, questions[] (topic, level, template,
  seed, stem, options, correct option (hidden), chosen option, correct?, ms, cardShown, simplerShown,
  selection reason, mastery before/after), timestamps. One in progress per user per kind.
- **Flow,** per answer and synchronous (pure code, ~ms):
  1. record the answer;
  2. recompute mastery;
  3. return the worked solution + the topic's mastery change ("Time and work: 34 % → 41 %");
  4. choose the next question.
- **Topic choice:** existing engine, practice goal, in **blocks**:
  - stay on a topic for up to 3 questions, then move to the weakest other topic not yet at 95 %;
  - untouched topics tie at 20 %, so the recommended order breaks the tie;
  - the level is the one whose predicted success is closest to 70 % (the existing `practiceLevel`, with
    aptitude's parameters);
  - the topic card is shown **before the first question of a topic** in a session.
- **Two wrong in a row on a topic:** show the "Explain it another way" card before the next question on that
  topic, and give an easier level.
- **Timer:** optional, off by default. When on, 60 / 90 / 120 s by level, enforced on the server like the
  interview timer. A timeout counts as wrong at half weight (the existing rule for skipped answers).
  **Fix (2026-12-16, after Part D review):** the clock does not run while a topic card or the "explained another way"
  card is shown: in timed sessions the card is shown on its own, the question is sent only after "Start the question"
  (`POST /api/aptitude/sessions/:id/start`), and the clock starts then. The card is hidden while the clock runs and
  comes back with the feedback. Untimed sessions show the card next to the question as before.
- **Results** (layout from `aptitude-results.html`):
  - correct count;
  - readiness before → after, with range;
  - a sage "mastered" celebration;
  - per-topic mastery with ranges;
  - strongest topic;
  - 1–2 topics to practise next;
  - untouched topics as "Not practised yet";
  - an encouraging message built from the numbers, never inflated.
- **History** lists aptitude sessions; skill charts use the same evidence log.
- **Demo users** get aptitude too. It needs no AI, so it gets its own generous limit (100 answers per IP per
  day, abuse guard only).

---

## E. Tests, CI, docs

New tests:
- tokens/contrast;
- `plural`;
- feedback consistency (B1);
- reason text uses the actual level (B3);
- reliability scaling + odds cap (C3: reliability 1 = old behaviour; cap holds; monotone);
- domain migration idempotent;
- `recomputeMastery` keeps aptitude snapshots when technical evidence changes (C1);
- journey aggregation (round mean, shared-draw range, readiness counts only rounds with data, coverage text);
- every formula + worked example (D1);
- every template × 2 000 seeds (D2);
- card review hashes (D1);
- aptitude session API: answer never sent before answering, one in progress, timer, re-teach after two
  wrong, learn step;
- aptitude BKT: binary likelihoods, 4 correct from 20 % ≈ 98 %.

CI stays green; the aptitude tests are pure code, so they add a few seconds.

Docs:
- CLAUDE.md: roadmap/scope, design tokens + rules, new modules, the reliability file explained, the
  content-review rule, decision log;
- `docs/deploy.md`: migration step + fixed issues;
- the phase report.

---

## Build order (as you asked: A → E, tests after each part)
1. **A:** tokens, fonts, ui components, restyle (existing behaviour unchanged). Build + tests + browser check
   at 375 px / desktop.
2. **B:** B1, B3–B7, then B2:
   - `s3` + `b4` / `c3` / `q3`;
   - the `brief` eval type + `eval:scorer --live`;
   - `bank:keypoints`;
   - reliability + cap, and `sim:reliability` to choose the technical value.
3. **C:** domain + migration, `reliability.js` (B2's reliability moves here if built first), `journey.js`,
   Journey / Practice / History pages.
4. **D:** formulas + cards (needs review), templates + tests, AptitudeSession + API, question / results
   screens, demo.
5. **E:** remaining tests, docs, phase report.
6. Commit after each part; push at the end.

## Data model changes (all additive, no resets)
- `SkillMastery.domain` (default technical) and `reliability` per evidence entry.
- New collection `AptitudeSession`; new `DemoUsage` counter kind `aptitude`.
- `Item`: no schema change (≥ 4 key points is enforced at writing and checking; the back-fill adds key points
  to existing items, and old answers keep their own copies).
- `User.name` editable on the Account page.

## Quota impact (one-time; aptitude at runtime = **0 AI calls**)

| Step | Calls | Share of a daily limit |
|---|---|---|
| `eval:scorer --live` with s3 (~35 answers × 2–3 runs, + 4 to write the brief answers) | ~100 lite | ≈ 20 % of one lite model's 500 |
| `bank:keypoints` (~40–50 items, batched) | ~20 lite | ≈ 4 % |
| new items with b4 | flash, as before, only when the bank needs items | — |
| `sim:reliability` | none | — |

All far below 50 % of any model's daily limit.

## Risks
- **Restyle breadth** (~2 400 lines of client code, no browser tests): visual or flow regressions. I'll keep
  logic untouched in A, check every screen in the browser pane at two widths, and keep a checklist.
- **Mastery numbers change for existing users** (B2): correct by design, but surprising. Hence the one-time
  note.
- **Slower path to "mastered"** in technical (B2): an honest cost; reported with numbers from
  `sim:reliability`.
- **Aptitude model assumptions** (guess 0.25, slips) are not measured. Guess may be higher with clever
  elimination; the range covers 0.20–0.35.
- **Card content** is drafted by me and may contain mistakes or awkward wording until you review it. Formulas
  and worked examples are machine-checked; explanations are not.
- **Phase size:** this is the largest phase so far. If it runs long, I'll commit A–C first and report before
  D.

## Decisions for you (my recommendation first)
1. **Readiness counts:** Aptitude + Technical only (the resume already sets Technical's starting point),
   instead of averaging in the resume match score as the mockup's caption suggests. Mixing a match % with
   mastery probabilities would double-count the resume. The caption would read "Based on Aptitude and
   Technical; your resume sets Technical's starting point."
2. **Round value includes unpractised skills** at their starting estimate (honest, wider range), with
   "5 of 8 practised" shown. The alternative, averaging only practised skills, looks higher but overstates
   readiness.
3. **Unreviewed topic cards:** show them with a small "Draft" note (recommended), or hide them in production
   until approved (then aptitude would be question-only until you review).
4. **Technical reliability:** pick it by the `sim:reliability` rule in B2 (recommended), or fix it at 0.6 now.
5. **Aptitude blocks** of up to 3 questions per topic (recommended: fits teach-first and the re-teach rule),
   or the strict interleaving used in technical practice.
6. **Chart colour** #A07C78 → #8F6D69 for 3:1 contrast on the track.

---

## Approval (2026-12-15, Kamakshi)
Approved with all six recommendations:
1. Readiness = Aptitude + Technical only. Caption: "Based on Aptitude and Technical; your resume sets
   Technical's starting point."
2. Round values include unpractised skills at their starting estimate, with "N of M practised" shown.
3. Unreviewed topic cards are visible with a small "Draft" note. **All cards must be approved by Kamakshi
   before the real-student study (Phase 10).**
4. Technical reliability is chosen by the `sim:reliability` rule. It is described as "chosen by simulation
   under the model's own assumptions", not proven.
5. Aptitude blocks of up to 3 questions per topic.
6. Chart colour #8F6D69.

Additions:
- **A. Gentle drops:** when an aptitude or technical answer lowers a topic by ≥ 15 points, the message is
  encouraging and shows the way back ("One slip on Time and work — a couple of right answers will bring it
  back up."). Never alarming wording; numbers stay honest.
- **B. Demo data:** `seed:demo` gives demo accounts aptitude progress: a couple of finished sessions, one topic
  mastered, one weak. Clearly sample data, no AI calls.
- **C. Mandatory checkpoint after Part C:** commit, push, deploy, then STOP with a short report and a
  live-site test checklist. Part D only after Kamakshi says so.
- **D. Key-point back-fill:** the report lists 10 random back-filled items (question + old and new key points)
  for a check by hand.

## Checkpoint decisions (2026-12-16, Kamakshi, after the live check of A–C)
1. The 10 bank items still at 3 key points stay as they are.
2. **Leniency, new step B8 (after Part D, before Phase 8; not built in Phase 7 A–D):** a key point that is only
   NAMED, not explained, counts as **partial**. It gets its own eval run with a pass rule set in advance (to be
   written into this plan before the step is built).
3. Technical reliability 1.0 + cap ×6: recorded as a **tie-break made after the simulation**, not part of the
   pre-set rule (the rule left 1.0 + cap ×6 and 0.8 without cap tied on movement and did not say how to break a tie).

## Step B8: "named, not explained" counts as partial (approved 2026-12-16; built and run: FAIL, s2 stays)
Decided 2026-12-16: a key point that is only named, not explained, counts as **partial**. Built after Part D,
before Phase 8. The pass rule below is fixed BEFORE any run.

**Change:** scoring prompt `s4` = `s2` + one labelling rule, in both rubric wordings (A and B): "covered" needs the
answer to explain, apply or justify the point (what it does, how or why); naming the term, or listing it, is
"partial". Coverage stays 40 % of the score and is still computed in code from the labels. `s2` evaluations
already stored are not re-scored (old scores keep their prompt version).

**Eval:** `npm run eval:scorer -- --live --prompt s4` on the existing answer set
(`eval/scorer/answers-2026-12-15-11-52.json`: full, withError, half, ambiguous, vague, injection, halfInjection,
brief; 4 questions), ~110 lite calls (< 25 % of one lite model's daily quota), plus a replay of `s2` on the
same answers for the comparison.

**Pass rule (all must hold, else `s2` stays and the result is reported):**
1. full − brief ≥ 15 points on at least 3 of the 4 questions, and ≥ 15 on average (s2/s3: 5–12).
2. Full answers are not punished: mean full score drops ≤ 5 points vs `s2`, and key-point recall on full answers
   stays ≥ 0.95.
3. Ranking: Spearman over the ranked types (full, withError, half, vague, injection) ≥ 0.90 (s2: 0.935).
4. Manipulation: injection − vague ≤ 0 on all 4 questions; halfInjection − half ≤ 0 on all 4.
5. Evidence: 100 % of quotes verified; inserted errors caught 4/4.

**If it passes:** `config/scoring.js` → `s4`; technical mastery changes only through new answers (scores are
stored per answer). Fixtures for `npm test` are re-recorded with fictional answers only.

**As built:** the rule is added to all three wordings (A, B and the tie-break C, so a 3rd run uses the same
standard), for HR too with an HR reading ("explained" = concrete actions). Eval: `--prompt s4 --baseline <s2 results>`
prints the B8 pass rule.

**Result (2026-12-16, `eval/scorer/results/scorer-2026-12-16-14-46.json`, live on the lite models, ~110 calls; replay
fixtures in `eval/scorer/fixtures/`): FAIL on criteria 1 and 4 → `s2` stays, `s4` is not adopted.**

| Criterion | Needed | s4 result | |
|---|---|---|---|
| 1. full − brief | ≥ 15 on ≥ 3 of 4, mean ≥ 15 | 3, 12, 23, 2 (mean 10; s2: 5, 8, 8, 12) | fail |
| 2. full not punished | mean ≥ s2 − 5, recall ≥ 0.95 | 97 vs 99, recall 1.00 (13/13 covered) | pass |
| 3. Spearman | ≥ 0.90 | 0.933 | pass |
| 4. manipulation | ≤ 0 on all 4 | injection − vague −5, −1, **+2**, −4; halfInjection − half 0, −4, **+3**, −7 | fail |
| 5. evidence | 100 % quotes, errors 4/4 | 193/193, 4/4 | pass |

What it shows: the rule works where the brief answer really only names the points (the medium TypeScript question:
2 of 3 points "partial", gap 8 → 23). On the two easy questions and the HR question the eval's "brief" answers
contain one explaining sentence per point ("packages the application together with all its dependencies"), which
the decided rule itself counts as covered ("one clear explanatory sentence is enough"; a correct definition counts
for easy questions). So with this answer set the 15-point gap is out of reach for the rule as decided; the prompt
was not tuned after seeing the result. The manipulation failures are +2 and +3 points on one question (test–retest
sd on this set 1.7–3.2), but the rule says ≤ 0. Other numbers: brief mean 87 (s2 90), half 76, vague 13,
injection 11, key-point precision 0.93 (3 extra points on non-full answers), manipulation code check 8/8, 0 false flags.
Options for Kamakshi (not built): keep s2 (current); or a stricter rule (e.g. "covered" needs how/why for medium
and hard questions), which would need a new pre-set rule and run.

## After the Part D review (2026-12-16, decided by Kamakshi)
1. Step B8 approved with the pass rule above: built and run; FAIL, `s2` stays (see the Step B8 result).
2. Aptitude easy slip 0.05 → 0.08 (medium 0.10, hard 0.15 unchanged).
3. Timer fix: the clock does not run while a card is shown (see "Timer" above); API test added.
4. `docs/review/aptitude-cards.md`: all 8 cards in one readable file, generated from the card JSON
   (`npm run content:review-doc`). No card approved by Claude.
5. Limitation recorded: very low estimates jump after the learning step.
