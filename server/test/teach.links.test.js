// Phase 8 (B): the link verifier. No network: fetch is mocked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLink, checkLinks, skillNames, namesSkill, visibleLinks, needsRecheck } from '../src/services/teach/links.js';

const page = (title, h1 = '') => `<html><head><title>${title}</title></head><body><h1>${h1}</h1></body></html>`;
function mockFetch(routes) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push(url);
    const r = routes[url];
    if (!r) throw new Error('unexpected fetch ' + url);
    if (r.hang) return new Promise((_, rej) => opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const headers = new Headers({ 'content-type': r.type ?? 'text/html; charset=utf-8', ...(r.location && { location: r.location }) });
    return new Response(r.body ?? '', { status: r.status ?? 200, headers });
  };
  f.calls = calls;
  return f;
}
const names = skillNames('node.js', ['Node.js']);

test('a good page passes: https, allowlisted, 200, HTML, the title names the skill', async () => {
  const f = mockFetch({ 'https://nodejs.org/en/learn': { body: page('Introduction to Node.js') } });
  const r = await checkLink('https://nodejs.org/en/learn', { names, fetchImpl: f });
  assert.equal(r.ok, true, r.reason);
  assert.equal(r.title, 'Introduction to Node.js');
  assert.equal(r.host, 'nodejs.org');
});

test('rejected: not https, host off the allowlist (never fetched), invalid URL, credentials', async () => {
  const f = mockFetch({});
  assert.match((await checkLink('http://nodejs.org/x', { names, fetchImpl: f })).reason, /not https/);
  assert.match((await checkLink('https://random-blog.example/node', { names, fetchImpl: f })).reason, /not on the allowlist/);
  assert.match((await checkLink('not a url', { names, fetchImpl: f })).reason, /not a valid URL/);
  assert.match((await checkLink('https://u:p@nodejs.org/', { names, fetchImpl: f })).reason, /credentials/);
  assert.equal(f.calls.length, 0, 'nothing off the allowlist is fetched');
});

test('rejected: 404, soft 404 (200 but the title does not name the skill), not HTML, too large, timeout', async () => {
  const f = mockFetch({
    'https://nodejs.org/missing': { status: 404, body: page('Not found') },
    'https://nodejs.org/soft404': { body: page('Page not found', 'Oops') },
    'https://nodejs.org/file.pdf': { type: 'application/pdf', body: '%PDF' },
    'https://nodejs.org/huge': { body: page('Node.js') + 'x'.repeat(2 * 1024 * 1024 + 10) },
    'https://nodejs.org/slow': { hang: true },
  });
  assert.match((await checkLink('https://nodejs.org/missing', { names, fetchImpl: f })).reason, /status 404/);
  assert.match((await checkLink('https://nodejs.org/soft404', { names, fetchImpl: f })).reason, /does not name the skill/);
  assert.match((await checkLink('https://nodejs.org/file.pdf', { names, fetchImpl: f })).reason, /not an HTML page/);
  assert.match((await checkLink('https://nodejs.org/huge', { names, fetchImpl: f })).reason, /larger than the size limit/);
  const t0 = Date.now();
  assert.match((await checkLink('https://nodejs.org/slow', { names, fetchImpl: f })).reason, /timed out/);
  assert.ok(Date.now() - t0 < 7000);
});

test('redirects: followed only while every hop is https and allowlisted; at most 3', async () => {
  const f = mockFetch({
    'https://nodejs.org/a': { status: 301, location: 'https://nodejs.org/b' },
    'https://nodejs.org/b': { body: page('About Node.js') },
    'https://nodejs.org/away': { status: 302, location: 'https://evil.example/node.js' },
    'https://nodejs.org/r1': { status: 302, location: '/r2' },
    'https://nodejs.org/r2': { status: 302, location: '/r3' },
    'https://nodejs.org/r3': { status: 302, location: '/r4' },
    'https://nodejs.org/r4': { status: 302, location: '/r5' },
  });
  const ok = await checkLink('https://nodejs.org/a', { names, fetchImpl: f });
  assert.equal(ok.ok, true);
  assert.equal(ok.finalUrl, 'https://nodejs.org/b');
  assert.match((await checkLink('https://nodejs.org/away', { names, fetchImpl: f })).reason, /not on the allowlist/);
  assert.equal(f.calls.includes('https://evil.example/node.js'), false);
  assert.match((await checkLink('https://nodejs.org/r1', { names, fetchImpl: f })).reason, /too many redirects/);
});

test('title matching: whole words, aliases, punctuation-insensitive; short aliases do not count', () => {
  assert.equal(namesSkill('JavaScript | MDN', skillNames('javascript')), true);
  assert.equal(namesSkill('Java Tutorial', skillNames('javascript')), false);
  assert.equal(namesSkill('JavaScript Tutorial', skillNames('java')), false, 'Java is not JavaScript');
  assert.equal(namesSkill('CI/CD Pipeline explained', skillNames('ci/cd')), true);
  assert.equal(namesSkill('Object Oriented Programming in Java', skillNames('object-oriented programming')), true);
  assert.equal(namesSkill('Introduction to OOPs', skillNames('object-oriented programming')), true, 'alias "oops"');
  assert.equal(namesSkill('JS tips', skillNames('javascript')), false, 'two-letter aliases prove nothing');
  assert.equal(namesSkill('C++ Classes', skillNames('c++')), true);
});

test('checkLinks: dedupes, keeps one link per final page; visibleLinks shows only fresh, passed links (max 3)', async () => {
  const f = mockFetch({
    'https://nodejs.org/a': { status: 301, location: 'https://nodejs.org/b' },
    'https://nodejs.org/b': { body: page('Node.js docs') },
    'https://nodejs.org/missing': { status: 404 },
  });
  const r = await checkLinks(
    [{ url: 'https://nodejs.org/a', source: 'writer' }, { url: 'https://nodejs.org/b', source: 'writer' }, { url: 'https://nodejs.org/a', source: 'writer' }, { url: 'https://nodejs.org/missing', source: 'writer' }, { url: 'https://made-up.example/x', source: 'writer' }],
    { skill: 'node.js', fetchImpl: f }
  );
  assert.equal(r.length, 4);
  assert.deepEqual(r.map((x) => x.ok), [true, false, false, false]);
  assert.equal(r[1].reason, 'same page as another link');
  const now = new Date();
  assert.deepEqual(visibleLinks(r, now).map((l) => l.url), ['https://nodejs.org/b']);
  const old = r.map((x) => ({ ...x, checkedAt: new Date(now - 31 * 86400000) }));
  assert.deepEqual(visibleLinks(old, now), [], 'a stale check hides the link until it is re-checked');
  assert.equal(needsRecheck(old[0], now), true);
  const many = Array.from({ length: 5 }, (_, i) => ({ ok: true, url: `https://nodejs.org/${i}`, checkedAt: now }));
  assert.equal(visibleLinks(many, now).length, 3);
});
