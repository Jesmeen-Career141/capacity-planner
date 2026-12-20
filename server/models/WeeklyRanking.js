const mongoose = require('mongoose');

// The order in which one TA should work on their positions in one week: first = priority 1.
const weeklyRankingSchema = new mongoose.Schema({
  weekStart: { type: Date, required: true }, // Monday, 00:00 UTC
  ta: { type: mongoose.Schema.Types.ObjectId, ref: 'TA', required: true },
  positions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Position' }]
}, { timestamps: true });

weeklyRankingSchema.index({ weekStart: 1, ta: 1 }, { unique: true });

module.exports = mongoose.model('WeeklyRanking', weeklyRankingSchema);
