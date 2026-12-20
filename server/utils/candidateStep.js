const ROUNDS = ['First Round', 'Second Round', 'Third Round', 'Final Round'];
const SHORT = { 'First Round': '1st', 'Second Round': '2nd', 'Third Round': '3rd', 'Final Round': 'final' };
const slotFor = (round) => `Waiting for ${SHORT[round]} interview slot`;
const roundNumber = (round) => ROUNDS.indexOf(round) + 1;
// The date in Sri Lanka, where the team works, whatever clock the server uses
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());

// The interview that matters now: the highest round, and the newest one of that round
function latestInterview(interviews = []) {
  return [...interviews].sort((a, b) =>
    (b.roundSequence || roundNumber(b.round)) - (a.roundSequence || roundNumber(a.round)) ||
    new Date(b.interviewDate) - new Date(a.interviewDate))[0] || null;
}

// How far somebody came, for the note: "After 1st interview, 17 Dec"
function cameTo(round, interview) {
  if (!round) return {};
  if (interview?.status === 'No Show' && interview.round === round) return { reached: 'noShow', round, date: interview.interviewDateStr };
  const held = interview?.round === round && ['Completed', 'Scheduled', 'Rescheduled'].includes(interview.status) && interview.interviewDateStr <= today();
  return { reached: 'after', round, date: held ? interview.interviewDateStr : null };
}

/**
 * Where one candidate stands, as ONE simple status: the last thing that happened. Nothing new is stored
 * for it: it is read from what the CV record and its interviews already say, so old records get one too.
 * The round, the date and the reason come with it, and are shown as a note beside the status.
 *   group: client | arrange | noAnswer | interview | feedback | offer | out  (the filters on screen)
 *   from:  the last interview that is written down here: a rejection cannot be before it
 *   can:   the changes that make sense from here (see moveCandidate)
 */
function describeStep(cv, interviews = []) {
  const step = readStep(cv, interviews);
  if (!cv || step.group !== 'arrange') return step;
  // It is not the client who keeps us waiting, so it must not read like that
  if (cv.notAnsweringSince && cv.notAnsweringRound === step.round) {
    return { ...step, group: 'noAnswer', label: 'Candidate not answering', since: cv.notAnsweringSince, why: cv.notAnsweringNote || '', can: [step.can[0], 'answered', ...step.can.slice(1)] };
  }
  return { ...step, can: [step.can[0], 'notAnswering', ...step.can.slice(1)] };
}

