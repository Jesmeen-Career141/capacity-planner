const mongoose = require('mongoose');

// A login for the planner. 'admin' can do everything; 'ta' can only read their own work.
const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address']
  },
  name: { type: String, required: [true, 'Name is required'], trim: true },
  role: { type: String, enum: ['admin', 'ta'], default: 'ta', required: true },
  // The TA whose work this person sees. Required for the 'ta' role, optional for admins.
  ta: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TA',
    default: null,
    required: [function () { return this.role === 'ta'; }, 'Choose which TA this login belongs to']
  },
  passwordHash: { type: String, required: true, select: false },
  // True until the person replaces the first password they were given
  mustChangePassword: { type: Boolean, default: true },
  isActive: { type: Boolean, default: true },
  lastLoginAt: { type: Date, default: null }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);
