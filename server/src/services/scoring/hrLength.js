// Phase 9 (B): the length part of the HR score (10 %), computed in code, never by the AI.
// Full marks inside the skill's band [lo, hi] (config/domains.js HR_SKILLS); below the band it falls linearly to 0
// at a quarter of lo; above it falls linearly to 0 at 2.5 × hi. Returns 0–1.
export const wordCount = (t) => String(t || '').split(/\s+/).filter(Boolean).length;

export function lengthScore(words, [lo, hi]) {
  if (words <= 0) return 0;
  if (words >= lo && words <= hi) return 1;
  if (words < lo) return Math.max(0, (words - lo / 4) / (lo - lo / 4));
  return Math.max(0, 1 - (words - hi) / (2.5 * hi - hi));
}
