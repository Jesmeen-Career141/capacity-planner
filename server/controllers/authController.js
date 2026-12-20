const User = require('../models/User');
const Session = require('../models/Session');
const { hashPassword, verifyPassword, passwordProblem } = require('../utils/password');
const { createSession, isBlocked } = require('../middleware/auth');

const MAX_FAILURES = 8;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map(); // "email|ip" -> { count, until }

function publicUser(user) {
  return {
    _id: user._id,
    email: user.email,
    name: user.name,
    role: user.role,
    ta: user.ta ? { _id: user.ta._id, name: user.ta.name, color: user.ta.color } : null,
    mustChangePassword: user.mustChangePassword
  };
}

function noteFailure(key) {
  const now = Date.now();
  if (failures.size > 5000) {
    for (const [k, v] of failures) if (v.until < now) failures.delete(k);
  }
  const entry = failures.get(key);
  const count = entry && entry.until > now ? entry.count + 1 : 1;
  failures.set(key, { count, until: now + LOCK_MS });
}

// POST /api/auth/login
async function login(req, res) {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!email || !password) {
      return res.status(400).json({ error: 'Enter your email and password.' });
    }

    const key = `${email}|${req.ip}`;
    const entry = failures.get(key);
    if (entry && entry.until > Date.now() && entry.count >= MAX_FAILURES) {
      return res.status(429).json({ error: 'Too many wrong tries. Please wait 15 minutes.' });
    }

    const user = await User.findOne({ email }).select('+passwordHash').populate('ta', 'name status color');
    const ok = user && await verifyPassword(password, user.passwordHash);
    if (!ok || isBlocked(user)) {
      noteFailure(key);
      return res.status(401).json({ error: 'Wrong email or password.' });
    }

    failures.delete(key);
    const token = await createSession(user._id);
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
    res.json({ token, user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// GET /api/auth/me
function me(req, res) {
  res.json({ user: publicUser(req.user) });
}

// POST /api/auth/logout
async function logout(req, res) {
  try {
    await Session.deleteOne({ _id: req.session._id });
    res.json({ message: 'Signed out' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// POST /api/auth/change-password
async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const problem = passwordProblem(newPassword);
    if (problem) return res.status(400).json({ error: problem });

    const user = await User.findById(req.user._id).select('+passwordHash').populate('ta', 'name status color');
    if (typeof currentPassword !== 'string' || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: 'The current password is wrong.' });
    }
    if (currentPassword === newPassword) {
      return res.status(400).json({ error: 'Choose a password different from the current one.' });
    }

    user.passwordHash = await hashPassword(newPassword);
    user.mustChangePassword = false;
    await user.save();
    // Sign out every other device that used the old password
    await Session.deleteMany({ user: user._id, _id: { $ne: req.session._id } });
    res.json({ user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { login, me, logout, changePassword };
