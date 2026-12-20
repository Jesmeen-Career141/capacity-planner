const WeeklyAllocation = require('../models/WeeklyAllocation');
const TA = require('../models/TA');
const Position = require('../models/Position');
const PositionHistory = require('../models/PositionHistory');
const liveEvents = require('../utils/liveEvents');

// Activation Date is now governed by the first CV Submission Set's sentToClientAt date
// (or manual override in Position Details), so TA Board allocation no longer sets activatedAt.
async function markPositionActivatedIfFirstTime(_positionId) {
  return;
}

const defaultDays = {
  mon: { position: null, position2: null, isAutoFilled: false },
  tue: { position: null, position2: null, isAutoFilled: false },
  wed: { position: null, position2: null, isAutoFilled: false },
  thu: { position: null, position2: null, isAutoFilled: false },
  fri: { position: null, position2: null, isAutoFilled: false },
  sat: { position: null, position2: null, isAutoFilled: false },
  sun: { position: null, position2: null, isAutoFilled: false }
};

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

const MAX_ADD_ONS_PER_DAY = 2;

const POPULATE_POSITION_PATHS = DAY_KEYS
  .flatMap(d => [`days.${d}.position`, `days.${d}.position2`, `days.${d}.addOns`])
  .join(' ');

// ---- UTC‑based helpers ----
function getMondayOfWeek(date) {
  const d = new Date(date);
  const day = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day));
  d.setUTCHours(0, 0, 0, 0);
  return d;
}
function addDays(date, n) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}
function toISODate(date) {
  return date.toISOString().split('T')[0];
}

// Helper to sort active TAs by custom order ascending, falling back to name ascending and _id
function sortTAsByCustomOrder(taA, taB) {
  const orderA = typeof taA.order === 'number' ? taA.order : Infinity;
  const orderB = typeof taB.order === 'number' ? taB.order : Infinity;
  if (orderA !== orderB) return orderA - orderB;
  const nameComp = (taA.name || '').localeCompare(taB.name || '');
  if (nameComp !== 0) return nameComp;
  return String(taA._id).localeCompare(String(taB._id));
}

// ---- Existing getGridForWeek (now uses UTC helpers) ----
async function getGridForWeek(req, res) {
  try {
    const { weekStart, weekEnd } = req.query;

    if (!weekStart || !weekEnd) {
      return res.status(400).json({ error: 'weekStart and weekEnd query parameters are required' });
    }

    const start = new Date(weekStart);
    const end = new Date(weekEnd);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ error: 'Invalid Date format for weekStart or weekEnd' });
    }

    const rawActiveTAs = await TA.find({ status: 'Active' });
    const activeTAs = rawActiveTAs.slice().sort(sortTAsByCustomOrder);
    const taIds = activeTAs.map(ta => ta._id);

    const existing = await WeeklyAllocation.find({ weekStart: start, ta: { $in: taIds } });
    const existingTaIds = existing.map(doc => doc.ta.toString());

    const missingTaIds = taIds.filter(id => !existingTaIds.includes(id.toString()));

    if (missingTaIds.length > 0) {
      const docs = missingTaIds.map(taId => ({
        ta: taId,
        weekStart: start,
        weekEnd: end,
        days: defaultDays,
      }));
      await WeeklyAllocation.insertMany(docs);
    }

    const grid = await WeeklyAllocation.find({ weekStart: start, ta: { $in: taIds } })
      .populate('ta', 'name status')
      .populate({
        path: POPULATE_POSITION_PATHS,
        select: 'jobOrderId position pLevel lsCount cvCount packageRange salary client',
        populate: {
          path: 'client',
          select: 'clientName'
        }
      });

    const orderedGrid = activeTAs.map(ta => {
      return grid.find(doc => doc.ta._id.toString() === ta._id.toString()) || null;
    }).filter(Boolean);

    res.json(orderedGrid);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// ---- getGridBatch: batch get for multiple weeks with row insertion (UTC) ----
