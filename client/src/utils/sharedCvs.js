/**
 * The shared CVs that did not go to the client. Every CV in the planner was shared by a TA first, so it
 * already counts as one shared CV, on the date of its set. The numbers written down from the TAs' emails
 * include those same CVs, so they are taken off here: what is left was shared, but not sent.
 * Without this, "CVs shared" could be lower than "Int shortlist": not every email was written down, and
 * a CV can be shared in one month and sent in the next.
 */
export function sharedNotSent(cvs, shares) {
  const left = shares.map(s => ({ ...s })).sort((a, b) => new Date(a.date) - new Date(b.date));
  const byPosition = Map.groupBy(left, s => s.positionId);
  const inOrder = [...cvs].sort((a, b) => Number(!a.taId) - Number(!b.taId) || new Date(a.date) - new Date(b.date));
  inOrder.forEach(cv => {
    const from = (byPosition.get(cv.positionId) || []).filter(s => s.count > 0 && (!cv.taId || s.taId === cv.taId));
    // The last email before the set went out, or else the first one after it
    const email = from.findLast(s => new Date(s.date) <= new Date(cv.date)) || from[0];
    if (email) email.count -= 1;
  });
  return left.filter(s => s.count > 0);
}
