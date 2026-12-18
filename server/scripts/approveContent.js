// npm run content:approve -- <topic> [<topic> …] [--note "how it was reviewed"]   (or --all, or --list)
// Marks aptitude topic cards as reviewed by Kamakshi: stores the date and a hash of the card's text. If the card
// is edited later, the hash no longer matches: the card shows as "Draft" again and a test fails until it is
// re-approved. Run it only after reading the card (server/content/aptitude/<topic>.json).
import fs from 'node:fs';
import path from 'node:path';
import { APTITUDE_TOPICS } from '../src/config/domains.js';
import { CARD_DIR, readCard, cardHash, isApproved } from '../src/services/aptitude/cards.js';

const args = process.argv.slice(2);

// Phase 9: `npm run content:approve -- hr <card id | questions> [...] --note "Read by Kamakshi on <date>"` (note required)
if (args[0] === 'hr') {
  const hr = await import('../src/services/hr/content.js');
  const { HR_SKILLS } = await import('../src/config/domains.js');
  const rest = args.slice(1);
  const noteAt = rest.indexOf('--note');
  const note = noteAt >= 0 ? rest[noteAt + 1] : null;
  const ids = rest.filter((_, i) => noteAt < 0 || (i !== noteAt && i !== noteAt + 1));
  const valid = [...HR_SKILLS.map((s) => s.id), 'questions'];
  if (!ids.length || rest.includes('--list')) {
    const c = hr.loadHrContent();
    for (const id of valid) {
      const d = id === 'questions' ? c.questions : c.cards.get(id);
      console.log(`${id.padEnd(22)} ${hr.isApproved(d) ? `approved ${d.review.approvedAt.slice(0, 10)}` : d.review?.status === 'approved' ? 'EDITED after approval' : 'needs review'}`);
    }
    process.exit(0);
  }
  if (!note) {
    console.error('HR approvals need --note saying who read the card and when, e.g. --note "Read by Kamakshi on 19 Dec 2026"');
    process.exit(1);
  }
  for (const id of ids) {
    if (!valid.includes(id)) {
      console.error(`Unknown HR content "${id}". Valid: ${valid.join(', ')}`);
      process.exit(1);
    }
    const file = id === 'questions' ? hr.QUESTIONS_FILE : path.join(hr.CARD_DIR, `${id}.json`);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const problems = id === 'questions' ? hr.questionProblems(doc) : hr.cardProblems(doc, HR_SKILLS.find((s) => s.id === id));
    if (problems.length) {
      console.error(`${id}: not approved, the code checks fail: ${problems.join('; ')}`);
      process.exit(1);
    }
    doc.review = { status: 'approved', approvedAt: new Date().toISOString(), hash: hr.contentHash(doc), note };
    fs.writeFileSync(file, JSON.stringify(doc, null, 2) + '\n');
    console.log(`approved hr ${id}`);
  }
  process.exit(0);
}
if (!args.length || args.includes('--list')) {
  for (const t of APTITUDE_TOPICS) {
    const c = readCard(t.id);
    const state = isApproved(c) ? `approved ${c.review.approvedAt.slice(0, 10)}` : c.review?.status === 'approved' ? 'EDITED after approval (needs re-approval)' : 'needs review';
    console.log(`${t.id.padEnd(26)} ${state}`);
  }
  if (!args.length) console.log('\nUsage: npm run content:approve -- <topic> [<topic> …] | --all');
  process.exit(0);
}
const noteAt = args.indexOf('--note');
const note = noteAt >= 0 ? args[noteAt + 1] : null; // stored with the approval (not part of the hash), shown in the review file
const rest = noteAt >= 0 ? args.filter((_, i) => i !== noteAt && i !== noteAt + 1) : args;
const ids = rest.includes('--all') ? APTITUDE_TOPICS.map((t) => t.id) : rest;
for (const id of ids) {
  if (!APTITUDE_TOPICS.some((t) => t.id === id)) {
    console.error(`Unknown topic "${id}". Topics: ${APTITUDE_TOPICS.map((t) => t.id).join(', ')}`);
    process.exit(1);
  }
  const card = readCard(id);
  card.review = { status: 'approved', approvedAt: new Date().toISOString(), hash: cardHash(card), ...(note ? { note } : {}) };
  fs.writeFileSync(path.join(CARD_DIR, `${id}.json`), JSON.stringify(card, null, 2) + '\n');
  console.log(`approved ${id}`);
}
