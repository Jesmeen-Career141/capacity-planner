const mongoose = require('mongoose');
const TaShare = require('../models/TaShare');
const Position = require('../models/Position');
const TA = require('../models/TA');
const { parseDay } = require('../utils/weeks');

const fail = (res, err) => res.status(err.name === 'ValidationError' ? 400 : 500).json({ error: err.message });

// Checks what was typed and returns only the fields that may be saved
async function readShare(body = {}) {
  const sharedOn = parseDay(body.sharedOn);
  if (!sharedOn) return { error: 'Choose the date the CVs were shared.' };
  if (!mongoose.isValidObjectId(body.ta) || !await TA.exists({ _id: body.ta })) return { error: 'Choose the TA.' };
  const count = Number(body.count);
  if (!Number.isInteger(count) || count < 1 || count > 500) return { error: 'CVs shared must be a whole number from 1 to 500.' };
  return { values: { ta: body.ta, sharedOn, count, note: String(body.note || '') } };
}

// GET /api/ta-shares?position=<id>
async function listShares(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.query.position)) return res.status(400).json({ error: 'Choose a position.' });
    res.json(await TaShare.find({ position: String(req.query.position) }).populate('ta', 'name').sort({ sharedOn: -1 }).lean());
  } catch (err) { fail(res, err); }
}

async function createShare(req, res) {
  try {
    const { position } = req.body || {};
    if (!mongoose.isValidObjectId(position) || !await Position.exists({ _id: position })) {
      return res.status(400).json({ error: 'Choose a position.' });
    }
    const { error, values } = await readShare(req.body);
    if (error) return res.status(400).json({ error });
    res.status(201).json(await TaShare.create({ ...values, position }));
  } catch (err) { fail(res, err); }
}

async function updateShare(req, res) {
  try {
    const { error, values } = await readShare(req.body);
    if (error) return res.status(400).json({ error });
    const saved = await TaShare.findByIdAndUpdate(req.params.id, { $set: values }, { returnDocument: 'after', runValidators: true });
    if (!saved) return res.status(404).json({ error: 'This entry no longer exists.' });
    res.json(saved);
  } catch (err) { fail(res, err); }
}

async function deleteShare(req, res) {
  try {
    const deleted = await TaShare.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ error: 'This entry no longer exists.' });
    res.json({ message: 'Entry deleted' });
  } catch (err) { fail(res, err); }
}

module.exports = { listShares, createShare, updateShare, deleteShare };
