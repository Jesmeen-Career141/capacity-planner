const mongoose = require('mongoose');
const WeeklyRanking = require('../models/WeeklyRanking');
const WeeklyAllocation = require('../models/WeeklyAllocation');
const Position = require('../models/Position');
const CandidateSubmission = require('../models/CandidateSubmission');
const SubmissionSet = require('../models/SubmissionSet');
const { Interview } = require('../models/Interview');
const TA = require('../models/TA');
const TaShare = require('../models/TaShare');
const liveEvents = require('../utils/liveEvents');
const { parseDay, mondayOf } = require('../utils/weeks');
const { describeProgress, CLOSED_STATUSES } = require('../utils/positionProgress');

const dayPositions = (week) => Object.values(week.days || {})
  .flatMap(day => [day?.position, day?.position2, ...(day?.addOns || [])])
  .filter(Boolean)
  .map(String);

// GET /api/rankings?week=YYYY-MM-DD  (the Monday)
async function getRankings(req, res) {
  try {
    const week = parseDay(req.query.week);
    if (!week) return res.status(400).json({ error: 'week must look like 2026-12-14' });
    const weekStart = mondayOf(week);
    const [rankings, allocations] = await Promise.all([
      WeeklyRanking.find({ weekStart }).select('ta positions').lean(),
      WeeklyAllocation.find({ weekStart }).select('ta days').lean()
    ]);
    res.json({
      week: weekStart.toISOString().slice(0, 10),
      rankings,
      board: allocations.map(a => ({ ta: a.ta, positions: [...new Set(dayPositions(a))] }))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// PUT /api/rankings  { week, ta, positions: [ids in order] }
async function saveRanking(req, res) {
  try {
    const { week, ta, positions } = req.body || {};
    const day = parseDay(week);
    if (!day) return res.status(400).json({ error: 'week must look like 2026-12-14' });
    if (!mongoose.isValidObjectId(ta) || !await TA.exists({ _id: ta })) {
      return res.status(400).json({ error: 'Choose a TA.' });
    }
    if (!Array.isArray(positions) || positions.some(id => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ error: 'positions must be a list of positions.' });
    }
    if (new Set(positions).size !== positions.length) {
      return res.status(400).json({ error: 'A position can have only one rank.' });
    }
    if (await Position.countDocuments({ _id: { $in: positions } }) !== positions.length) {
      return res.status(400).json({ error: 'One of these positions no longer exists.' });
    }
    const saved = await WeeklyRanking.findOneAndUpdate(
      { weekStart: mondayOf(day), ta },
      { $set: { positions } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).select('ta positions').lean();
    liveEvents.emit('weeklyAllocations:changed');
    res.json(saved);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// GET /api/position-progress : where every open position stands
async function getPositionProgress(req, res) {
  try {
    const positions = await Position.find({ status: { $nin: CLOSED_STATUSES } })
      .select('status assignee parallelAssignees')
      .populate('assignee', 'status')
      .populate('parallelAssignees', 'status')
      .lean();
    const only = { position: { $in: positions.map(p => p._id) } };
    const [cvs, sets, interviews, shares, allocations] = await Promise.all([
      CandidateSubmission.find(only).select('position internalShortlistStatus clientShortlistStatus isWithdrawn interviewOutcome offerStatus').lean(),
      SubmissionSet.find(only).select('position sentToClientAt').lean(),
      Interview.find(only).select('position candidateSubmission status interviewDate').lean(),
      TaShare.find(only).select('position count').lean(),
      WeeklyAllocation.find({ weekStart: mondayOf(new Date()) }).select('days').lean()
    ]);
    const group = (rows) => rows.reduce((map, row) => {
      const key = String(row.position);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
      return map;
    }, new Map());
    const [cvsBy, setsBy, interviewsBy, sharesBy] = [cvs, sets, interviews, shares].map(group);
    const onBoard = new Set(allocations.flatMap(dayPositions));
    res.json(positions.map(position => {
      const id = String(position._id);
      return describeProgress({
        position,
        cvs: cvsBy.get(id) || [],
        sets: setsBy.get(id) || [],
        interviews: interviewsBy.get(id) || [],
        shared: (sharesBy.get(id) || []).reduce((sum, s) => sum + s.count, 0),
        onBoardThisWeek: onBoard.has(id)
      });
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { getRankings, saveRanking, getPositionProgress };
