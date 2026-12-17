// Phase 8: "Read more" links are shown only from these hosts (https), after the code check in
// services/teach/links.js (loads, status 200, HTML, the page title or first <h1> names the skill).
// Kamakshi can edit this list (approved 2026-12-17: the plan's list + w3schools.com + geeksforgeeks.org).
// A host matches itself and its subdomains ("docs.python.org" also matches nothing else; "mongodb.com"
// matches "www.mongodb.com"). Paths are not restricted.
export const LINK_ALLOWLIST = [
  'developer.mozilla.org',
  'w3schools.com',
  'geeksforgeeks.org',
  'docs.python.org',
  'nodejs.org',
  'react.dev',
  'docs.docker.com',
  'kubernetes.io',
  'git-scm.com',
  'postgresql.org',
  'mongodb.com',
  'learn.microsoft.com',
  'docs.oracle.com',
  'web.dev',
  'freecodecamp.org',
  'khanacademy.org',
];

export function hostAllowed(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '');
  return LINK_ALLOWLIST.some((a) => h === a || h.endsWith(`.${a}`));
}
