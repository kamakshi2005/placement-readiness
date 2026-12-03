import jwt from 'jsonwebtoken';
import User from '../models/User.js';

// Phase 6: the login token lives in an httpOnly cookie (JavaScript in the page can't read it, so an XSS bug
// can't steal it). Secure (HTTPS only) in production; SameSite=Strict, so other sites' requests never carry it.
// The client reaches the API on its own origin (Vercel rewrites /api/* to the server), so the cookie is
// first-party. State-changing requests are also checked by csrfGuard (middleware/security.js).
export const COOKIE_NAME = 'pr_token';

export function cookieOptions() {
  const prod = process.env.NODE_ENV === 'production';
  return { httpOnly: true, secure: prod, sameSite: 'strict', path: '/api', maxAge: 7 * 24 * 3600_000 };
}

// Requires a valid login cookie; puts the user on req.user
export async function protect(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ message: 'Not logged in' });

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    // Load the user fresh, so a deleted user or changed role takes effect immediately
    const user = await User.findById(payload.id);
    if (!user) return res.status(401).json({ message: 'User no longer exists' });
    if (user.isDemo && user.demoExpiresAt < new Date()) return res.status(401).json({ message: 'This demo session has expired' });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired login' });
  }
}

// Use after protect: requireRole('admin')
export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have access to this' });
    }
    next();
  };
}
