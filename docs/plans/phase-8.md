# Phase 8 plan: Technical teach-first

Status: **APPROVED 2026-12-17 with changes; BUILT 2026-12-17** (see "Build record" at the end). (see "Approval decisions" at the end; they override the sections above where they differ).

## Goal
Today the technical round only measures and practises: a student with a missing skill gets questions on
something nobody has taught them. Teach-first adds teaching in front of practice:

1. a **quick check** per skill, so students who already know a skill skip its lesson;
2. a **short lesson card** for skills the student does not know yet, with **verified links** for further reading;
3. a **simpler re-teach** when a practice score is low;
4. a **teach-first vs practice-only switch**, so the Phase 10 study can measure whether the lessons help.

The measurement layer (scoring, BKT, selection) stays as it is. Lessons only change what the student sees
between questions (and one learning step, see "Mastery").

## Scope

| In | Out (unchanged rules) |
|---|---|
| Quick check, lesson cards, simpler re-teach, verified links, study switch, admin lesson review, lesson review file | HR coach (Phase 9), chatbot / free-form tutor chat, video, coding sandbox, resume update (on hold), group discussion |
| Adaptive **practice** sessions (where teaching belongs) | Assessment sessions and fixed interviews: no lessons (they measure) |
| Lessons for any technical skill (written once per canonical skill, shared by all students) | Lessons for aptitude (has its topic cards) or HR |

## 1. Quick check (skip what the student already knows)

**When:** at the start of a practice session, for each target skill that has **no unaided answer yet**
(the resume alone does not prove a skill: "matched" skills can be wrong, "missing" ones may be known).
Skills with earlier answers already have evidence, so no check is needed: the lesson decision uses their P.

**How:**
- One **medium** bank item per unchecked skill (the existing bank and item writing; no new AI prompt).
  The answer is scored like any practice answer (2–3 lite calls) and counts as normal evidence
  (`Answer.purpose = 'quick_check'`, unaided main answer).
- A button **"I haven't learned this yet"** next to the question skips straight to the lesson. It records
  no evidence (not a 0 score: we only know the student chose to learn first) and costs no AI call.
- Feedback on the quick-check answer is shown only after the lesson decision, so it isn't a lesson itself.

**Decision rule (provisional, in `config/teach.js`):**
- **Skip the lesson** if the quick-check score is ≥ 70 **or** P after the check is ≥ 60 %.
- **Show the lesson** if the student chose "I haven't learned this yet", or the score is < 70 and P < 60 %.
- Skills that already have answers: lesson if P < 40 % (the same line as the existing "study first" nudge),
  otherwise straight to practice.
- The lesson stays available from the skill's row ("Open the lesson") even when skipped.

Quick checks count towards the existing limits (10 questions per session, 4 per skill). With 5 unchecked
skills a first session therefore spends up to 5 of its 10 questions on checks; option for Kamakshi below.

## 2. Lesson cards

**Content (one card per canonical skill, plain words, fresher level, ~250–350 words):**
- *What it is* (2–3 sentences), *Why it matters in a job* (1–2 sentences),
- *How it works*: 3–5 short points,
- *A small example* (code ≤ 12 lines or a concrete scenario),
- *Common mistake* (1–2),
- *Explained another way* (the simpler re-teach, section 3),
- *Read more*: 1–3 **verified** links (section 4); no link is shown if none passes the check.

Same design as the aptitude topic card (dark panel), shown before the first practice question on the skill
and openable later.

**Writing (AI, once per skill, cached in a new `Lesson` collection, shared by all students):**
- Task `lesson` → **gemini-3.5-flash** (fallback 3.8-flash; lite as the last resort, flagged like analyses),
  prompt `l1`, temperature 0.4, JSON schema. Written lazily inside the adaptive step job the first time a
  student needs the skill, or ahead of time by a script (`npm run lessons:write -- <skills…> --live`).
- The writer may PROPOSE up to 5 candidate URLs; they are never shown unless they pass the link check.
- **Quality check** (task `lesson_check`, the other lite model, prompt `lc1`): factually correct, about the
  named skill, fresher level, the example is consistent with the text, no URLs or claims about specific
  products' prices/versions in the text, the "another way" section says the same thing more simply.
  Fail → one rewrite with the checker's notes → fail again → no lesson for that skill (the student goes
  straight to practice, with verified links only if any). Every check result is stored.
