const mongoose = require('mongoose');

// CVs a TA shared with the team for a position, before anyone was shortlisted.
const taShareSchema = new mongoose.Schema({
  position: { type: mongoose.Schema.Types.ObjectId, ref: 'Position', required: true, index: true },
  ta: { type: mongoose.Schema.Types.ObjectId, ref: 'TA', required: true },
  sharedOn: { type: Date, required: true },
  count: {
    type: Number,
    required: true,
    min: 1,
    max: 500,
    validate: { validator: Number.isInteger, message: 'CVs shared must be a whole number' }
  },
  note: { type: String, trim: true, maxlength: 300, default: '' }
}, { timestamps: true });

module.exports = mongoose.model('TaShare', taShareSchema);
