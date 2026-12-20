const WeeklyAllocation = require('../models/WeeklyAllocation');
const Position = require('../models/Position');
const SubmissionSet = require('../models/SubmissionSet');
const CandidateSubmission = require('../models/CandidateSubmission');
const JobDescription = require('../models/JobDescription');
const WeeklyRanking = require('../models/WeeklyRanking');
const { DAY_MS, mondayOf } = require('../utils/weeks');
const { CLOSED_STATUSES } = require('../utils/positionProgress');

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// GET /api/my-work?month=YYYY-MM
// The TA always comes from the login, never from the request, so nobody can ask for someone else's work.
async function getMyWork(req, res) {
  try {
    const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(req.query.month || '');
    if (!match) return res.status(400).json({ error: 'month must look like 2026-12' });
    if (!req.user.ta) return res.json({ ta: null, days: [], positions: [] });

    const taId = req.user.ta._id;
    const monthStart = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
    const monthEnd = new Date(Date.UTC(Number(match[1]), Number(match[2]), 1)); // first day of next month

    // A week that started up to 6 days earlier can still reach into this month
    const weeks = await WeeklyAllocation.find({
      ta: taId,
      weekStart: { $gt: new Date(monthStart.getTime() - 7 * DAY_MS), $lt: monthEnd }
    }).lean();

    const days = [];
    const onBoard = new Set();
    for (const week of weeks) {
      DAY_KEYS.forEach((key, index) => {
        const date = new Date(week.weekStart.getTime() + index * DAY_MS);
        if (date < monthStart || date >= monthEnd) return;
        const day = week.days?.[key] || {};
        const main = [...new Set([day.position, day.position2].filter(Boolean).map(String))];
        const addOns = [...new Set((day.addOns || []).filter(Boolean).map(String))];
        const leave = day.leave?.type || null;
        if (!main.length && !addOns.length && !leave) return;
        [...main, ...addOns].forEach(id => onBoard.add(id));
        days.push({ date: date.toISOString().slice(0, 10), main, addOns, leave });
      });
    }
    days.sort((a, b) => a.date.localeCompare(b.date));

    // This week's order, set by the team lead: the first one is priority 1
    const weekStart = mondayOf(new Date());
    const ranking = await WeeklyRanking.findOne({ ta: taId, weekStart }).lean();

    const positions = await Position.find({
      $or: [
        { status: { $nin: CLOSED_STATUSES }, $or: [{ assignee: taId }, { parallelAssignees: taId }] },
        { _id: { $in: [...onBoard] } },
        { _id: { $in: ranking?.positions || [] }, status: { $nin: CLOSED_STATUSES } }
      ]
    })
      .select('jobOrderId position pLevel status client assignee parallelAssignees dateAssigned expectedCloseDate packageRange salary cvCount extShortlistCount')
      .populate('client', 'clientName')
      .lean();

    const sets = await SubmissionSet.find({ position: { $in: positions.map(p => p._id) } })
      .select('position setNumber setSequence sentToClientAt cvCount')
      .sort({ setSequence: 1 })
      .lean();

    // A set holds the CVs of everyone on the position, so say whose they are
    const cvs = await CandidateSubmission.find({ submissionSet: { $in: sets.map(s => s._id) } })
      .select('submissionSet sourcedBy').populate('sourcedBy', 'name').lean();
    const foundIn = (setId) => {
      const people = new Map();
      cvs.filter(cv => cv.sourcedBy && String(cv.submissionSet) === String(setId)).forEach(({ sourcedBy: ta }) => {
        const key = String(ta._id);
        if (!people.has(key)) people.set(key, { name: ta.name, count: 0, me: key === String(taId) });
        people.get(key).count += 1;
      });
      return [...people.values()];
    };

    const withJd = new Set((await JobDescription.find({
      position: { $in: positions.map(p => p._id) },
      $or: [{ text: { $ne: '' } }, { 'files.0': { $exists: true } }]
    }).distinct('position')).map(String));

    // Closed positions drop out, and the rest move up so the numbers have no gaps
    const open = new Set(positions.filter(p => !CLOSED_STATUSES.includes(p.status)).map(p => String(p._id)));
    const rankedIds = (ranking?.positions || []).map(String).filter(id => open.has(id));

    const mine = (p) => String(p.assignee) === String(taId)
      ? 'Main'
      : (p.parallelAssignees || []).some(id => String(id) === String(taId)) ? 'Parallel' : null;

    res.json({
      ta: { _id: taId, name: req.user.ta.name },
      days,
      rankingWeek: weekStart.toISOString().slice(0, 10),
      positions: positions.map(p => ({
        _id: p._id,
        jobOrderId: p.jobOrderId,
        position: p.position,
        client: p.client?.clientName || '',
        pLevel: p.pLevel,
        status: p.status,
        assignedAs: CLOSED_STATUSES.includes(p.status) ? null : mine(p),
        dateAssigned: p.dateAssigned,
        expectedCloseDate: p.expectedCloseDate,
        packageRange: p.packageRange || '',
        salary: p.salary || null,
        intShortlist: p.cvCount,
        extShortlist: p.extShortlistCount,
        rank: rankedIds.indexOf(String(p._id)) + 1 || null,
        hasJd: withJd.has(String(p._id)),
        sets: sets
          .filter(s => String(s.position) === String(p._id))
          .map(s => ({ _id: s._id, setNumber: s.setNumber, sentToClientAt: s.sentToClientAt, cvCount: s.cvCount, foundBy: foundIn(s._id) }))
      })).sort((a, b) => (a.rank || 999) - (b.rank || 999) || a.pLevel.localeCompare(b.pLevel) || a.client.localeCompare(b.client))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { getMyWork };
