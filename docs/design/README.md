# MasteryLens design: "mocha rose"

Approved mockups (Dec 2026). Open the .html files in a browser. They are static
reference designs: match their layout, colours, fonts and tone; the numbers and the
name "Asha" are sample data.

- login.html: login with "Try the demo" as the primary button
- journey.html: placement journey (readiness + range, 4 rounds, practise next, wins)
- aptitude-question.html: answered question, worked solution, topic card
- aptitude-results.html: per-topic mastery with ranges, mastered celebration

## Tokens
| Use | Hex |
|---|---|
| Page background (flour) | #EAE5DC |
| Card background | #FBF8F4 |
| Border | #D9CEC6 |
| Progress-bar track | #E6DDD6 |
| Soft accent / pills (pale mocha) | #C5ADA9 |
| Primary: buttons, headings, dark panels (masala) | #443638 |
| Inner box on dark panel | #5E4E51 |
| Body text | #171615 |
| Muted text on cards (pink ash) | #746668 |
| Muted text on page background | #6A5C5E |
| Text on dark panels | #EAE5DC (secondary #D9CEC6) |
| Mastered / success | #4F7A57 (tint #E2EADF, text on tint #3E6346) |
| Gentle warning | #8A6430 |
| Real errors only (never low scores) | #9A4A42 |
| Chart / secondary bars | #A07C78 |

Fonts: Fraunces 500/600 (headings), Plus Jakarta Sans 400/500/600 (body).
Radius: cards 18–20px, buttons 12–14px, pills fully round.

## Rules
- One primary (masala) button per screen; others outlined.
- "Not yet" is mocha/neutral, never red. Mastery celebrations use sage.
- Every mastery % shows its range ("72% · likely 64–80%").
- Text contrast at least 4.5:1. Works at phone width.
- Dark masala panels only for key moments: readiness, topic cards, practise next.
- Encouraging words, never inflated numbers.
