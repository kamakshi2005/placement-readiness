// Phase 10: compare the blind human scores with the AI scores per study arm.
// Usage: npm run study:blind-compare -- <sheet.csv> <KEY.csv>
import fs from 'fs';
import { parseCSV } from '../src/utils/csv.js';
import { compareBlind } from '../src/services/teach/blind.js';

const [sheetFile, keyFile] = process.argv.slice(2);
if (!sheetFile || !keyFile) {
  console.error('Usage: npm run study:blind-compare -- <sheet.csv> <KEY.csv>');
  process.exit(1);
}
const r = compareBlind(parseCSV(fs.readFileSync(sheetFile, 'utf8')), parseCSV(fs.readFileSync(keyFile, 'utf8')));
console.log(JSON.stringify(r, null, 2));
if (r.leniencyGap != null) {
  console.log(
    `\nAI minus human: teach-first ${r.arms.teach_first.meanAiMinusHuman}, practice-only ${r.arms.practice_only.meanAiMinusHuman} ` +
      `-> the AI is ${r.leniencyGap > 0 ? 'MORE' : 'not more'} generous with teach-first answers (gap ${r.leniencyGap} points).`
  );
}
