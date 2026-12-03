# Demo video script (2.5–3 min)

Recorded by Kamakshi: screen + voice. Use the live site with the **demo account**, plus one real analysis prepared
the day before (flash quota). Before recording:
- open the site 2 minutes early so the free server is awake;
- zoom the browser to 110 %;
- hide bookmarks.

| # | Time | Screen | Narration (plain, first person) |
|---|---|---|---|
| 1 | 0:00–0:15 | README top, then the login page | "AI mock interviews give you a score. But how sure is that score, what in my answer earned it, and what should I practise next? This project is about measuring that properly." |
| 2 | 0:15–0:35 | Analysis page: match score, missing / partial / matched skills, the "why" for one skill | "I paste a job description and my resume. Skills are matched exactly, then by meaning, and borderline cases get an AI check with a reason. The gaps drive what I'm asked." |
| 3 | 0:35–1:00 | Start **Adaptive assessment** → first question; open "Why this question?"; the mastery bars | "In an assessment every question is the one expected to tell the most about my skills. It says why it picked it, and these bars are the probability that I've mastered each skill." |
| 4 | 1:00–1:30 | Results of the scored fixed interview: green/amber/red highlights with hover reasons; "62, range 58–66"; key-point checklist | "Each answer is scored twice by two different models. The highlighted words are the evidence for the marks, checked against what I actually wrote. When the two runs disagree I see a range, not a falsely precise number." |
| 5 | 1:30–1:55 | Dashboard "Your skills": a skill at "likely mastered, not yet confirmed"; expand the why log; start practice → the confirming hard question | "Mastery is Bayesian and updated after every answer. Above 95 % a skill is only 'likely mastered'. My next practice session asks one hard confirming question first, because our simulation showed lucky streaks can otherwise lock in." |
| 6 | 1:55–2:10 | Practice: a weak answer → hint offer → second attempt → "+N points" feedback | "In practice, a weak answer can get one hint and a second try. It's optional: in our simulation it didn't produce more learning, so it's there for motivation and counts as weaker evidence." |
| 7 | 2:10–2:40 | README results table + robustness and false-mastery charts | "Does adaptive beat a fixed interview? I pre-registered six criteria before writing the simulation. Two passed: a third less error after 10 questions, and it's robust when the model is wrong. Four failed, and I report them. One of them, false mastery, led to the confirmation rule you just saw." |
| 8 | 2:40–2:55 | Architecture diagram; CI badge; "Try the demo" button | "It runs on free tiers. All AI work is a background job, tests replay recorded AI answers in CI, and you can try the demo without signing up." |

Shots to avoid:
- real personal data: use only the demo account or a fictional resume;
- the admin page;
- browser tabs with e-mail.
