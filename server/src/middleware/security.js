// Phase 6 security middleware: input sanitising, CSRF protection for the cookie login, and rate limits.
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';

/**
 * Reject request bodies / query strings with keys that MongoDB would read as operators ("$gt") or paths
 * ("a.b"). Controllers already coerce values with String()/Number(); this stops objects like
 * { email: { $ne: null } } from ever reaching a query. (Chosen instead of Mongoose's global sanitizeFilter,
 * which would also wrap the app's OWN operator filters and needs mongoose.trusted() everywhere.)
 */
export function rejectOperatorKeys(req, res, next) {
  const bad = (v, depth = 0) => {
    if (depth > 20) return true;
    if (Array.isArray(v)) return v.some((x) => bad(x, depth + 1));
    if (v && typeof v === 'object') return Object.keys(v).some((k) => k.startsWith('$') || k.includes('.') || bad(v[k], depth + 1));
    return false;
  };
  if (bad(req.body) || bad(req.query)) return res.status(400).json({ message: 'Invalid characters in the request' });
  next();
}

/** Origins the browser app is served from (CLIENT_URL may list several, comma-separated) */
export const allowedOrigins = () =>
  (process.env.CLIENT_URL || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean);

/**
 * CSRF protection for the cookie login. The cookie is SameSite=Strict (other sites' requests don't carry it);
 * in addition every state-changing request must
 *  - carry the header X-Requested-With: fetch (a cross-site form can't set it, and a cross-site fetch with it
 *    needs a CORS preflight, which this server never allows), and
 *  - if the browser sends an Origin, come from an allowed origin.
 */
export function csrfGuard(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'fetch') return res.status(403).json({ message: 'Missing request header' });
  const origin = req.get('origin');
  if (origin && !allowedOrigins().includes(origin.replace(/\/$/, ''))) return res.status(403).json({ message: 'Request from an unknown origin' });
  next();
}

const json429 = (message) => (req, res) => res.status(429).json({ message });
const off = () => process.env.RATE_LIMITS === 'off'; // tests

// brute force on login / signup: 20 tries per 15 min per IP
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  skip: off,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many attempts. Please wait 15 minutes and try again.'),
});

// "Try the demo": 5 new demo accounts per IP per day
export const demoLimiter = rateLimit({
  windowMs: 24 * 3600_000,
  limit: 5,
  skip: off,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many demo accounts from this network today. Please try again tomorrow.'),
});

// routes that start AI work (analysis, interview start, answers): per user, protects the shared daily quota
export const aiLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 60,
  skip: off,
  keyGenerator: (req) => (req.user ? `u:${req.user._id}` : `ip:${ipKeyGenerator(req.ip)}`),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many requests in the last hour. Please slow down and try again later.'),
});

// everything under /api: a generous cap per IP (polling every ~2 s stays far below it)
export const apiLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 1500,
  skip: off,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: json429('Too many requests. Please wait a few minutes.'),
});
