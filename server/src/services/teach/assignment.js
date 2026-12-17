// Phase 8 (for the Phase 10 study): assign a student's skill GROUPS to the two arms, within student.
// Pure part (unit-tested): the order and the arm of each new group. The database part is in study.js.
//  - first assignment for a student: groups in a seeded random order, assigned alternately, first = teach-first
//  - a group that appears later (new JD) goes to the arm with fewer groups so far; a tie is a seeded coin
import { seededRandom } from '../mastery/bkt.js';
import { ARMS } from '../../config/teach.js';

export function shuffled(list, seed) {
  const rnd = seededRandom(seed);
  const a = [...list].sort(); // sort first so the result depends only on the set and the seed
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * @param existing [{ group, arm }] already assigned for this student (never changed)
 * @param groups   group ids needed now (some may already be assigned)
 * @param seed     the student's seed
 * @returns [{ group, arm, order }] for the NEW groups only
 */
export function assignGroups({ existing = [], groups, seed }) {
  const done = new Set(existing.map((e) => e.group));
  const fresh = [...new Set(groups)].filter((g) => !done.has(g));
  if (!fresh.length) return [];
  const order = shuffled(fresh, `${seed}|${existing.length}`);
  const count = { teach_first: 0, practice_only: 0 };
  existing.forEach((e) => count[e.arm]++);
  const coin = seededRandom(`${seed}|coin|${existing.length}`);
  return order.map((group, i) => {
    let arm;
    if (!existing.length) arm = ARMS[i % 2]; // first assignment: alternate, first = teach-first
    else if (count.teach_first !== count.practice_only) arm = count.teach_first < count.practice_only ? 'teach_first' : 'practice_only';
    else arm = coin() < 0.5 ? 'teach_first' : 'practice_only';
    count[arm]++;
    return { group, arm, order: existing.length + i };
  });
}
