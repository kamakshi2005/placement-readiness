// When is a skill DECLARED mastered? (confirmation rule, decided 2026-12-02 after Phase 5's study A showed that
// stopping at P ≥ 95 % lets a lucky streak lock in). Pure function, unit-tested, also used by the simulation.
//
// A skill is "mastered" only if
//   (a) P ≥ MASTERED_AT now,
//   (b) it has at least CONFIRM.minUnaided unaided scored answers (main questions; not hinted retries, not
//       follow-ups, not zero-weight answers), and
//   (c) the most recent unaided answer was a CONFIRMING question: asked while P was already ≥ 95 %, and P stayed
//       ≥ 95 % after it.
// P ≥ 95 % without (b) + (c) = "confirming": the engine asks one confirming question (hard level if available).
import { MASTERED_AT, STATUS_BANDS, CONFIRM } from '../../config/mastery.js';

/** An evidence step that counts as an unaided answer */
export const isUnaided = (step) => step.weight > 0 && !step.hinted && (step.kind || 'main') === 'main';

/**
 * @param p      current P(mastered)
 * @param steps  trace steps in time order ({ weight, hinted, kind, pBefore, pAfter }), as from traceSkill
 * @returns { status: 'mastered' | 'confirming' | 'developing' | 'not_yet', confirmed, unaidedAnswers }
 */
export function masteryDecision(p, steps = []) {
  const unaided = steps.filter(isUnaided);
  const last = unaided.at(-1);
  const confirmed =
    p >= MASTERED_AT && unaided.length >= CONFIRM.minUnaided && !!last && last.pBefore >= MASTERED_AT && last.pAfter >= MASTERED_AT;
  const status = confirmed ? 'mastered' : p >= MASTERED_AT ? 'confirming' : p < STATUS_BANDS.notYet ? 'not_yet' : 'developing';
  return { status, confirmed, unaidedAnswers: unaided.length };
}
