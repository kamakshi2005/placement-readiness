// Phase 7 (D1): aptitude topic cards (server/content/aptitude/<topic>.json) and their review state.
// A card is "approved" only if Kamakshi approved it (npm run content:approve -- <topic>) AND its text has not
// changed since: the approval stores a SHA-256 hash of the card without its review field. Students see
// unapproved cards with a small "Draft" note. All cards must be approved before the Phase 10 study.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { APTITUDE_TOPICS } from '../../config/domains.js';

export const CARD_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/aptitude');

/** Hash of everything a student reads (the review field itself is excluded) */
export function cardHash(card) {
  const { review, ...content } = card;
  return crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex');
}

export const isApproved = (card) => card.review?.status === 'approved' && card.review.hash === cardHash(card);

export function readCard(topicId, dir = CARD_DIR) {
  return JSON.parse(fs.readFileSync(path.join(dir, `${topicId}.json`), 'utf8'));
}

let cache = null;
/** All 8 cards, keyed by topic id (read once per process) */
export function loadCards() {
  if (!cache) cache = new Map(APTITUDE_TOPICS.map((t) => [t.id, readCard(t.id)]));
  return cache;
}

/** What the client gets: the card + `draft` (not approved, or edited after approval) */
export function cardView(topicId) {
  const c = loadCards().get(topicId);
  if (!c) return null;
  const { review, ...content } = c;
  return { ...content, draft: !isApproved(c) };
}
