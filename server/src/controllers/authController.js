import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { COOKIE_NAME, cookieOptions } from '../middleware/auth.js';
import { createDemoUser, loadSeed, DEMO } from '../services/demo.js';
import { deleteUserData } from '../services/userData.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(user) {
  return jwt.sign({ id: user._id, role: user.role }, process.env.JWT_SECRET, {
    expiresIn: user.isDemo ? `${DEMO.ttlHours}h` : process.env.JWT_EXPIRES_IN || '7d',
  });
}

// Phase 6: the token goes into an httpOnly cookie, never into the response body
function sendAuth(res, status, user) {
  res.cookie(COOKIE_NAME, signToken(user), user.isDemo ? { ...cookieOptions(), maxAge: DEMO.ttlHours * 3600_000 } : cookieOptions());
  res.status(status).json({ user });
}

/** Compare two strings in constant time (the invite code must not leak through timing) */
function sameSecret(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

// GET /api/auth/config — what the login/signup pages need to know (public)
export function authConfig(req, res) {
  res.json({ inviteRequired: !!process.env.SIGNUP_CODE, demo: !!loadSeed() });
}

// POST /api/auth/signup  — always creates a student (admins come from the seed script).
// With SIGNUP_CODE set (the live site), an invite code is required.
export async function signup(req, res) {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (process.env.SIGNUP_CODE && !sameSecret(req.body.inviteCode || '', process.env.SIGNUP_CODE)) {
    return res.status(403).json({ message: 'Sign-up needs a valid invite code. You can try the demo without one.' });
  }
  if (!name) return res.status(400).json({ message: 'Name is required' });
  if (!EMAIL_RE.test(email)) return res.status(400).json({ message: 'Enter a valid email' });
  if (password.length < 8) {
    return res.status(400).json({ message: 'Password must be at least 8 characters' });
  }

  if (await User.exists({ email })) {
    return res.status(409).json({ message: 'An account with this email already exists' });
  }

  const user = await User.create({ name, email, password, role: 'student' });
  sendAuth(res, 201, user);
}

// POST /api/auth/login
export async function login(req, res) {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const user = await User.findOne({ email, isDemo: { $ne: true } }).select('+password');
  // Same message for "no such email" and "wrong password", so attackers can't
  // find out which emails are registered
  if (!user || !(await user.comparePassword(password))) {
    return res.status(401).json({ message: 'Invalid email or password' });
  }
  sendAuth(res, 200, user);
}

// POST /api/auth/demo — a fresh temporary demo account with fictional data (no password typing)
export async function demoLogin(req, res) {
  if (!loadSeed()) return res.status(503).json({ message: 'The demo is not set up on this server' });
  const user = await createDemoUser();
  sendAuth(res, 201, user);
}

// POST /api/auth/logout
export function logout(req, res) {
  const { maxAge, ...opts } = cookieOptions();
  res.clearCookie(COOKIE_NAME, opts);
  res.json({ ok: true });
}

// GET /api/auth/me  (protected)
export function me(req, res) {
  res.json({ user: req.user });
}

// PATCH /api/auth/me {name}  (protected) — Phase 7: change the display name (Account page)
export async function updateMe(req, res) {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 80) return res.status(400).json({ message: 'Please enter a name (at most 80 characters).' });
  if (req.user.isDemo) return res.status(403).json({ message: 'The demo account cannot be renamed.' });
  const user = await User.findByIdAndUpdate(req.user._id, { name }, { returnDocument: 'after', runValidators: true });
  res.json({ user });
}

// DELETE /api/auth/me/data  { deleteAccount?: boolean } — "Delete my data" (Phase 6 decision 6)
// Removes analyses, interviews, answers, evaluations, mastery and jobs; with deleteAccount also the account
// (and logs out). Admin accounts can delete their data but not the account here.
export async function deleteMyData(req, res) {
  if (req.body?.confirm !== 'DELETE') return res.status(400).json({ message: 'Type DELETE to confirm' });
  const deleteAccount = !!req.body.deleteAccount && req.user.role !== 'admin';
  const counts = await deleteUserData(req.user._id, { deleteAccount });
  if (deleteAccount) {
    const { maxAge, ...opts } = cookieOptions();
    res.clearCookie(COOKIE_NAME, opts);
  }
  res.json({ deleted: counts, accountDeleted: deleteAccount });
}
