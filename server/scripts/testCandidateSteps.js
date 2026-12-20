/**
 * Walks candidates through every step of the interview process, on a throwaway database on this computer.
 * It never reads MONGO_URI, so it cannot touch the live planner.
 *
 *   node scripts/testCandidateSteps.js        (needs MongoDB running on 127.0.0.1:27017)
 */
const assert = require('assert');
const mongoose = require('mongoose');
const { Interview } = require('../models/Interview');
const CandidateSubmission = require('../models/CandidateSubmission');
const Position = require('../models/Position');
const Client = require('../models/Client');
const { moveCandidate } = require('../utils/moveCandidate');
const { describeStep, stepOnPosition, urgency, today } = require('../utils/candidateStep');

const DB = `mongodb://127.0.0.1:27017/capacity_planner_autotest_steps_${process.pid}`;
const dayFromNow = (n) => new Date(Date.parse(`${today()}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

async function run() {
  await mongoose.connect(DB);
  const client = await Client.collection.insertOne({ clientName: 'Test Client' });
  const position = await Position.collection.insertOne({ position: 'Test Job', jobOrderId: 'JO-T1', client: client.insertedId, status: 'Active' });
  let made = 0;
  const newCv = async (more = {}) => (await CandidateSubmission.collection.insertOne({
    position: position.insertedId, attempt: new mongoose.Types.ObjectId(), unverifiedLabel: `Person ${++made}`, originalFileName: 'a.pdf', fileHash: `h${made}`,
    fileSize: 1, mimeType: 'application/pdf', r2StorageKey: `k${made}`, internalShortlistStatus: 'Shortlisted', qualityRating: 'Not Rated',
    sentToClient: true, clientShortlistStatus: 'Pending', ...more
  })).insertedId;
  const move = (cvId) => async (action, more = {}) => (await moveCandidate({ cvId }, { action, ...more }, 'Tester')).step;
  const read = (id) => CandidateSubmission.findById(id).lean();
  const ext = async () => (await Position.findById(position.insertedId).lean()).extShortlistCount;
  const refused = (promise, pattern) => assert.rejects(promise, pattern);

  // The whole way, from the client's answer to the first day
  const id = await newCv();
  const go = move(id);
  assert.equal(describeStep(await read(id), []).label, 'Waiting for client');
  await refused(go('offerSent'), /Waiting for client/);
  step = await go('shortlisted');
  assert.deepEqual([step.label, step.round], ['Waiting for 1st interview slot', 'First Round']);
  assert.equal(await ext(), 1);
  await refused(go('book', { date: '2026-02-31', time: '10:00 AM' }), /interview date/);
  await refused(go('book', { date: dayFromNow(1) }), /time/);
  step = await go('book', { date: dayFromNow(1), time: '10:00 AM', mode: 'Online' });
  assert.deepEqual([step.label, step.round, step.date, urgency(step)], ['Interview booked', 'First Round', dayFromNow(1), 'coming']);
  await refused(go('rejected'), /not possible/); // no result before the day itself
  step = await go('needsDate');
  assert.deepEqual([step.key, step.label], ['newDate', 'Waiting for 1st interview slot']);
  step = await go('book', { date: dayFromNow(0), time: '2:00 PM' });
  assert.deepEqual([step.key, urgency(step)], ['booked', 'today']);
  assert.equal(await Interview.countDocuments({ candidateSubmission: id }), 1, 'a new date is the same interview');

  // The day after, it waits for feedback without anybody saying so
  const passes = (who) => Interview.collection.updateMany({ candidateSubmission: who, decision: 'Pending' }, { $set: { interviewDateStr: dayFromNow(-1), interviewDate: new Date(`${dayFromNow(-1)}T00:00:00Z`) } });
  await passes(id);
  step = await go('note', { candidateFeedback: 'Went well' });
  assert.deepEqual([step.label, step.candidateFeedback, urgency(step)], ['Waiting for feedback', 'Went well', 'feedback']);
  step = await go('nextRound', { note: 'Good' });
  assert.deepEqual([step.label, step.round], ['Waiting for 2nd interview slot', 'Second Round']);
  await go('book', { date: dayFromNow(2), time: '9:00 AM' });
  await passes(id);
  await refused(go('offerSent', { date: '2026-02-31' }), /real date/);
  step = await go('offerSent', { date: dayFromNow(-1) });
  assert.deepEqual([step.label, step.date, urgency(step)], ['Offered', dayFromNow(-1), 'offer']);
  assert.equal((await read(id)).interviewOutcome, 'Selected');
  assert(!(await read(id)).isPlaced, 'offered is not placed yet');
  step = await go('offerAccepted', { date: dayFromNow(0) });
  assert.deepEqual([step.label, step.why, urgency(step)], ['Offered', 'Signed', null]);
  assert((await read(id)).isPlaced);
  assert.equal((await go('undo')).key, 'offered');
  assert(!(await read(id)).isPlaced);
  await refused(go('undo'), /nothing to undo/);
  await go('offerAccepted');
  assert((await read(id)).placementDate);

  // Saying no to an offer
  const no = move(await newCv({ clientShortlistStatus: 'Shortlisted', interviewOutcome: 'Selected' }));
  await no('offerSent');
  step = await no('offerDeclined', { note: 'Took another job' });
  assert.deepEqual([step.label, step.why], ['Withdrew', 'Said no to the offer: Took another job']);
  assert.equal((await no('back')).key, 'offered');

  // Undo of a booking removes it; undo of a rejection brings the interview back
  const u = await newCv({ clientShortlistStatus: 'Shortlisted' });
  await move(u)('book', { date: dayFromNow(3), time: '9:00 AM' });
  assert.equal((await move(u)('undo')).key, 'arrange');
  assert.equal(await Interview.countDocuments({ candidateSubmission: u }), 0);
  await move(u)('book', { date: dayFromNow(3), time: '9:00 AM' });
  await passes(u);
  step = await move(u)('noShow', { note: 'Was sick' });
  assert.deepEqual([step.label, step.why], ['Did not attend', 'Was sick']);
  step = await move(u)('rejected', { note: 'Did not come' });
  assert.deepEqual([step.label, step.reached, step.why], ['Rejected', 'noShow', 'Did not come']);
  assert.equal((await move(u)('undo')).key, 'noShow');
  assert.equal((await move(u)('withdrew', { note: 'Too far' })).why, 'Too far');
  assert.equal((await move(u)('back')).group, 'arrange');

  // The client arranged the interviews themselves: nothing is written down here, only how far it went
  const c = await newCv({ clientShortlistStatus: 'Shortlisted' });
  step = await move(c)('rejected', { note: 'No', after: 'Second Round' });
  assert.deepEqual([step.label, step.reached, step.round, step.why], ['Rejected', 'after', 'Second Round', 'No']);
  step = await move(c)('rejectedWhen', { after: 'First Round' });
  assert.deepEqual([step.reached, step.round, step.why], ['after', 'First Round', 'No']);
  assert.equal((await move(c)('rejectedWhen', { after: 'none' })).reached, 'before');
  assert.equal((await move(c)('undo')).reached, 'after');
  await refused(move(c)('rejectedWhen', { after: 'Tenth' }), /Choose the interview/);
  step = await move(c)('back');
  assert.deepEqual([step.key, step.round, (await read(c)).heldRound], ['arrange', 'First Round', null]);
  assert.equal((await move(c)('rejected')).reached, 'before');
  // One interview here, a second one at the client
  const d = await newCv({ clientShortlistStatus: 'Shortlisted' });
  await move(d)('book', { date: dayFromNow(1), time: '9:00 AM' });
  await passes(d);
  await move(d)('nextRound');
  step = await move(d)('rejected', { after: 'Second Round' });
  assert.deepEqual([step.reached, step.round], ['after', 'Second Round']);
  await refused(move(d)('rejectedWhen', { after: 'none' }), /already recorded/);
  assert.equal((await move(d)('rejectedWhen', { after: 'First Round' })).round, 'First Round');

  // Chosen by the client, but the candidate does not pick up
  const q = await newCv({ clientShortlistStatus: 'Shortlisted' });
  await refused(move(q)('answered'), /not possible/);
  step = await move(q)('notAnswering', { note: 'Called twice' });
  assert.deepEqual([step.label, step.group, step.why, urgency(step)], ['Candidate not answering', 'noAnswer', 'Called twice', 'noAnswer']);
  assert(step.since && step.can.includes('book') && step.can.includes('rejected') && !step.can.includes('notAnswering'));
  assert.equal(stepOnPosition(step, 'Lost').label, 'Rejected');
  assert.equal((await move(q)('answered')).label, 'Waiting for 1st interview slot');
  assert.equal((await move(q)('undo')).group, 'noAnswer');
  await move(q)('book', { date: dayFromNow(1), time: '9:00 AM' });
  await passes(q);
  assert.equal((await move(q)('nextRound')).label, 'Waiting for 2nd interview slot');
  await move(q)('notAnswering');
  assert.equal((await move(q)('withdrew')).label, 'Withdrew');
  assert.equal((await move(q)('back')).group, 'arrange');

  // Before the client answers
  const w = await newCv();
  assert.equal((await move(w)('onHold')).group, 'client');
  assert.equal((await move(w)('withdrew')).label, 'Withdrew');
  const n = await newCv();
  const before = await ext();
  assert.equal((await move(n)('notShortlisted')).label, 'Not shortlisted');
  assert.equal(await ext(), before);
  assert.equal((await move(n)('back')).label, 'Waiting for client');

  // An interview written down without a CV
  const alone = await Interview.create({
    interviewId: 'INT-T9', candidateName: 'No Cv', position: position.insertedId, jobOrderId: 'JO-T1', client: client.insertedId, clientName: 'Test Client',
    round: 'First Round', interviewDate: new Date(`${dayFromNow(-2)}T00:00:00Z`), interviewDateStr: dayFromNow(-2), interviewTime: '9:00 AM'
  });
  const solo = async (action, more) => (await moveCandidate({ interviewId: alone._id }, { action, ...more })).step;
  await refused(solo('offerSent'), /not possible/);
  assert.equal((await solo('nextRound')).round, 'Second Round');
  assert.equal((await solo('book', { date: dayFromNow(1), time: '9:00 AM' })).round, 'Second Round');

  // A lost or filled position leaves nobody waiting; one on hold changes nothing; reopening brings the step back
  const short = { clientShortlistStatus: 'Shortlisted' };
  const held = (round, more) => [{ round, interviewDate: new Date(), interviewDateStr: dayFromNow(-3), status: 'Completed', decision: 'Pending', ...more }];
  const on = (status, cv, all = []) => stepOnPosition(describeStep(cv, all), status);
  assert.equal(on('Lost', { sentToClient: true }).label, 'Not shortlisted');
  const out = (step) => [step.label, step.reached, step.round, step.why];
  assert.deepEqual(out(on('Lost', short)), ['Rejected', 'before', 'First Round', 'Position lost']);
  assert.deepEqual(out(on('Lost', short, held('First Round'))), ['Rejected', 'after', 'First Round', 'Position lost']);
  assert.deepEqual(out(on('Lost', short, held('First Round', { decision: 'Shortlisted' }))), ['Rejected', 'after', 'First Round', 'Position lost']);
  assert.deepEqual(out(on('Placed', short, held('Final Round'))), ['Rejected', 'after', 'Final Round', 'Position filled']);
  assert.equal(on('Placed', { ...short, offerStatus: 'Accepted' }).label, 'Offered');
  assert.equal(on('Lost', { ...short, isWithdrawn: true }).label, 'Withdrew');
  assert.equal(on('Hold', short, held('First Round')).label, 'Waiting for feedback');
  const late = await newCv();
  await Position.collection.updateOne({ _id: position.insertedId }, { $set: { status: 'Lost' } });
  step = await move(late)('shortlisted');
  assert.deepEqual([step.label, step.reached], ['Rejected', 'before']);
  assert((await read(late)).clientShortlistStatus === 'Shortlisted', 'the record itself is not changed');
  assert.equal(urgency(step), null);
  await Position.collection.updateOne({ _id: position.insertedId }, { $set: { status: 'A&P' } });
  assert.equal((await move(late)('undo')).label, 'Waiting for client');

  // What was recorded before this existed
  assert.equal(describeStep({ ...short, interviewOutcome: '1st Int. Shortlisted' }, []).round, 'Second Round');
  assert.deepEqual(out(describeStep({ ...short, interviewOutcome: 'Rejected – Final Interview' }, [])), ['Rejected', 'after', 'Final Round', '']);
  assert.deepEqual([describeStep({ ...short, offerStatus: 'Joined' }).label, describeStep({ ...short, offerStatus: 'Joined' }).why], ['Offered', 'Signed']);
  console.log('All candidate step checks passed.');
}

run()
  .catch(err => { console.error(err); process.exitCode = 1; })
  .finally(async () => {
    if (mongoose.connection.name?.startsWith('capacity_planner_autotest_steps_')) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
