/**
 * Offline test for submission set numbering. Models are stubbed: no database is contacted.
 * Run: node scripts/testSetNumbering.js
 */
const assert = require('assert');
const SubmissionSet = require('../models/SubmissionSet');
const { ActivityCounter } = require('../models/ActivityCounter');

const positionId = '507f1f77bcf86cd799439011';
const counterName = `submission_set_${positionId}`;
const counters = {};
let sets = [];

const chain = (value) => ({ sort: () => chain(value), lean: () => Promise.resolve(value), then: (r, j) => Promise.resolve(value).then(r, j) });
const highest = () => sets.slice().sort((a, b) => b.setSequence - a.setSequence)[0] || null;

SubmissionSet.findOne = () => chain(highest());
SubmissionSet.exists = async (f) =>
  sets.find(s => s.setSequence === f.setSequence && s._id !== f._id?.$ne) || null;
ActivityCounter.findOne = async ({ name }) => (name in counters ? { seq: counters[name] } : null);
const applyUpdate = async (filter, update) => {
  if (filter.seq !== undefined && counters[filter.name] !== filter.seq) return null;
  if (update.$setOnInsert && !(filter.name in counters)) counters[filter.name] = update.$setOnInsert.seq ?? 0;
  if (update.$inc) counters[filter.name] = (counters[filter.name] || 0) + update.$inc.seq;
  if (update.$max) counters[filter.name] = Math.max(counters[filter.name] || 0, update.$max.seq);
  if (update.$set) counters[filter.name] = update.$set.seq;
  return { seq: counters[filter.name] };
};
ActivityCounter.findOneAndUpdate = applyUpdate;
ActivityCounter.updateOne = applyUpdate;

const add = async (requested) => {
  const a = await SubmissionSet.allocateNextSet(positionId, requested);
  sets.push({ _id: `id${a.setSequence}`, ...a });
  return a;
};

(async () => {
  assert.strictEqual(SubmissionSet.parseSetSequence('Set 03'), 3);
  assert.strictEqual(SubmissionSet.parseSetSequence('05'), 5);
  assert.strictEqual(SubmissionSet.parseSetSequence(''), null);
  for (const bad of ['0', '-1', '1.5', 'abc']) {
    assert.throws(() => SubmissionSet.parseSetSequence(bad), e => e.statusCode === 400);
  }

  // Set 05 entered first keeps its real number; Set 01 can be filled in later
  assert.strictEqual((await add(5)).setNumber, 'Set 05');
  assert.strictEqual((await add(1)).setNumber, 'Set 01');
  assert.strictEqual((await add()).setNumber, 'Set 06');
  await assert.rejects(add(5), e => e.statusCode === 409);

  // A failed creation puts the counter back to the highest real set
  const failed = await SubmissionSet.allocateNextSet(positionId, 9);
  await SubmissionSet.rollbackSetSequence(positionId, failed.setSequence);
  assert.strictEqual(counters[counterName], 6);
  assert.strictEqual((await add()).setNumber, 'Set 07');

  console.log('Set numbering: all checks passed');
})().catch(err => { console.error(err); process.exit(1); });
