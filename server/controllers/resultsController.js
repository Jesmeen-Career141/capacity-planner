const CandidateSubmission = require('../models/CandidateSubmission');
const { Interview } = require('../models/Interview');
const TaShare = require('../models/TaShare');

const positionFields = {
  path: 'position',
  select: 'position jobOrderId client status',
  populate: { path: 'client', select: 'clientName' }
};
const positionInfo = (p) => ({
  positionId: p._id,
  position: p.position,
  jobOrderId: p.jobOrderId,
  clientId: p.client?._id || null,
  client: p.client?.clientName || 'No client',
  isOpen: !['Placed', 'Lost', 'Hold'].includes(p.status)
});

// GET /api/results : one row per CV and per "CVs shared" entry. The page filters and adds them up.
async function getResults(req, res) {
  try {
    const [cvs, interviews, shares] = await Promise.all([
      CandidateSubmission.find()
        .select('unverifiedLabel position sourcedBy submissionSet sentToClientDate uploadedAt internalShortlistStatus clientShortlistStatus interviewOutcome heldRound clientFeedback isWithdrawn withdrawalDate withdrawalReason withdrawalExplanation isPlaced offerStatus')
        .populate(positionFields)
        .populate('sourcedBy', 'name')
        .populate('submissionSet', 'setNumber sentToClientAt')
        .lean(),
      Interview.find().select('candidateSubmission status round interviewDate decision feedback').sort({ interviewDate: 1 }).lean(),
      TaShare.find().populate(positionFields).populate('ta', 'name').lean()
    ]);

    const interviewsBy = new Map();
    interviews.forEach(i => {
      const key = String(i.candidateSubmission);
      if (!interviewsBy.has(key)) interviewsBy.set(key, []);
      interviewsBy.get(key).push({ round: i.round, date: i.interviewDate, status: i.status, decision: i.decision, feedback: i.feedback || '' });
    });

    res.json({
      cvs: cvs.filter(cv => cv.position).map(cv => {
        const rounds = interviewsBy.get(String(cv._id)) || [];
        const withdrewAtInterview = rounds.some(r => r.status === 'Withdrew');
        return {
          _id: cv._id,
          name: cv.unverifiedLabel || 'Name not entered',
          ...positionInfo(cv.position),
          taId: cv.sourcedBy?._id || null,
          ta: cv.sourcedBy?.name || null,
          set: cv.submissionSet?.setNumber || null,
          date: cv.submissionSet?.sentToClientAt || cv.sentToClientDate || cv.uploadedAt,
          int: cv.internalShortlistStatus !== 'Rejected',
          ext: cv.clientShortlistStatus === 'Shortlisted',
          rejected: cv.clientShortlistStatus === 'Rejected',
          outcome: cv.interviewOutcome || '',
          feedback: cv.clientFeedback || '',
          interviews: rounds,
          heldRound: cv.heldRound || null, // interviewed, arranged by the client
          withdrew: Boolean(cv.isWithdrawn || withdrewAtInterview || cv.interviewOutcome === 'Withdrawn'),
          withdrawReason: cv.withdrawalExplanation || cv.withdrawalReason || '',
          placed: cv.offerStatus ? ['Accepted', 'Joined'].includes(cv.offerStatus) : Boolean(cv.isPlaced || cv.interviewOutcome === 'Selected')
        };
      }),
      shares: shares.filter(s => s.position && s.ta).map(s => ({
        _id: s._id, ...positionInfo(s.position), taId: s.ta._id, ta: s.ta.name, date: s.sharedOn, count: s.count
      }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { getResults };
