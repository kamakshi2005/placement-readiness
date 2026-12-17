// Phase 8: "Read more" links for lessons. No invented URLs reach a student: a link is shown only if THIS code
// checked that it (1) is https on an allowlisted host (every redirect too), (2) loads: final status 200 with an
// HTML content type, within the time and size limits, and (3) is about the skill: the page <title> or first <h1>
// names the skill (or one of its aliases), which catches "soft 404" pages that answer 200.
// Only allowlisted hosts are ever fetched (no user-supplied URLs), without cookies.
import { TEACH } from '../../config/teach.js';
import { hostAllowed } from '../../config/linkAllowlist.js';
import { ALIASES, canonicalSkill } from '../skillNames.js';

const squash = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/[^a-z0-9+#]+/g, ' ') // "Node.js" -> "node js", "CI/CD" -> "ci cd", "Object-Oriented" -> "object oriented"
    .trim();

/** Every name the page may use for the skill: canonical, display names, and the alias spellings */
export function skillNames(skill, displayNames = []) {
  const canonical = canonicalSkill(skill);
  const aliases = Object.entries(ALIASES)
    .filter(([, v]) => v === canonical)
    .map(([k]) => k)
    .filter((k) => k.length >= 3); // "js", "py", "ml" are too short to prove anything in a title
  return [...new Set([canonical, ...displayNames, ...aliases].map(squash).filter(Boolean))];
}

/** Does this title/heading name the skill? (whole words) */
export function namesSkill(text, names) {
  const t = ` ${squash(text)} `;
  return names.some((n) => t.includes(` ${n} `));
}

export function pageHeadings(html) {
  const pick = (re) => (html.match(re)?.[1] || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return { title: pick(/<title[^>]*>([\s\S]*?)<\/title>/i), h1: pick(/<h1[^>]*>([\s\S]*?)<\/h1>/i) };
}

async function readLimited(res, maxBytes) {
  if (!res.body?.getReader) return (await res.text()).slice(0, maxBytes);
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > maxBytes) {
      await reader.cancel();
      throw Object.assign(new Error('page too large'), { linkReason: 'page larger than the size limit' });
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

/**
 * Check one link. Never throws.
 * @returns { url, finalUrl, host, title, ok, reason, httpStatus, checkedAt }
 */
export async function checkLink(url, { names, fetchImpl = fetch, now = () => new Date() } = {}) {
  const out = { url, checkedAt: now(), ok: false };
  const fail = (reason, extra = {}) => ({ ...out, ...extra, ok: false, reason });
  let current;
  try {
    current = new URL(url);
  } catch {
    return fail('not a valid URL');
  }
  const { timeoutMs, maxBytes, maxRedirects } = TEACH.link;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      if (current.protocol !== 'https:') return fail('not https', { finalUrl: current.href });
      if (!hostAllowed(current.hostname)) return fail(`host ${current.hostname} is not on the allowlist`, { finalUrl: current.href, host: current.hostname });
      if (current.username || current.password) return fail('URL with credentials');
      const res = await fetchImpl(current.href, {
        redirect: 'manual',
        signal: ctrl.signal,
        credentials: 'omit',
        headers: { 'user-agent': 'MasteryLens-link-check/1.0', accept: 'text/html' },
      });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        if (hop >= maxRedirects) return fail('too many redirects', { httpStatus: res.status });
        const loc = res.headers.get('location');
        if (!loc) return fail('redirect without a location', { httpStatus: res.status });
        current = new URL(loc, current);
        continue;
      }
      const base = { finalUrl: current.href, host: current.hostname, httpStatus: res.status };
      if (res.status !== 200) return fail(`status ${res.status}`, base);
      const type = res.headers.get('content-type') || '';
      if (!/text\/html/i.test(type)) return fail(`not an HTML page (${type || 'no content type'})`, base);
      const html = await readLimited(res, maxBytes);
      const { title, h1 } = pageHeadings(html);
      const shown = title || h1;
      if (!namesSkill(title, names) && !namesSkill(h1, names)) return fail('the page title does not name the skill', { ...base, title: shown });
      return { ...out, ...base, title: shown.slice(0, 200), ok: true, reason: undefined };
    }
  } catch (e) {
    if (e.linkReason) return fail(e.linkReason);
    return fail(e.name === 'AbortError' ? 'timed out' : `could not load (${e.message})`);
  } finally {
    clearTimeout(timer);
  }
}

/** Check candidates (deduplicated, 3 at a time), keep the order */
export async function checkLinks(candidates, { skill, displayNames = [], fetchImpl, now } = {}) {
  const names = skillNames(skill, displayNames);
  const unique = [...new Map(candidates.filter((c) => c?.url).map((c) => [c.url, c])).values()];
  const results = [];
  for (let i = 0; i < unique.length; i += 3) {
    const batch = await Promise.all(unique.slice(i, i + 3).map((c) => checkLink(c.url, { names, fetchImpl, now }).then((r) => ({ ...r, source: c.source }))));
    results.push(...batch);
  }
  // two candidates that end on the same page count once
  const seen = new Set();
  return results.map((r) => {
    if (r.ok && seen.has(r.finalUrl)) return { ...r, ok: false, reason: 'same page as another link' };
    if (r.ok) seen.add(r.finalUrl);
    return r;
  });
}

export const needsRecheck = (link, now = new Date()) => !link.checkedAt || now - new Date(link.checkedAt) > TEACH.linkRecheckDays * 86400000;

/** The links a student may see: passed the check, and the check is fresh. Never anything else. */
export function visibleLinks(links = [], now = new Date()) {
  return links
    .filter((l) => l.ok && !needsRecheck(l, now))
    .slice(0, TEACH.maxLinks)
    .map((l) => ({ url: l.finalUrl || l.url, title: l.title, host: l.host }));
}
