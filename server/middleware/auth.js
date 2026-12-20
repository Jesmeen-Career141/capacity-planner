const crypto = require('crypto');
const Session = require('../models/Session');

const SESSION_DAYS = 90;
const DAY_MS = 24 * 60 * 60 * 1000;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const sessionExpiry = () => new Date(Date.now() + SESSION_DAYS * DAY_MS);

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  await Session.create({ tokenHash: hashToken(token), user: userId, expiresAt: sessionExpiry() });
  return token;
}

// A login stops working when it is switched off or its TA is marked as Left
function isBlocked(user) {
  if (!user || !user.isActive) return true;
  if (user.ta && user.ta.status === 'Left') return true;
  return user.role === 'ta' && !user.ta;
}

// Checks who is asking. Puts the user on req.user and the session on req.session.
async function requireAuth(req, res, next) {
  try {
    const match = /^Bearer (\S+)$/.exec(req.get('Authorization') || '');
    const session = match && await Session.findOne({
      tokenHash: hashToken(match[1]),
      expiresAt: { $gt: new Date() }
    }).populate({ path: 'user', populate: { path: 'ta', select: 'name status color' } });

    if (!session || isBlocked(session.user)) {
      return res.status(401).json({ error: 'Please sign in.', code: 'NOT_SIGNED_IN' });
    }

    // Keep people signed in while they use the planner (renewed at most once a day)
    if (session.expiresAt - Date.now() < (SESSION_DAYS - 1) * DAY_MS) {
      await Session.updateOne({ _id: session._id }, { $set: { expiresAt: sessionExpiry() } });
    }

    req.user = session.user;
    req.session = session;
    next();
  } catch (err) {
    next(err);
  }
}

// The first password is shared, so nothing else opens until it is replaced
function requireOwnPassword(req, res, next) {
  if (req.user.mustChangePassword) {
    return res.status(403).json({ error: 'Choose your own password first.', code: 'PASSWORD_CHANGE_REQUIRED' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'You can view your own work only.', code: 'ADMIN_ONLY' });
  }
  next();
}

module.exports = { requireAuth, requireOwnPassword, requireAdmin, createSession, isBlocked };
