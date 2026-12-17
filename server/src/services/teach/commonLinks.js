// Phase 8: a small hand-picked map of documentation pages for very common fresher skills. These are only
// CANDIDATES: every one goes through the same code check as the AI's proposals (links.js) before it is shown.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/links/common.json');
let cache;
export function commonLinksFor(skill) {
  cache ??= fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  return (cache[skill] || []).map((url) => ({ url, source: 'common' }));
}
