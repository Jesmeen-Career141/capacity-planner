/**
 * Tests that one set can hold CVs from several TAs, each CV under its own TA.
 * Uses a throwaway database on this computer and a pretend file storage.
 *
 *   node scripts/testSetTAs.js        (needs MongoDB running on 127.0.0.1:27017)
 */
const assert = require('assert');
const mongoose = require('mongoose');
const TA = require('../models/TA');
const Client = require('../models/Client');
const Position = require('../models/Position');
const SubmissionSet = require('../models/SubmissionSet');
const CandidateSubmission = require('../models/CandidateSubmission');
require('../models/DailyActivity');
const sets = require('../controllers/submissionSetController');
const { updateSubmissionStatus } = require('../controllers/cvController');

const storage = { send: async () => ({}) };
const file = (name) => {
  const buffer = Buffer.from(`%PDF-1.4\n${name}\n%%EOF`);
  return { originalname: `${name}.pdf`, buffer, size: buffer.length, mimetype: 'application/pdf' };
};
async function run(handler, req, client) {
  const res = { code: 200, status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await handler({ params: {}, query: {}, body: {}, ...req }, res, client);
  return res;
}

(async () => {
  await mongoose.connect(`mongodb://127.0.0.1:27017/capacity_planner_autotest_sets_${process.pid}`, { serverSelectionTimeoutMS: 5000 });
  try {
    const [one, two, three, stranger] = await TA.create(['One', 'Two', 'Three', 'Stranger'].map(name => ({ name })));
    const client = await Client.create({ clientId: 'CL-T1', clientName: 'Test Client' });
    const position = await Position.create({ position: 'Test Manager', client: client._id, assignee: one._id, jobOrderId: 'JO-T1', pLevel: 'P1' });
    const body = { positionId: String(position._id), sentToClientAt: '2026-12-01', sourcingTAs: JSON.stringify([one._id, two._id]) };
    const foundBy = async () => Object.fromEntries((await CandidateSubmission.find().populate('sourcedBy')).map(cv => [cv.originalFileName, cv.sourcedBy?.name]));

    // Every CV keeps its own TA
    let res = await run(sets.createSetWithUpload, { body: { ...body, fileTAs: JSON.stringify([one._id, two._id, one._id]) }, files: [file('Ann Silva'), file('Ben Perera'), file('Cara Fernando')] }, storage);
    assert.strictEqual(res.code, 201, JSON.stringify(res.data));
    assert.deepStrictEqual(await foundBy(), { 'Ann Silva.pdf': 'One', 'Ben Perera.pdf': 'Two', 'Cara Fernando.pdf': 'One' });
    const setId = String(res.data.set._id);
    const inSet = async () => (await SubmissionSet.findById(setId).populate('sourcingTAs')).sourcingTAs.map(ta => ta.name).sort();
    assert.deepStrictEqual(await inSet(), ['One', 'Two']);

    // A list that does not fit the CVs saves nothing
    for (const fileTAs of [JSON.stringify([one._id]), 'no list', JSON.stringify(['', '']), JSON.stringify([one._id, new mongoose.Types.ObjectId()])]) {
      res = await run(sets.createSetWithUpload, { body: { ...body, fileTAs }, files: [file('Dan Dias'), file('Eve Mendis')] }, storage);
      assert.strictEqual(res.code, 400);
    }
    assert.strictEqual(await SubmissionSet.countDocuments(), 1);

    // Adding a CV of a third TA later
    res = await run(sets.uploadCvsToSet, { params: { id: setId }, body: { fileTAs: JSON.stringify([three._id]) }, files: [file('Fay Gomes')] }, storage);
    assert.strictEqual(res.code, 201, JSON.stringify(res.data));
    assert.strictEqual((await foundBy())['Fay Gomes.pdf'], 'Three');
    assert.deepStrictEqual(await inSet(), ['One', 'Three', 'Two']);

    // Afterwards a CV can go to another TA of the set, but not to someone unrelated
    const cv = await CandidateSubmission.findOne({ originalFileName: 'Ann Silva.pdf' });
    res = await run(updateSubmissionStatus, { params: { submissionId: String(cv._id) }, body: { sourcedBy: String(three._id) } });
    assert.strictEqual(res.code, 200, JSON.stringify(res.data));
    res = await run(updateSubmissionStatus, { params: { submissionId: String(cv._id) }, body: { sourcedBy: String(stranger._id) } });
    assert.strictEqual(res.code, 400);

    // The old way, with one TA for the whole set, still works
    res = await run(sets.createSetWithUpload, { body: { ...body, sourcingTAs: JSON.stringify([two._id]) }, files: [file('Gus Nalin')] }, storage);
    assert.strictEqual(res.code, 201, JSON.stringify(res.data));
    assert.strictEqual((await foundBy())['Gus Nalin.pdf'], 'Two');
    console.log('Set TAs: all checks passed');
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
})().catch(err => { console.error(err); process.exit(1); });
