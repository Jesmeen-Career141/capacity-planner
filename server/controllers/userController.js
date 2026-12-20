const User = require('../models/User');
const Session = require('../models/Session');
const { hashPassword, passwordProblem } = require('../utils/password');

function sendError(res, err) {
  if (err.code === 11000) return res.status(409).json({ error: 'This email already has a login.' });
  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: Object.values(err.errors).map(e => e.message).join(' ') });
  }
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid id.' });
  res.status(500).json({ error: err.message });
}

// GET /api/users
async function getUsers(req, res) {
  try {
    const users = await User.find().populate('ta', 'name status').sort({ role: 1, name: 1 }).lean();
    res.json(users);
  } catch (err) {
    sendError(res, err);
  }
}

// POST /api/users
async function createUser(req, res) {
  try {
    const { email, name, role, ta, password } = req.body || {};
    const problem = passwordProblem(password);
    if (problem) return res.status(400).json({ error: problem });
    const user = await User.create({
      email, name, role, ta: ta || null, passwordHash: await hashPassword(password)
    });
    const saved = await User.findById(user._id).populate('ta', 'name status').lean();
    res.status(201).json(saved);
  } catch (err) {
    sendError(res, err);
  }
}

// PUT /api/users/:id
async function updateUser(req, res) {
  try {
    const user = await User.findById(req.params.id).select('+passwordHash');
    if (!user) return res.status(404).json({ error: 'Login not found.' });

    const { email, name, role, ta, isActive, password } = req.body || {};
    const isSelf = String(user._id) === String(req.user._id);
    // Stops an admin locking themselves out; another admin can still do it
    if (isSelf && ((role !== undefined && role !== 'admin') || isActive === false)) {
      return res.status(400).json({ error: 'You cannot remove your own admin access.' });
    }

    if (email !== undefined) user.email = email;
    if (name !== undefined) user.name = name;
    if (role !== undefined) user.role = role;
    if (ta !== undefined) user.ta = ta || null;
    if (isActive !== undefined) user.isActive = Boolean(isActive);
    if (password !== undefined) {
      const problem = passwordProblem(password);
      if (problem) return res.status(400).json({ error: problem });
      user.passwordHash = await hashPassword(password);
      user.mustChangePassword = true;
    }
    await user.save();

    // A new password or a switched-off login signs the person out everywhere
    if (password !== undefined || !user.isActive) await Session.deleteMany({ user: user._id });

    res.json(await User.findById(user._id).populate('ta', 'name status').lean());
  } catch (err) {
    sendError(res, err);
  }
}

module.exports = { getUsers, createUser, updateUser };
