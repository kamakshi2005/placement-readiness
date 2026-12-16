// Phase 7 (D3): which aptitude question comes next. Pure function, unit-tested.
//   - BLOCKS: stay on a topic for up to 3 questions in a row (APTITUDE_BLOCK), then move to the weakest OTHER topic
//     not yet mastered; untouched topics tie at the prior, so the recommended order breaks the tie.
//   - LEVEL: predicted success closest to ~70 % (practice goal); a topic at ≥ 95 % that is not yet confirmed gets a
//     confirming (hard) question; after TWO WRONG IN A ROW on a topic in this session the next question on it is
//     one level easier and comes with the "Explain it another way" card.
//   - The topic card is shown before the first question of each topic in a session.
//   - A focus topic (chosen by the student) keeps the session on that topic until it is mastered.
import { aptPracticeLevel, aptPredictedSuccess } from './mastery.js';
import { APTITUDE_TOPICS } from '../../config/domains.js';
import { MASTERED_AT } from '../../config/mastery.js';

export const APTITUDE_BLOCK = 3;
const EASIER = { hard: 'medium', medium: 'easy', easy: 'easy' };
const pct = (p) => `${Math.round(p * 100)} %`;

/**
 * @param topics   [{ id, name, p, status }] for all 8 topics (unpractised at the prior)
 * @param asked    this session's questions so far [{ topic, level, correct, answered }] in order
 * @param length   questions in the session
 * @param focus    topic id or null
 * @returns { topic, level, card: 'card' | 'simpler' | null, reason, predictedSuccess, pBefore } or { done, why }
 */
export function chooseNext({ topics, asked, length, focus = null }) {
  if (asked.length >= length) return { done: true, why: 'length' };
  const byId = new Map(topics.map((t) => [t.id, t]));
  const open = (t) => t.status !== 'mastered';
  const last = asked.at(-1);
  let run = 0;
  for (let i = asked.length - 1; i >= 0 && asked[i].topic === last?.topic; i--) run++;

  let topic;
  let why;
  if (focus) {
    topic = byId.get(focus);
    if (!topic || !open(topic)) return { done: true, why: 'focus_mastered' };
    why = `You chose to practise ${topic.name}.`;
  } else if (last && run < APTITUDE_BLOCK && open(byId.get(last.topic))) {
    topic = byId.get(last.topic);
    why = `Staying on ${topic.name} for a few questions in a row helps it stick.`;
  } else {
    const order = APTITUDE_TOPICS.map((t) => t.id);
    const candidates = topics.filter(open).filter((t) => t.id !== last?.topic || topics.filter(open).length === 1);
    if (!candidates.length) return { done: true, why: 'all_mastered' };
    candidates.sort((a, b) => Math.round(a.p * 100) - Math.round(b.p * 100) || order.indexOf(a.id) - order.indexOf(b.id));
    topic = candidates[0];
    const untouched = topics.every((t) => Math.round(t.p * 100) === Math.round(topic.p * 100) || t.id === topic.id);
    why = untouched && !asked.length ? `${topic.name} is a good place to start: the topics build on each other in this order.` : `${topic.name} is your weakest topic that isn't mastered yet (${pct(topic.p)}).`;
  }

  const onTopic = asked.filter((q) => q.topic === topic.id && q.answered);
  const twoWrong = onTopic.length >= 2 && !onTopic.at(-1).correct && !onTopic.at(-2).correct;
  let level;
  let card = asked.some((q) => q.topic === topic.id) ? null : 'card';
  if (topic.p >= MASTERED_AT) {
    level = 'hard';
    why += ` It looks mastered (${pct(topic.p)}); one harder question checks that it wasn't a lucky streak.`;
  } else if (twoWrong) {
    level = EASIER[onTopic.at(-1).level] || 'easy';
    card = 'simpler';
    const easier = onTopic.at(-1).level === 'easy' ? 'another easy question' : 'an easier question';
    why = `Two misses in a row on ${topic.name}: here it is explained another way, with ${easier}.`;
  } else {
    level = aptPracticeLevel(topic.p);
  }
  return { topic: topic.id, level, card, reason: why, predictedSuccess: aptPredictedSuccess(topic.p, level), pBefore: topic.p };
}
