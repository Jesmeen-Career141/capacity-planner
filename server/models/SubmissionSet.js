const mongoose = require('mongoose');
const { ActivityCounter, getNextSequence } = require('./ActivityCounter');

const submissionSetSchema = new mongoose.Schema({
  submissionSetId: {
    type: String,
    required: [true, 'submissionSetId is required'],
    unique: true,
    trim: true,
    index: true
  },
  position: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Position',
    required: [true, 'Position reference is required'],
    index: true
  },
  jobOrderId: {
    type: String,
    required: [true, 'Job Order ID is required'],
    trim: true,
    index: true
  },
  setNumber: {
    type: String,
    required: [true, 'Set number (e.g. Set 01) is required'],
    trim: true
  },
  setSequence: {
    type: Number,
    required: [true, 'Set sequence number is required'],
    min: 1
  },
  sentToClientAt: {
    type: Date,
    required: [true, 'Date sent to client is required']
  },
  uploadedAt: {
    type: Date,
    default: Date.now
  },
  uploadedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TA',
    default: null
  },
  sourcingTAs: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TA'
  }],
  cvCount: {
    type: Number,
    default: 0,
    min: 0
  },
  notes: {
    type: String,
    trim: true,
    default: ''
  },
  attempt: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'PositionAttempt',
    default: null
  },
  dailyActivity: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'DailyActivity',
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'TA',
    default: null
  }
}, { timestamps: true });

// Prevent duplicate set numbers for the same position
submissionSetSchema.index({ position: 1, setSequence: 1 }, { unique: true });
submissionSetSchema.index({ position: 1, setNumber: 1 }, { unique: true });
submissionSetSchema.index({ position: 1, sentToClientAt: -1 });
submissionSetSchema.index({ sourcingTAs: 1 });

const formatSetNumber = (seq) => `Set ${String(seq).padStart(2, '0')}`;

/**
 * Reads a set number given as 3, "03" or "Set 03".
 * Returns null when nothing was given; throws a 400 error when it is not a valid number.
 */
submissionSetSchema.statics.parseSetSequence = function(value) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const match = String(value).trim().match(/^(?:set\s*)?0*([1-9]\d{0,2})$/i);
  if (!match) {
    const err = new Error('Set number must be a whole number from 1 to 999 (e.g. 3 or "Set 03").');
    err.statusCode = 400;
    throw err;
  }
  return Number(match[1]);
};

/**
 * Throws a 409 error when another set of this position already uses the number.
 */
submissionSetSchema.statics.assertSetSequenceFree = async function(positionId, seq, exceptSetId = null) {
  const filter = { position: positionId, setSequence: seq };
  if (exceptSetId) filter._id = { $ne: exceptSetId };
  if (await this.exists(filter)) {
    const err = new Error(`${formatSetNumber(seq)} already exists for this position.`);
    err.statusCode = 409;
    throw err;
  }
};

submissionSetSchema.statics.formatSetNumber = formatSetNumber;

/**
 * Concurrency-safe helper to allocate a set number for a position.
 * Without requestedSequence the next sequential number is used. With it, the set gets that
 * exact number (the one in the email to the client), so sets can be entered in any order.
 * Returns { setSequence, setNumber, submissionSetId }
 */
submissionSetSchema.statics.allocateNextSet = async function(positionId, requestedSequence = null) {
  const counterName = `submission_set_${positionId}`;
  if (requestedSequence) {
    await this.assertSetSequenceFree(positionId, requestedSequence);
  }
  
  // Initialize counter from existing documents if this is the first time
  const existingCounter = await ActivityCounter.findOne({ name: counterName });
  if (!existingCounter) {
    const latestSet = await this.findOne({ position: positionId }).sort({ setSequence: -1 });
    const currentMax = latestSet ? (latestSet.setSequence || 0) : 0;
    await ActivityCounter.findOneAndUpdate(
      { name: counterName },
      { $setOnInsert: { seq: currentMax } },
      { returnDocument: 'after', upsert: true }
    );
  }

  if (requestedSequence) {
    // Keep automatic numbering ahead of the highest number in use
    await ActivityCounter.updateOne({ name: counterName }, { $max: { seq: requestedSequence } });
    return {
      setSequence: requestedSequence,
      setNumber: formatSetNumber(requestedSequence),
      submissionSetId: await getNextSequence('submissionSetId', 'SET-', 4)
    };
  }

  // Atomic increment for concurrency safety
  const updated = await ActivityCounter.findOneAndUpdate(
    { name: counterName },
    { $inc: { seq: 1 } },
    { returnDocument: 'after' }
  );

  const seq = updated.seq;
  const setNumber = formatSetNumber(seq);
  const submissionSetId = await getNextSequence('submissionSetId', 'SET-', 4);

  return { setSequence: seq, setNumber, submissionSetId };
};

/**
 * Recoverable allocation helper: puts the counter back to the highest remaining set number
 * if creation completely aborts
 */
submissionSetSchema.statics.rollbackSetSequence = async function(positionId, allocatedSeq) {
  try {
    const counterName = `submission_set_${positionId}`;
    const latestSet = await this.findOne({ position: positionId }).sort({ setSequence: -1 }).lean();
    await ActivityCounter.findOneAndUpdate(
      { name: counterName, seq: allocatedSeq },
      { $set: { seq: latestSet ? (latestSet.setSequence || 0) : 0 } }
    );
  } catch (_) {}
};

module.exports = mongoose.model('SubmissionSet', submissionSetSchema);
