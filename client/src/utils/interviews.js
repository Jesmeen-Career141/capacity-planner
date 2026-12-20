// How an earlier round ended. The candidate's newest interview shows their status instead.
export function roundResult(interview) {
  if (interview.decision === 'Shortlisted') return 'Went to the next round';
  if (interview.decision === 'Rejected') return 'Rejected';
  if (interview.decision === 'Dropped' || interview.status === 'Withdrew') return 'Withdrew';
  if (interview.status === 'No Show') return 'Did not attend';
  if (interview.status === 'Cancelled') return 'Did not happen';
  return 'Done';
}

// Our own file names end in "Career141"; that is not part of the person's name
export const personName = (name) => (name || '').replace(/[\s_-]*career\s*141(\s*\(?\d\)?)?(?=[\s_-]|$)[\s_-]*/gi, ' ').trim() || name;
