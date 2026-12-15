// "Mocha rose" design tokens (Phase 7, docs/design/README.md). The ONE place colours are defined:
// tailwind.config.js reads this file, and test/contrast.test.js checks every allowed text/background pair.
// Screens use the names (bg-flour, text-ash, …), never raw hex.
export const colors = {
  flour: '#EAE5DC', // page background
  card: '#FBF8F4', // card background
  line: '#D9CEC6', // borders
  track: '#E6DDD6', // progress-bar track
  mocha: '#C5ADA9', // soft accent, pills
  masala: { DEFAULT: '#443638', inner: '#5E4E51' }, // primary buttons, headings, dark panels; inner box on a dark panel
  ink: '#171615', // body text
  ash: { DEFAULT: '#746668', page: '#6A5C5E' }, // muted text: ON CARDS only / on the page background
  ondark: { DEFAULT: '#EAE5DC', 2: '#D9CEC6' }, // text on dark panels
  sage: { DEFAULT: '#4F7A57', tint: '#E2EADF', ink: '#3E6346' }, // mastered / success
  warn: '#8A6430', // gentle warning
  error: '#9A4A42', // REAL errors only (failed login, server down) — never low scores
  chart: '#8F6D69', // secondary bars (#A07C78 darkened for 3:1 on the track, Phase 7 decision 6)
  white: '#FFFFFF',
  transparent: 'transparent',
  current: 'currentColor',
};

// Text/background pairs the screens are allowed to use (contrast ≥ 4.5:1), and non-text pairs (≥ 3:1)
export const TEXT_PAIRS = [
  ['ink', 'flour'], ['ink', 'card'], ['ink', 'white'], ['ink', 'mocha'], ['ink', 'sage.tint'],
  ['ash', 'card'], ['ash', 'white'], ['ash.page', 'flour'], ['ash.page', 'card'],
  ['masala', 'flour'], ['masala', 'card'], ['masala', 'mocha'], ['masala', 'track'],
  ['ondark', 'masala'], ['ondark.2', 'masala'], ['ondark', 'masala.inner'], ['ondark.2', 'masala.inner'], ['card', 'masala'],
  ['sage.ink', 'sage.tint'], ['sage', 'card'], ['sage.ink', 'card'],
  ['warn', 'card'], ['error', 'card'], ['error', 'flour'],
];
export const GRAPHIC_PAIRS = [
  ['masala', 'track'], ['chart', 'track'], ['sage', 'track'], ['mocha', 'masala'], ['line', 'masala'],
];
// Known failing pairs, deliberately NOT allowed: ash (4.36:1) and warn (4.24:1) on the page background,
// so muted text and warnings on the page use ash.page / live inside a card
export const FORBIDDEN_PAIRS = [['ash', 'flour'], ['warn', 'flour']];
