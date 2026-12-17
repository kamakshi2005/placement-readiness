# Phase 8 plan: Technical teach-first

Status: **PROPOSAL, waiting for Kamakshi's approval.** Nothing in this plan is built yet.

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
but the point must also be stated plainly (the Phase 4 lesson: metaphors alone were vague). Written in the
same `lesson` call, so it costs nothing extra. Shown at most once per skill per session; the practice
level drops one step after it (as in aptitude).

## 4. Verified links (no invented URLs)

A link is shown only if **all** of these hold, checked by code, not by the AI:
1. `https` and the host is on an **allowlist** of documentation/learning sites (`config/linkAllowlist.js`,
   e.g. developer.mozilla.org, docs.python.org, nodejs.org, react.dev, docs.docker.com, kubernetes.io,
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