- **Status:** `ai_checked` (shown with the note "Written by AI and checked by a second model") /
  `approved` (Kamakshi) / `flagged` (hidden). Admin page: list, read, approve or flag. A generated
  review file (`docs/review/lessons.md`, like the aptitude cards) for reading them in one place.

## 3. Simpler re-teach

**Trigger (practice only):** after a lesson was shown for a skill, the next answer on that skill scores
**< 40**, or **two answers in a row score < 60**. (The same idea as the aptitude "two wrong in a row" rule.)

**What:** the lesson's *Explained another way* section, shown on its own before the next question on the
skill: built from one concrete worked example, step by step, no jargon; one everyday comparison is allowed
(changed while building: NO metaphors, see the decision log). Written in the
same `lesson` call, so it costs nothing extra. Shown at most once per skill per session; the practice
level drops one step after it (as in aptitude).

## 4. Verified links (no invented URLs)

A link is shown only if **all** of these hold, checked by code, not by the AI:
1. `https` and the host is on an **allowlist** of documentation/learning sites (`config/linkAllowlist.js`,
   e.g. developer.mozilla.org, w3schools.com, geeksforgeeks.org, docs.python.org, nodejs.org, react.dev, docs.docker.com, kubernetes.io,
   git-scm.com, postgresql.org, mongodb.com/docs, learn.microsoft.com, docs.oracle.com, web.dev,
   freecodecamp.org, khanacademy.org; Kamakshi can edit the list).
2. It **loads**: HTTP GET (5 s timeout, ≤ 2 MB, ≤ 3 redirects, every redirect also on the allowlist),
   final status 200 and an HTML content type.
3. It is **about the skill**: the page `<title>` or first `<h1>` contains the skill's name or an alias
   (catches "soft 404" pages that return 200).

Stored per link: url, final url, page title, http status, `checkedAt`. Links are re-checked when older than
30 days (in the step job, before showing); a link that fails is hidden until it passes again.
Security: only allowlisted hosts are fetched (no user-supplied URLs; the request goes nowhere else), no
cookies, size and time limits. Where do candidates come from: the lesson writer's proposals plus a small
hand-checked map for very common skills (`content/links/common.json`, also verified by the same code).
Expect some skills to end up with no link; that is better than an invented one.

## 5. Teach-first vs practice-only switch (for the Phase 10 study)

- `config/teach.js`: `TEACH.mode = 'teach_first'` (default for everyone) and `STUDY_ARMS` env (`off` by default).
  The dropped study fields (`User.studyGroup`) are **not** reused.
- **Practice-only** = exactly the same session flow (quick check, the same questions and limits), but no lesson
  cards, no re-teach and no lesson learning step. So the only difference between the arms is the teaching.
- **Assignment (Kamakshi to choose):**
  - **(A) Within student, by skill (recommended):** each study student's target skills are shuffled with a
    stored seed and split alternately into teach-first and practice-only (an odd one goes to teach-first).
    Every student gets both conditions, so with ~20–30 students the comparison is paired and much more
    sensitive. Risk: learning on one skill can spill over to a related one, and students notice the difference.
  - **(B) Between students:** block randomisation in blocks of 4 at the first technical practice session.
    Cleaner (no spill-over) but needs many more students to detect the same effect.
  - Either way: assigned once, stored (`StudyAssignment`: user, skill or null, arm, seed, assignedAt), never
    changed afterwards, visible on the admin page; demo accounts and non-study users always teach-first.
- **Outcome for Phase 10 (to note now):** compare **scores on later unaided questions** (or a final assessment),
  **not P**, because teach-first adds an assumed learning step to P by construction.
- Consent and the study protocol belong to Phase 10, not here.

## Mastery
- Showing a lesson applies **one learning step** (learn 0.10, the existing between-interview value) before the
  next answer on that skill, and the re-teach the in-session step (0.05). Both are assumptions the Phase 10
  study can test; practice-only students get neither.
- Quick-check answers are ordinary unaided evidence. "I haven't learned this yet" is no evidence.

## Data model (additive, no migration of existing data)
- New `Lesson`: skill (canonical), displayName, status, content {what, why, how[], example, mistakes[], simpler},
  links[{url, finalUrl, title, host, status, checkedAt, ok}], candidates (rejected URLs with the reason),
  check {model, passed, notes}, models/modelVersion, promptVersion, lastResort, createdAt.
