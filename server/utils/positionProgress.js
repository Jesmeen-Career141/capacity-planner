const { DAY_MS } = require('./weeks');

const CLOSED_STATUSES = ['Placed', 'Lost', 'Hold'];
const PARKED_STATUSES = ['Fence', 'Paused'];
const QUIET_DAYS = 14;        // a set older than this with no news needs a look
const ENOUGH_IN_PROCESS = 3;  // with this many candidates still going, a quiet set is fine
const MANY_CVS = 10;

const isOut = (cv) => cv.isWithdrawn || cv.offerStatus === 'Declined' || /^(Rejected|Withdrawn)/.test(cv.interviewOutcome || '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * Says in plain words where a position stands.
 * There is no score and no advice: the team decides the ranking and who gives it how much time.
 */
function describeProgress({ position, cvs, sets, interviews, shared = 0, onBoardThisWeek, now = new Date() }) {
  const counted = cvs.filter(cv => cv.internalShortlistStatus !== 'Rejected');
  const chosen = cvs.filter(cv => cv.clientShortlistStatus === 'Shortlisted');
  const inProcess = chosen.filter(cv => !isOut(cv)).length;
  const upcoming = interviews
    .filter(i => ['Scheduled', 'Rescheduled'].includes(i.status) && i.interviewDate >= new Date(now.getTime() - DAY_MS))
    .sort((a, b) => a.interviewDate - b.interviewDate);
  const interviewed = new Set(interviews.filter(i => i.status === 'Completed').map(i => String(i.candidateSubmission))).size;
  const lastSentAt = sets.reduce((last, s) => (s.sentToClientAt > last ? s.sentToClientAt : last), null);
  const daysSinceSent = lastSentAt ? Math.floor((now - lastSentAt) / DAY_MS) : null;
  const hasTa = Boolean(position.assignee && position.assignee.status !== 'Left')
    || (position.parallelAssignees || []).some(ta => ta && ta.status !== 'Left');

  const good = [];
  if (upcoming.length) good.push(`${plural(upcoming.length, 'interview')} booked`);
  if (interviewed) good.push(`${interviewed} interviewed`);
  if (inProcess) good.push(`${inProcess} chosen and still in process`);

  const problems = [];
  if (!hasTa) problems.push(position.assignee ? 'The TA has left' : 'No TA');
  if (!counted.length) problems.push(shared ? `${plural(shared, 'CV')} shared by the TA, no set added` : 'No CVs sent yet');
  else if (!inProcess && chosen.length) problems.push('Everyone the client chose is out');
  else if (!chosen.length && counted.length >= MANY_CVS) problems.push(`${counted.length} CVs sent, nobody chosen`);
  if (daysSinceSent !== null && daysSinceSent > QUIET_DAYS && inProcess < ENOUGH_IN_PROCESS) {
    problems.push(`${daysSinceSent} days since the last set`);
  }

  const parked = PARKED_STATUSES.includes(position.status);

  return {
    position: position._id,
    needsAttention: !parked && problems.length > 0,
    isMoving: good.length > 0,
    good,
    problems: parked ? [] : problems,
    inProcess,
    interviewed,
    nextInterview: upcoming[0]?.interviewDate || null,
    lastSentAt,
    onBoardThisWeek
  };
}

module.exports = { describeProgress, CLOSED_STATUSES };
