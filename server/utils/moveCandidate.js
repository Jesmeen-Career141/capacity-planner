const { Interview, MODE_VALUES } = require('../models/Interview');
const CandidateSubmission = require('../models/CandidateSubmission');
const Position = require('../models/Position');
const PositionAttempt = require('../models/PositionAttempt');
const { getNextSequence } = require('../models/ActivityCounter');
const { parseDay } = require('./weeks');
const { syncPositionCvCounts } = require('./cvSync');
const { describeStep, stepOnPosition, latestInterview, ROUNDS } = require('./candidateStep');

const CV_FIELDS = ['sentToClient', 'sentToClientDate', 'clientShortlistStatus', 'clientShortlistDate', 'clientFeedback', 'interviewOutcome', 'interviewOutcomeDate', 'heldRound', 'notAnsweringSince', 'notAnsweringRound', 'notAnsweringNote',
  'isWithdrawn', 'withdrawalDate', 'withdrawalReason', 'withdrawalExplanation', 'isPlaced', 'placementDate', 'offerStatus', 'offerDate', 'joiningDate'];
const INTERVIEW_FIELDS = ['interviewDate', 'interviewDateStr', 'interviewTime', 'interviewMode', 'status', 'decision', 'decisionDate', 'feedback',
  'candidateConfirmed', 'candidateFeedback', 'nextInterviewRound', 'rescheduleHistory'];
const REJECTED = { 'First Round': 'Rejected – 1st Interview', 'Second Round': 'Rejected – 2nd Interview', 'Third Round': 'Rejected – 3rd Interview', 'Final Round': 'Rejected – Final Interview' };
const PASSED = { 'First Round': '1st Int. Shortlisted', 'Second Round': '2nd Int. Shortlisted', 'Third Round': '2nd Int. Shortlisted' };

const problem = (message, status = 400) => Object.assign(new Error(message), { status });
const keep = (doc, fields) => Object.fromEntries(fields.map(f => [f, doc.toObject()[f] ?? null]));
const text = (value) => String(value ?? '').trim();

// The day that was filled in, or today when it was left empty
function dayOr(value, now) {
  if (!value) return now;
  const day = parseDay(value);
  if (!day) throw problem('That is not a real date.');
  return day;
}

const interviewsOf = (cv, interview) => cv
  ? Interview.find({ candidateSubmission: cv._id })
  : Interview.find({ candidateSubmission: null, position: interview.position, candidateName: interview.candidateName });

/**
 * Moves one candidate to the next step. The CV record and the interview are changed together here,
 * so the two can no longer disagree.
 * @param target  { cvId } or { interviewId } (an interview written down without a CV)
 * @param move    { action, date, time, mode, round, note, candidateFeedback, after }  (after: the last interview before a rejection, 'none' or a round)
 */