- New `StudyAssignment` (only when `STUDY_ARMS=on`).
- `InterviewSession.adaptive`: `lessons[{skill, kind: lesson | simpler, shownAt}]`, `checks[{skill, outcome}]`.
- `Answer.purpose`: `practice | quick_check` (missing = practice).

## Files
- Server: `config/teach.js`, `config/linkAllowlist.js`, `models/Lesson.js`, `models/StudyAssignment.js`,
  `services/teach/lessonWriter.js` (prompts l1/lc1), `services/teach/links.js` (verifier),
  `services/teach/flow.js` (pure: quick-check / lesson / re-teach decisions), changes in
  `services/adaptive/adaptiveSession.js` + `selection.js`, the job handler, `routes/interviewRoutes.js`
  (lesson + "not learned yet"), `routes/adminRoutes.js` (lessons, arms), scripts `lessons:write`,
  `lessons:review-doc`, `links:check`.
- Client: lesson card component (shared look with the aptitude card), quick-check screen with the
  "I haven't learned this yet" button, re-teach screen, "Open the lesson" on skill rows, admin lessons page.

## Build order (tests after each part)
A. Config, models, pure flow rules + unit tests.
B. Link verifier + tests (mocked fetch).
C. Lesson writer + checker, replay fixtures from fictional skills, `lessons:write` and the review file.
D. Quick check + lesson in adaptive practice (job flow), API tests.
E. Re-teach.
F. Study switch + assignment + admin view.
G. Client screens, browser check (desktop + phone), demo: lessons pre-written for the demo seed's 5 skills.
H. Live lesson batch (see quota), docs, deploy, report.

## Tests
- Flow rules: skip at score ≥ 70 or P ≥ 60 %; lesson on "not learned yet"; answered skills use P < 40 %;
  re-teach on < 40 or two < 60 in a row, once per session; limits still hold.
- Links: non-https, off-allowlist host, redirect off the allowlist, 404, soft 404 (title mismatch), timeout,
  oversize, re-check after 30 days; **a link that never passed is never sent to the client.**
- Lesson: schema, failed check → rewrite → no lesson; flagged lessons never shown; practice-only never sends
  a lesson; assessment and fixed interviews never show lessons.
- Study switch: deterministic from the seed, balanced (A: within one per student; B: per block of 4),
  sticky, off by default, demo always teach-first.
- Mastery: the lesson learning step applies only when shown; "not learned yet" adds no evidence.

## Quota cost (free tier: flash 20/day, lite 500/day per model)

| What | Calls | When |
|---|---|---|
| Lesson (with re-teach section + link candidates) | 1 flash per skill (+1 on a failed check) | once per skill, ever |
| Lesson check | 1 lite per skill (+1 after a rewrite) | once per skill |
| Link verification | 0 AI (HTTP only) | per link, every 30 days |
| Quick check answer | 2–3 lite (normal scoring) | per unchecked skill, once per student |
| "Not learned yet", re-teach, practice-only | 0 | — |

- One new JD with ~6 new gap skills: ~6–8 flash calls (**30–40 % of the 20/day flash quota**) on top of the
  analysis (1) and item writing (1–2). So a brand-new student can use most of a day's flash quota.
  Mitigations: lessons are written lazily (only for skills a student actually reaches, one at a time),
  shared across students, and capped at **6 flash lesson calls per day** (`TEACH.flashLessonsPerDay`);
  past the cap the lesson is written by lite (flagged "backup model", re-written by flash later by the script).
- Pre-writing: the demo's 5 skills + ~15 common fresher skills = ~20 flash calls, spread over 3 days
  (≤ 8 per day = 40 %, below the 50 % stop rule) + ~20 lite.
- The live development checks: ~10 flash + ~30 lite over the phase.

## Risks
- **AI-written lessons can be wrong.** One lite check is not a guarantee (as for bank items). Kamakshi's approval
  of the lessons used in Phase 10 is proposed as a rule (like the aptitude cards).
- **Lessons can teach the bank's answers.** A lesson that covers a skill's key points makes the next practice
  question easier; that is the point of teaching, but it also means teach-first scores partly measure recall
  of the lesson. The Phase 10 outcome should include later, different questions.
- **Quick checks cost questions and lite calls** for skills the student may obviously not know (resume "missing").
- **Links:** allowlisted sites change their pages; some skills will have no verified link.
- **Within-student assignment** (option A) can underestimate the effect if learning spills over between related
  skills (e.g. JavaScript and React).