function readStep(cv, interviews) {
  const latest = latestInterview(interviews);
  const step = (key, group, label, can, more = {}) => ({
    key, group, label, ...more,
    can: can.filter(move => cv || move !== 'offerSent') // an offer needs the CV record
  });
  const out = (key, label, why = '', more = {}) => step(key, 'out', label, [], { why, ...more });
  const held = latest && (latest.status === 'Completed' || latest.status === 'No Show');
  const withdrew = (why) => out('withdrew', 'Withdrew', why, held ? cameTo(latest.round, latest) : {});

  if (cv?.offerStatus === 'Declined') return withdrew(['Said no to the offer', cv.withdrawalExplanation].filter(Boolean).join(': '));
  const ownReason = cv?.withdrawalExplanation || (/^candidate withdrew$/i.test(cv?.withdrawalReason || '') ? '' : cv?.withdrawalReason) || '';
  if (cv && (cv.isWithdrawn || cv.interviewOutcome === 'Withdrawn')) return withdrew(ownReason);
  // Signed is the end of the road here. A few old records say "Joined": they signed too.
  if (['Accepted', 'Joined'].includes(cv?.offerStatus)) return step('accepted', 'offer', 'Offered', ['offerDeclined'], { why: 'Signed' });
  if (cv?.offerStatus === 'Offered') return step('offered', 'offer', 'Offered', ['offerAccepted', 'offerDeclined'], { date: cv.offerDate ? new Date(cv.offerDate).toISOString().slice(0, 10) : null });

  if (cv) {
    const client = cv.clientShortlistStatus || 'Pending';
    if (client === 'Rejected') return out('notChosen', 'Not shortlisted', cv.clientFeedback || '');
    if (client === 'Client Review' || client === 'Review') return step('onHold', 'client', 'Client has it on hold', ['shortlisted', 'notShortlisted', 'withdrew']);
    if (client !== 'Shortlisted') {
      return cv.sentToClient || cv.submissionSet || cv.setNumber
        ? step('waiting', 'client', 'Waiting for client', ['shortlisted', 'notShortlisted', 'onHold', 'withdrew'])
        : step('notSent', 'client', 'Not sent yet', ['withdrew']);
    }
  }

  const outcome = cv?.interviewOutcome || '';
  if (outcome.startsWith('Rejected')) {
    const round = { '1st': 'First Round', '2nd': 'Second Round', '3rd': 'Third Round', Final: 'Final Round' }[outcome.split(' ')[2]];
    const before = round === 'First Round' && !latest && !cv.heldRound;
    return out('rejected', 'Rejected', latest?.feedback || cv.clientFeedback || '', { ...(before ? { reached: 'before', round } : cameTo(round, latest)), from: latest?.round || null, canCorrect: true });
  }
  const selected = () => step('selected', 'offer', 'Offered', ['offerSent', 'rejected', 'withdrew'], { why: 'Offer in approval', from: latest?.round || null });
  if (cv?.offerStatus === 'In approval' || outcome === 'Selected') return selected();

  const arrange = (round) => step('arrange', 'arrange', slotFor(round), ['book', ...(round === 'First Round' ? [] : ['offerSent']), 'rejected', 'withdrew'], { round, from: latest?.round || null });
  // Rounds can also have been passed by hand on the CV, before any interview was written down
  const passedByHand = outcome.startsWith('2nd') ? 2 : outcome.startsWith('1st') ? 1 : 0;
  if (!latest) return arrange(ROUNDS[passedByHand]);

  const seq = latest.roundSequence || roundNumber(latest.round);
  const at = { from: latest.round, round: latest.round, date: latest.interviewDateStr, time: latest.interviewTime, mode: latest.interviewMode };
  if (latest.status === 'Withdrew' || latest.decision === 'Dropped') return withdrew(ownReason || latest.feedback || '');
  if (latest.decision === 'Rejected') return out('rejected', 'Rejected', latest.feedback || '', cameTo(latest.round, latest));
  if (latest.decision === 'Shortlisted') return seq >= 4 ? selected() : arrange(latest.nextInterviewRound || ROUNDS[seq]);
  if (passedByHand > seq || (passedByHand === seq && latest.status === 'Completed')) return arrange(ROUNDS[passedByHand]);

  const again = ['book', 'rejected', 'withdrew'];
  if (latest.status === 'No Show') return step('noShow', 'arrange', 'Did not attend', again, { ...at, why: latest.feedback || '' });
  if (latest.status === 'Cancelled' || latest.decision === 'Reschedule') return step('newDate', 'arrange', slotFor(latest.round), again, { ...at, why: latest.feedback || '' });

  const results = [...(seq < 4 ? ['nextRound'] : []), 'offerSent', 'rejected'];
  // Once the day is over, the interview counts as held: nobody has to say so
  if (latest.status === 'Completed' || latest.interviewDateStr < today()) {
    return step('feedback', 'feedback', 'Waiting for feedback', [...results, 'note', 'noShow', 'needsDate', 'withdrew'], {
      ...at, candidateFeedback: latest.candidateFeedback || '', why: latest.feedback || latest.candidateFeedback || ''
    });
  }
  const isToday = latest.interviewDateStr === today();
  return step('booked', 'interview', 'Interview booked', [...(isToday ? [...results, 'noShow'] : []), 'book', 'needsDate', 'withdrew'], at);
}

const CLOSED_WHY = { Lost: 'Position lost', Placed: 'Position filled' };

/**
 * The step, once the position is taken into account. When a position is lost or filled, nobody on it
 * is still waiting: whoever had no answer yet was not chosen. Only the shown step changes, not the record,
 * so reopening the position brings the old step back. `can` stays, to still record what really happened.
 * A position on hold may start again, so its candidates keep their step.
 */
function stepOnPosition(step, positionStatus) {
  const why = CLOSED_WHY[positionStatus];
  if (!why || step.key === 'notSent' || !['client', 'arrange', 'noAnswer', 'interview', 'feedback'].includes(step.group)) return step;
  const heldRound = roundNumber(step.round) - (step.key === 'feedback' ? 0 : 1);
  const closed = { ...step, group: 'out', why, closedByPosition: true };
  if (step.group === 'client') return { ...closed, key: 'notChosen', label: 'Not shortlisted' };
  return {
    ...closed, key: 'rejected', label: 'Rejected',
    reached: heldRound > 0 ? 'after' : 'before',
    round: ROUNDS[Math.max(0, heldRound - 1)],
    date: step.key === 'feedback' ? step.date : null
  };
}

// The order of work for the day: what cannot wait comes first
function urgency(step, day = today()) {
  if (step.key === 'booked' && step.date === day) return 'today';
  if (step.key === 'booked') return 'coming';
  if (step.key === 'feedback') return 'feedback';
  if (step.group === 'arrange' || step.group === 'noAnswer') return step.group;
  if (step.group === 'offer' && step.key !== 'accepted') return 'offer';
  return null;
}

module.exports = { describeStep, stepOnPosition, latestInterview, urgency, today, ROUNDS };