async function moveCandidate(target, move, by = 'Coordinator') {
  let interview = target.interviewId ? await Interview.findById(target.interviewId) : null;
  const cvId = target.cvId || interview?.candidateSubmission;
  const cv = cvId ? await CandidateSubmission.findById(cvId) : null;
  if (!cv && !interview) throw problem('Candidate not found.', 404);
  if (cv) {
    const attempt = await PositionAttempt.findById(cv.attempt).select('status').lean();
    if (attempt && attempt.status !== 'Active') throw problem('This is from an older, closed round of recruiting, so it cannot be changed.', 403);
  }

  const all = await interviewsOf(cv, interview);
  const current = latestInterview(all);
  const main = cv || current;
  if (move.action === 'undo') return undo(cv, main);

  const before = describeStep(cv, all);
  // "back" corrects a candidate who is out by mistake, so it is only for them
  const allowed = before.group === 'out' ? ['back', ...(before.canCorrect ? ['rejectedWhen'] : [])] : before.can;
  if (!allowed.includes(move.action)) throw problem(`This candidate is now at "${before.label}", so that is not possible. Refresh the page and look again.`, 409);
  if (!cv && move.action === 'offerSent') throw problem('Add this person\'s CV to a set first. Then the offer can be recorded.');

  const last = {
    cv: cv && keep(cv, CV_FIELDS),
    interviewId: current?._id || null,
    interview: current && keep(current, INTERVIEW_FIELDS),
    createdId: null,
    at: new Date()
  };
  const note = text(move.note);
  const now = new Date();
  let changed = current;
  const outcome = (value) => { if (cv) { cv.interviewOutcome = value; cv.interviewOutcomeDate = now; } };
  const decide = (value) => {
    if (!current) return;
    current.decision = value;
    current.decisionDate = now;
    if (['Scheduled', 'Rescheduled'].includes(current.status)) current.status = 'Completed';
    if (note) current.feedback = note;
  };

  // Any other change means the candidate was reached, or it no longer matters
  if (cv) Object.assign(cv, { notAnsweringSince: null, notAnsweringRound: null, notAnsweringNote: null });

  switch (move.action) {
    case 'notAnswering':
      Object.assign(cv, { notAnsweringSince: now, notAnsweringRound: before.round, notAnsweringNote: note || null });
      break;
    case 'answered':
      break;

    case 'shortlisted':
    case 'notShortlisted':
    case 'onHold':
      cv.sentToClient = true;
      cv.clientShortlistStatus = { shortlisted: 'Shortlisted', notShortlisted: 'Rejected', onHold: 'Client Review' }[move.action];
      cv.clientShortlistDate = now;
      if (note) cv.clientFeedback = note;
      if (move.action === 'shortlisted') outcome('In Progress');
      break;

    case 'book': {
      const day = parseDay(move.date);
      if (!day) throw problem('Choose the interview date.');
      if (!text(move.time)) throw problem('Enter the interview time.');
      if (move.mode && !MODE_VALUES.includes(move.mode)) throw problem('Choose Online, Onsite or Telephone.');
      const round = before.key === 'arrange' ? (move.round || before.round) : current.round;
      if (!ROUNDS.includes(round)) throw problem('Choose the interview round.');
      if (before.key === 'arrange') {
        if (all.some(i => i.round === round)) throw problem(`The ${round.toLowerCase()} is already recorded. Choose a later round.`);
        changed = await newInterview(cv, current, { ...move, day, round, note, by });
        last.createdId = changed._id;
      } else {
        current.rescheduleHistory.push({
          previousDate: current.interviewDate, previousDateStr: current.interviewDateStr, previousTime: current.interviewTime,
          newDate: day, newDateStr: move.date, newTime: text(move.time), reason: note || before.why || 'New date', rescheduledBy: by
        });
        Object.assign(current, { interviewDate: day, interviewDateStr: move.date, interviewTime: text(move.time), status: 'Rescheduled', decision: 'Pending' });
        if (move.mode) current.interviewMode = move.mode;
      }
      break;
    }
    case 'note': // what the candidate said about the interview, and what the client said so far
      if (!text(move.candidateFeedback) && !note) throw problem('Write the feedback first.');
      if (text(move.candidateFeedback)) current.candidateFeedback = text(move.candidateFeedback);
      if (note) current.feedback = note;
      break;
    case 'noShow':
    case 'needsDate':
      current.status = move.action === 'noShow' ? 'No Show' : 'Cancelled';
      if (note) current.feedback = note;
      break;

    case 'nextRound':
      decide('Shortlisted');
      outcome(PASSED[current.round] || 'In Progress');
      current.nextInterviewRound = ROUNDS.includes(move.round) && ROUNDS.indexOf(move.round) > ROUNDS.indexOf(current.round) ? move.round : null;
      break;
    case 'rejected':
    case 'rejectedWhen': { // corrects when it happened; the rejection itself stays
      const after = (cv && move.after) || current?.round || 'none';
      if (after !== 'none' && !ROUNDS.includes(after)) throw problem('Choose the interview.');
      if (current && ROUNDS.indexOf(after) < ROUNDS.indexOf(current.round)) throw problem(`The ${current.round.toLowerCase()} is already recorded, so it cannot be before that.`);
      if (current && after === current.round && move.action === 'rejected') decide('Rejected');
      if (cv) {
        outcome(after === 'none' ? REJECTED['First Round'] : REJECTED[after]);
        // A later interview than the ones written down here was arranged by the client
        cv.heldRound = after !== 'none' && after !== current?.round ? after : null;
        if (move.action === 'rejected') {
          if (note) cv.clientFeedback = note;
          cv.offerStatus = '';
        }
      }
      break;
    }

    case 'offerSent':
      if (before.key !== 'selected') decide('Shortlisted');
      outcome('Selected');
      Object.assign(cv, { offerStatus: 'Offered', offerDate: dayOr(move.date, now) });
      break;
    case 'offerAccepted':
      Object.assign(cv, { offerStatus: 'Accepted', isPlaced: true, placementDate: dayOr(move.date, now) });
      break;
    case 'offerDeclined':
      Object.assign(cv, { offerStatus: 'Declined', isPlaced: false, placementDate: null, withdrawalExplanation: note });
      break;

    case 'withdrew':
      if (cv) {
        Object.assign(cv, { isWithdrawn: true, withdrawalDate: now, withdrawalReason: 'Candidate withdrew', withdrawalExplanation: note });
        if (cv.clientShortlistStatus === 'Shortlisted') outcome('Withdrawn');
        cv.offerStatus = '';
      }
      if (current && !['Completed'].includes(current.status)) current.status = 'Withdrew';
      if (current && !cv) current.decision = 'Dropped';
      break;

    case 'back': // out by mistake, or the client changed their mind: back to the step before
      if (cv) {
        Object.assign(cv, { isWithdrawn: false, withdrawalDate: null, withdrawalReason: null, withdrawalExplanation: '', heldRound: null });
        if (cv.offerStatus === 'Declined') cv.offerStatus = 'Offered';
        else if (cv.clientShortlistStatus === 'Rejected') { cv.clientShortlistStatus = 'Pending'; cv.clientShortlistDate = null; }
        else if (cv.clientShortlistStatus === 'Shortlisted') {
          const passed = latestInterview(all.filter(i => i.decision === 'Shortlisted'));
          outcome(PASSED[passed?.round] || 'In Progress');
        }
      }
      if (current && (current.status === 'Withdrew' || ['Rejected', 'Dropped'].includes(current.decision))) {
        if (current.status === 'Withdrew') current.status = 'Cancelled';
        current.decision = 'Pending';
      }
      break;

    default: throw problem('Unknown change.');
  }

  if (changed) {
    changed.auditTrail.push({ action: move.action, changedBy: by, changedAt: now, details: [`From "${before.label}"`, note].filter(Boolean).join('. ') });
  }
  main.lastMove = last;
  main.markModified('lastMove');
  if (cv) await cv.save();
  if (changed) await changed.save();
  if (cv) await syncPositionCvCounts(cv.position);
  return result(cv, main);
}