async function getGridBatch(req, res) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate required' });
    }

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ error: 'Invalid date format' });
    }

    const rawActiveTAs = await TA.find({ status: 'Active' });
    const activeTAs = rawActiveTAs.slice().sort(sortTAsByCustomOrder);
    const taIds = activeTAs.map(ta => ta._id);

    const weeks = [];
    let cursor = getMondayOfWeek(start);
    while (cursor <= end) {
      const weekEnd = addDays(cursor, 6);
      weeks.push({ weekStart: new Date(cursor), weekEnd });
      cursor = addDays(cursor, 7);
    }

    const bulkOps = [];
    for (const week of weeks) {
      const existing = await WeeklyAllocation.find({
        weekStart: week.weekStart,
        ta: { $in: taIds }
      }).select('ta');
      const existingTaIds = existing.map(doc => doc.ta.toString());

      const missingTaIds = taIds.filter(id => !existingTaIds.includes(id.toString()));

      for (const taId of missingTaIds) {
        bulkOps.push({
          insertOne: {
            document: {
              ta: taId,
              weekStart: week.weekStart,
              weekEnd: week.weekEnd,
              days: {
                mon: { position: null, position2: null, isAutoFilled: false },
                tue: { position: null, position2: null, isAutoFilled: false },
                wed: { position: null, position2: null, isAutoFilled: false },
                thu: { position: null, position2: null, isAutoFilled: false },
                fri: { position: null, position2: null, isAutoFilled: false },
                sat: { position: null, position2: null, isAutoFilled: false },
                sun: { position: null, position2: null, isAutoFilled: false }
              }
            }
          }
        });
      }
    }

    if (bulkOps.length > 0) {
      await WeeklyAllocation.bulkWrite(bulkOps);
    }

    const allocations = await WeeklyAllocation.find({
      weekStart: { $in: weeks.map(w => w.weekStart) },
      ta: { $in: taIds }
    })
      .populate('ta', 'name status')
      .populate({
        path: POPULATE_POSITION_PATHS,
        select: 'jobOrderId position pLevel lsCount cvCount packageRange salary client',
        populate: { path: 'client', select: 'clientName' }
      });

    const result = weeks.map(week => {
      const weekGrid = activeTAs.map(ta => {
        const doc = allocations.find(a =>
          a.ta._id.toString() === ta._id.toString() &&
          a.weekStart.getTime() === week.weekStart.getTime()
        );
        return doc || null;
      }).filter(Boolean);
      return {
        weekStart: toISODate(week.weekStart),
        grid: weekGrid
      };
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// ---- updateCell: supports slot 1 & slot 2 position assignment, add-ons AND leave/holiday ----
// Add-ons come in through updateAddOns (slot = 'addOn')
async function updateCell(req, res) {
  try {
    const { taId, weekStart } = req.params;
    const { day, positionId, leaveType, slot = 1, addOnAction = 'add', undo = false } = req.body;

    if (!day) {
      return res.status(400).json({ error: 'day is required in the body' });
    }

    const start = new Date(weekStart);
    if (isNaN(start.getTime())) {
      return res.status(400).json({ error: 'Invalid weekStart date format' });
    }

    if (!DAY_KEYS.includes(day)) {
      return res.status(400).json({ error: `Invalid day. Must be one of: ${DAY_KEYS.join(', ')}` });
    }

    const targetSlot = Number(slot) === 2 ? 2 : 1;

    // Load document first to validate and handle promotion
    const existingDoc = await WeeklyAllocation.findOne({ ta: taId, weekStart: start }).select(`days.${day}`);
    if (!existingDoc) {
      return res.status(404).json({ error: 'Weekly allocation not found for this TA and week.' });
    }

    const currentCell = existingDoc.days?.[day] || {};
    const currentPos1 = currentCell.position ? currentCell.position.toString() : null;
    const currentPos2 = currentCell.position2 ? currentCell.position2.toString() : null;
    const currentAddOns = (currentCell.addOns || []).map(id => id.toString());
    const targetPosId = positionId ? positionId.toString() : null;

    const isAddOn = leaveType === undefined && slot === 'addOn';

    // A TA's board only takes positions that have this TA in Positions, so none is worked on without a name on it.
    // What is already on this day may stay, and Undo may put back what was just taken off.
    const isAdding = targetPosId && leaveType === undefined && !(isAddOn && addOnAction !== 'add');
    if (isAdding && !undo && ![currentPos1, currentPos2, ...currentAddOns].includes(targetPosId)) {
      const [ta, position] = await Promise.all([
        TA.findById(taId).select('name'),
        Position.findById(targetPosId).select('position assignee parallelAssignees')
      ]);
      if (!position) return res.status(404).json({ error: 'This position was not found.' });
      if (![position.assignee, ...(position.parallelAssignees || [])].some(id => String(id) === taId)) {
        return res.status(400).json({ error: `${position.position} is not under ${ta?.name || 'this TA'}. Add ${ta?.name || 'the TA'} to it in Positions first.` });
      }
    }

    // Changing an add-on must not affect whether the 100% position was auto-filled
    const updateObj = isAddOn ? {} : { [`days.${day}.isAutoFilled`]: false };

    if (leaveType !== undefined) {
      if (leaveType) {
        updateObj[`days.${day}.leave`] = { type: leaveType, setAt: new Date() };
        updateObj[`days.${day}.position`] = null;
        updateObj[`days.${day}.position2`] = null;
        updateObj[`days.${day}.addOns`] = [];
      } else {
        updateObj[`days.${day}.leave`] = null;
      }
    } else if (isAddOn) {
      if (!['add', 'remove', 'clear'].includes(addOnAction)) {
        return res.status(400).json({ error: 'Invalid addOnAction. Must be add, remove or clear.' });
      }
      if (addOnAction !== 'clear' && !targetPosId) {
        return res.status(400).json({ error: 'positionId is required for an add-on.' });
      }

      if (addOnAction === 'clear') {
        updateObj[`days.${day}.addOns`] = [];
      } else if (addOnAction === 'remove') {
        updateObj[`days.${day}.addOns`] = currentAddOns.filter(id => id !== targetPosId);
      } else {
        if (currentCell.leave?.type) {
          return res.status(400).json({ error: 'Cannot add an add-on on a leave or holiday.' });
        }
        if (targetPosId === currentPos1 || targetPosId === currentPos2) {
          return res.status(400).json({ error: 'This position is already assigned as 100% work on this day.' });
        }
        if (currentAddOns.includes(targetPosId)) {
          return res.status(400).json({ error: 'This position is already an add-on on this day.' });
        }
        if (currentAddOns.length >= MAX_ADD_ONS_PER_DAY) {
          return res.status(400).json({ error: `A day can have up to ${MAX_ADD_ONS_PER_DAY} add-ons.` });
        }
        updateObj[`days.${day}.addOns`] = [...currentAddOns, targetPosId];
      }
    } else {
      if (targetPosId && currentAddOns.includes(targetPosId)) {
        return res.status(400).json({ error: 'This position is already an add-on on this day. Remove the add-on first.' });
      }
      if (targetSlot === 2) {
        if (!currentPos1) {
          return res.status(400).json({ error: 'Assign the first position before adding a second one.' });
        }
        if (targetPosId && currentPos1 && targetPosId === currentPos1) {
          return res.status(400).json({ error: 'This position is already assigned in this cell.' });
        }
        updateObj[`days.${day}.position2`] = positionId || null;
      } else {
        // Slot 1
        if (targetPosId && currentPos2 && targetPosId === currentPos2) {
          return res.status(400).json({ error: 'This position is already assigned in this cell.' });
        }

        if (!targetPosId && currentPos2) {
          // Promote slot 2 to slot 1
          updateObj[`days.${day}.position`] = currentCell.position2;
          updateObj[`days.${day}.position2`] = null;
        } else {
          updateObj[`days.${day}.position`] = positionId || null;
        }
      }
    }

    const updated = await WeeklyAllocation.findOneAndUpdate(
      { ta: taId, weekStart: start },
      { $set: updateObj },
      { new: true, runValidators: true }
    )
      .populate('ta', 'name status')
      .populate({
        path: POPULATE_POSITION_PATHS,
        select: 'jobOrderId position pLevel lsCount cvCount packageRange salary client',
        populate: {
          path: 'client',
          select: 'clientName'
        }
      });

    if (!updated) {
      return res.status(404).json({ error: 'Weekly allocation not found for this TA and week.' });
    }

    if (targetPosId && leaveType === undefined) {
      await markPositionActivatedIfFirstTime(targetPosId);
    }

    liveEvents.emit('weeklyAllocations:changed');
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// ---- updateAddOns: addOnAction 'add' | 'remove' (positionId required) | 'clear' ----
// Separate route so a server without add-on support returns 404 instead of
// saving the add-on over the day's 100% position.
function updateAddOns(req, res) {
  const { day, positionId, addOnAction, undo } = req.body || {};
  req.body = { day, positionId, addOnAction, undo, slot: 'addOn' };
  return updateCell(req, res);
}

// ---- autofillWeek — skips days marked on leave/holiday ----
async function autofillWeek(req, res) {
  try {
    const { weekStart, weekEnd } = req.body;

    if (!weekStart) {
      return res.status(400).json({ error: 'weekStart is required in the body' });
    }

    const start = new Date(weekStart);
    if (isNaN(start.getTime())) {
      return res.status(400).json({ error: 'Invalid weekStart date format' });
    }

    let end;
    if (weekEnd) {
      end = new Date(weekEnd);
    } else {
      end = addDays(start, 6);
    }

    const activeTAs = await TA.find({ status: 'Active' }).sort({ name: 1, _id: 1 });

    await Promise.all(activeTAs.map(async (ta) => {
      const activePositions = await Position.find({
        assignee: ta._id,
        status: { $nin: ['Placed', 'Lost'] }
      }).sort({ updatedAt: -1 });

      const allocation = await WeeklyAllocation.findOneAndUpdate(
        { ta: ta._id, weekStart: start },
        {
          $setOnInsert: {
            weekEnd: end,
            days: defaultDays
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );

      if (activePositions.length > 0) {
        const posId = activePositions[0]._id;
        let changed = false;
        const daysList = DAY_KEYS;

        for (const d of daysList) {
          const dayCell = allocation.days[d];
          if (dayCell.leave?.type) continue;
          if ((dayCell.addOns || []).some(id => String(id) === String(posId))) continue;

          if (dayCell.position === null || dayCell.isAutoFilled === true) {
            if (String(dayCell.position) !== String(posId)) {
              dayCell.position = posId;
              dayCell.isAutoFilled = true;
              changed = true;
            }
          }
        }

        if (changed) {
          await allocation.save();
          await markPositionActivatedIfFirstTime(posId);
        }
      }
    }));

    const grid = await Promise.all(activeTAs.map(async (ta) => {
      return await WeeklyAllocation.findOne({ ta: ta._id, weekStart: start })
        .populate('ta', 'name status')
        .populate({
          path: POPULATE_POSITION_PATHS,
          select: 'jobOrderId position pLevel lsCount cvCount packageRange salary client',
          populate: {
            path: 'client',
            select: 'clientName'
          }
        });
    }));

    liveEvents.emit('weeklyAllocations:changed');
    res.json(grid);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// ---- setLeaveBulk — mark leave/holiday for multiple TAs across a date range ----
async function setLeaveBulk(req, res) {
  try {
    const { taIds, startDate, endDate, leaveType, days: dayFilter } = req.body;

    if (!Array.isArray(taIds) || taIds.length === 0) {
      return res.status(400).json({ error: 'taIds must be a non-empty array' });
    }
    if (!startDate || !endDate) {
      return res.status(400).json({ error: 'startDate and endDate are required' });
    }

    const allowedDays = Array.isArray(dayFilter) && dayFilter.length > 0
      ? dayFilter.filter(d => DAY_KEYS.includes(d))
      : DAY_KEYS;

    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return res.status(400).json({ error: 'Invalid date format' });
    }
    start.setUTCHours(0, 0, 0, 0);
    end.setUTCHours(0, 0, 0, 0);

    const weekTouches = new Map();
    let cursor = new Date(start);
    while (cursor <= end) {
      const monday = getMondayOfWeek(cursor);
      const mondayKey = toISODate(monday);
      const dow = cursor.getUTCDay();
      const dayKey = DAY_KEYS[(dow + 6) % 7];
      if (allowedDays.includes(dayKey)) {
        if (!weekTouches.has(mondayKey)) {
          weekTouches.set(mondayKey, { weekStart: monday, dayKeys: new Set() });
        }
        weekTouches.get(mondayKey).dayKeys.add(dayKey);
      }
      cursor = addDays(cursor, 1);
    }

    const bulkOps = [];
    for (const { weekStart, dayKeys: touchedDays } of weekTouches.values()) {
      const weekEnd = addDays(weekStart, 6);
      for (const taId of taIds) {
        const setObj = {};
        const setOnInsertObj = { weekEnd };

        for (const d of DAY_KEYS) {
          if (touchedDays.has(d)) {
            setObj[`days.${d}.leave`] = leaveType ? { type: leaveType, setAt: new Date() } : null;
            setObj[`days.${d}.isAutoFilled`] = false;
            if (leaveType) {
              setObj[`days.${d}.position`] = null;
              setObj[`days.${d}.position2`] = null;
              setObj[`days.${d}.addOns`] = [];
            }
          } else {
            setOnInsertObj[`days.${d}`] = { position: null, position2: null, isAutoFilled: false };
          }
        }

        bulkOps.push({
          updateOne: {
            filter: { ta: taId, weekStart },
            update: {
              $set: setObj,
              $setOnInsert: setOnInsertObj,
            },
            upsert: true,
          },
        });
      }
    }

    if (bulkOps.length > 0) {
      await WeeklyAllocation.bulkWrite(bulkOps);
    }

    liveEvents.emit('weeklyAllocations:changed');
    res.json({ success: true, weeksTouched: weekTouches.size, tasTouched: taIds.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getGridForWeek,
  getGridBatch,
  updateCell,
  updateAddOns,
  autofillWeek,
  setLeaveBulk
};