- The learning-step values for lessons are assumptions, not measured.

## Decisions for Kamakshi
1. Study assignment: **(A) within student by skill** (recommended) or (B) between students?
2. Quick check thresholds: skip at score ≥ 70 or P ≥ 60 % (recommended), and should quick checks for skills the
   resume lists as **missing** be offered at all (recommended: yes, with the "I haven't learned this yet" button
   prominent), or go straight to the lesson?
3. Should quick checks count towards the 10-question session limit (recommended: yes, same independence reason)?
4. Lesson approval rule: Kamakshi approves the lessons for the Phase 10 study's skills before Phase 10
   (recommended), like the aptitude cards?
5. Flash cap for lessons: 6 per day (recommended), with lite as the flagged fallback?
6. The link allowlist: the list above, or edits?

## Approval decisions (Kamakshi, 2026-12-17): these override the sections above

**0.** Aptitude ratio card trap reworded and re-approved first (done, commit `4e3bff3`).

**1. Assignment: within student, by SKILL GROUP.** Related skills always go to the same arm.
- **Taxonomy** (`config/skillTaxonomy.js`, versioned `t1`): a fixed list of categories, each with the canonical
  skills it contains (after the Module 2 alias map):
  web-frontend (javascript, typescript, html, css, react, angular, vue, next.js, redux, tailwind…),
  backend (node.js, express.js, rest api, graphql, django, flask, spring boot, microservices…),
  databases (sql, mysql, postgresql, mongodb, redis, dbms, database design…),
  devops-cloud (docker, kubernetes, aws, azure, gcp, ci/cd, linux, terraform…),
  version-control (git, github…), programming-languages (python, java, c, c++, c#, go…),
  cs-fundamentals (data structures and algorithms, object-oriented programming, operating systems,
  computer networks, system design…), data-ml (machine learning, deep learning, pandas, numpy, statistics,
  data analysis, nlp, computer vision…), security (authentication, oauth, jwt, web security…),
  testing (unit testing, jest, selenium…), mobile (android, kotlin, flutter, react native…), other.
  JavaScript/React share web-frontend; SQL/MongoDB share databases.
- **Skills not in the list:** one lite call (`skill_category`, temperature 0, cached in `LlmCache`) picks ONE
  category from the fixed list (it cannot invent one); "other" is a group of its own per skill. The category
  is stored with the assignment, so later taxonomy edits never move an assigned skill.
- **Randomisation:** when a study student first practises, their target skills are mapped to groups; the groups
  are shuffled with a stored seed and assigned alternately (first = teach-first). A group that appears later
  (new JD) goes to the arm with fewer groups for that student (tie: seeded coin). One `StudyAssignment` per
  (user, group): arm, seed, taxonomy version, assignedAt; never changed.
- Caveat: a student with only one or two groups gets an unbalanced split (or one arm only); Phase 10 analysis
  must account for this (analyse per group, paired within student where possible).

**2. Quick check, changed:**
- Resume **MISSING** skill: **no quick check**. The lesson is shown first, with a button
  **"I already know this — check me"** that gives the quick-check question instead. If the check passes the
  skip rule, the student goes to practice (no lesson learning step, since they said they knew it); if not, the
  lesson opens again and the learning step applies when they continue.
- **MATCHED or PARTIAL** skill (and skills without an analysis status): **quick check first**, with
  **"I haven't learned this yet"** → lesson (no evidence recorded).
- **Skip rule: score ≥ 75 AND P ≥ 60 % (both)**, because brief answers are scored leniently (~89).
- Skills with earlier answers: no check; lesson if P < 40 %.
- Practice-only arm: no lessons, so missing skills go straight to practice; matched/partial skills still get
  the same quick-check question (keeps the question flow identical between arms).

**3.** Quick checks count towards the 10-question session limit (and 4 per skill).

**4.** All lessons for the Phase 10 study's skills must be approved (status `approved`) before Phase 10.

**5.** Flash cap: 6 lesson calls per day; past the cap (or when flash is unavailable) lite writes the lesson,
flagged `lastResort` ("backup model"), to be rewritten by flash later.

**6. Allowlist:** the list in section 4 plus **w3schools.com** and **geeksforgeeks.org**.

## Main risk: scorer leniency can make teach-first look better (added 2026-12-17)
Lessons teach the same key points the scorer looks for, and brief answers that only name those points score
about 89 (Phase 7: s3 and s4 both failed to lower that). A teach-first student who recalls the lesson's points
in a sentence each can score high without real understanding, so **teach-first could look better partly because
of scorer leniency**, not because the student learned more.

**Phase 10 outcome, designed now (Phase 8 builds what it needs):**
1. **Outcome questions are DIFFERENT items** from those the lesson's example or points cover. Every bank item on
   a skill with a lesson gets a **`lessonCovered`** mark: one lite judgement per lesson (task `lesson_coverage`,
   prompt `lv1`): given the lesson and the skill's items (question + key points), which items does the lesson
   answer (≥ half of the key points taught, or the question is the lesson's example)? Stored on the item with
   the lesson version and the per-key-point verdicts; items written later are judged when written (one lite call
   per batch, only when a lesson exists). Selection gets an `excludeLessonCovered` option (used for outcome
   questions in Phase 10; practice ignores it). One lite judgement can be wrong in either direction: the
   human-scored subset (2) also records whether the item was really covered.
2. **A subset of outcome answers is scored by a person, blind to the arm**, and compared with the AI scores:
   `npm run study:blind-sheet` exports outcome answers in random order with question, answer and key points
   only (no arm, no lesson, no AI score) plus a separate key file; `npm run study:blind-compare` reads the filled
   sheet and reports human vs AI agreement per arm (does the AI over-score teach-first answers more?).
3. **Compare scores on later unaided questions, not P** (teach-first adds an assumed learning step to P).

## Quota, updated
Add per lesson: 1 lite `lesson_coverage` call (+1 per later item batch on that skill); per unknown skill:
1 lite `skill_category` call (cached; study students only). Flash unchanged (cap 6/day).


## Build record (2026-12-17)
Built A → H with tests after each part (server 268, client 7). Changes found while building, all logged in
CLAUDE.md's decision log:
- **Simpler re-teach: no metaphors.** The first recorded git lesson failed its check because the simpler part was
  only a metaphor. Writer prompt l1 now asks for: the core idea in one plain sentence, then ONE concrete worked
  example step by step, no metaphors; code examples state their setup in a first comment line (a git example
  failed once for a skipped `git remote add`).
- **Check prompt lc2.** lc1 rejected a good AWS lesson because it read "concrete technical example" as "code".
  lc2: a step-by-step workflow or small real scenario counts; false only for a different idea or a metaphor
  instead of the real thing. `lessons:write -- --recheck-failed` re-runs only the (lite) check on a failed
  lesson's stored content (no flash call).
- **A re-teach never leads to a harder question.** If no item is left at the easier level or below (demo
  sessions cannot write items), another skill is asked this turn and the "easier" marker stays for the next
  question on the skill. "Easier" = one level below the last question on the skill.
- **"I haven't learned this yet" only where a lesson can follow** (teach-first arm, and a usable lesson exists or
  can be written); the quick-check reason no longer mentions the button.
- **Coverage ids:** the coverage prompt numbers items q1, q2, … (database ids changed the replay key every run).
- Live: 5 demo lessons (AWS, Docker, JavaScript, React, SQL) written with gemini-3.6-flash: 6 flash calls
  (AWS twice), all passed the check (AWS after the lc2 re-check), 11 links shown (AWS 0: only aws.amazon.com
  pages were suggested, not on the allowlist), every bank item on these skills judged for coverage. The other
  6 demo skills (Node.js, Express, REST API, Git, TypeScript, Jest) have no lesson yet:
  `npm run lessons:write -- --live --demo "Node.js" Express "REST API" Git TypeScript Jest` on another day.

## After Kamakshi's review (2026-12-18)
- Lesson edits as new versions (`npm run lessons:edit -- server/content/lesson-edits/<file>.json`, the old version kept in `Lesson.history`, status `edited`); approvals with a note (`node scripts/approveLesson.js`). Fixes applied to Docker, JavaScript, React and AWS; all 5 demo lessons approved; `docs/review/lessons.md` regenerated (shows each edit).
- Allowlist + docs.aws.amazon.com, dev.mysql.com, expressjs.com, www.typescriptlang.org, jestjs.io, docs.github.com.
- Mid-session drop below 40 % → the lesson once per session (skills that started at ≥ 40 %).
- Repeated lessons → "Want a quick refresher?" instead of forcing the lesson again.
- Remaining 6 demo lessons: a later Pacific day, two batches, then regenerate the review file.