async function newInterview(cv, current, { day, date, time, mode, round, note, by }) {
  const from = cv || current;
  const position = await Position.findById(from.position).populate('client', 'clientName');
  if (!position) throw problem('Position not found.', 404);
  const attempt = cv?.attempt ? await PositionAttempt.findById(cv.attempt).lean() : null;
  return new Interview({
    interviewId: await getNextSequence('interview', 'INT-', 4),
    candidateSubmission: cv?._id || null,
    candidateName: cv?.unverifiedLabel || current?.candidateName || cv?.originalFileName?.replace(/\.[^.]+$/, '') || 'Candidate',
    contactNumber: current?.contactNumber || '',
    email: current?.email || '',
    taName: current?.taName || '',
    position: position._id,
    jobOrderId: position.jobOrderId,
    client: position.client?._id,
    clientName: position.client?.clientName || 'Unknown Client',
    positionName: position.position,
    attempt: attempt?._id || null,
    attemptId: attempt?.attemptId || null,
    attemptNumber: attempt?.attemptNumber || null,
    submissionSet: cv?.submissionSet || null,
    submissionSetId: cv?.submissionSetId || null,
    sourcingTA: cv?.sourcedBy || cv?.submittedBy || current?.sourcingTA || null,
    interviewCoordinator: position.assignee || null,
    round,
    roundSequence: ROUNDS.indexOf(round) + 1,
    interviewDate: day,
    interviewDateStr: date,
    interviewTime: text(time),
    interviewMode: mode || 'Online',
    schedulingNotes: note,
    createdBy: by
  });
}

async function undo(cv, main) {
  const last = main.lastMove;
  if (!last) throw problem('There is nothing to undo.');
  if (last.createdId) await Interview.deleteOne({ _id: last.createdId });
  if (last.interviewId && last.interview) {
    const interview = String(main._id) === String(last.interviewId) ? main : await Interview.findById(last.interviewId);
    if (interview) {
      interview.set(last.interview);
      interview.auditTrail.push({ action: 'undo', changedBy: 'Undo', details: 'The last change was undone' });
      if (interview !== main) await interview.save();
    }
  }
  if (cv && last.cv) cv.set(last.cv);
  main.lastMove = null;
  await main.save();
  if (cv) await syncPositionCvCounts(cv.position);
  return result(cv, main);
}

async function result(cv, main) {
  const [interviews, position] = await Promise.all([interviewsOf(cv, main).lean(), Position.findById(main.position).select('status').lean()]);
  return { cvId: cv?._id || null, interviewId: cv ? null : main._id, step: stepOnPosition(describeStep(cv?.toObject(), interviews), position?.status) };
}

module.exports = { moveCandidate };
