const Position = require('../models/Position');
const Client = require('../models/Client');
const PositionHistory = require('../models/PositionHistory');
const CandidateSubmission = require('../models/CandidateSubmission');
const SubmissionSet = require('../models/SubmissionSet');
const { Interview } = require('../models/Interview');
const JobDescription = require('../models/JobDescription');
const TaShare = require('../models/TaShare');
const WeeklyRanking = require('../models/WeeklyRanking');
const { deleteFileFromR2 } = require('../utils/r2Storage');
const { computeFlags } = require('../utils/flagLogic');
const liveEvents = require('../utils/liveEvents');
const { formatSalary, validateSalary } = require('../utils/salaryFormatter');
const { enrichPositionsWithCvAndSetMetrics } = require('../utils/cvSync');
// GET all positions
async function getAllPositions(req, res) {
  try {
    const filter = {};
    if (req.query.engaged === 'true' || req.query.confident === 'true') {
      filter.isEngaged = true;
    } else if (req.query.engaged === 'false' || req.query.confident === 'false') {
      filter.isEngaged = { $ne: true };
    }

    const positions = await Position.find(filter)
      .populate('client', 'clientId clientName isEngaged')
      .populate('assignee', 'name status color')
      .populate('parallelAssignees', 'name status color')
      .populate('taAssignments.ta', 'name status color')
      .populate('assignmentHistory.ta', 'name status color')
      .sort({ createdAt: -1 })
      .lean();

    const enrichedPositions = await enrichPositionsWithCvAndSetMetrics(positions);

    const withFlags = enrichedPositions.map(p => ({
      ...p,
      flags: computeFlags(p)
    }));

    res.json(withFlags);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// GET single
async function getPositionById(req, res) {
  try {
    const position = await Position.findById(req.params.id)
      .populate('client', 'clientId clientName')
      .populate('assignee', 'name status color')
      .populate('parallelAssignees', 'name status color')
      .populate('taAssignments.ta', 'name status color')
      .populate('assignmentHistory.ta', 'name status color')
      .lean();

    if (!position) {
      return res.status(404).json({ error: 'Position not found' });
    }

    const [enriched] = await enrichPositionsWithCvAndSetMetrics([position]);
    res.json({ ...enriched, flags: computeFlags(enriched) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// Helper to parse and validate placedAt date inputs safely
function parseAndValidatePlacedAt(value) {
  if (value === undefined) {
    return { provided: false, value: undefined };
  }
  if (value === null || value === '') {
    return { provided: true, value: null };
  }
  if (typeof value === 'boolean') {
    return { error: 'Invalid placedAt date' };
  }
  if (value instanceof Date) {
    if (isNaN(value.getTime())) {
      return { error: 'Invalid placedAt date' };
    }
    return { provided: true, value };
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    if (isNaN(d.getTime())) {
      return { error: 'Invalid placedAt date' };
    }
    return { provided: true, value: d };
  }
  return { error: 'Invalid placedAt date' };
}

// POST create
async function createPosition(req, res) {
  try {
    const {
      jobOrderId,
      client,
      position,
      pLevel,
      status,
      pipelineStage,
      assignee,
      parallelAssignees,
      transferParallel,
      dateAssigned,
      receivedDate,
      expectedCloseDate,
      completionPercent,
      cvCount,
      targetCvCount,
      interviewedCount,
      secondInterviewCount,
      packageRange,
      salary,
      extShortlistCount,
      tags,
      remarks,
      placedAt
    } = req.body;

    if (!jobOrderId || !client || !position || !pLevel) {
      return res.status(400).json({
        error: 'jobOrderId, client, position, and pLevel are required'
      });
    }

    const placedAtParsed = parseAndValidatePlacedAt(placedAt);
    if (placedAtParsed.error) {
      return res.status(400).json({ error: placedAtParsed.error });
    }

    let finalPlacedAt = null;
    if (status === 'Placed') {
      finalPlacedAt = placedAtParsed.provided && placedAtParsed.value ? placedAtParsed.value : null;
    } else {
      finalPlacedAt = null;
    }

    let finalSalary = null;
    let finalPackageRange = packageRange || '';

    // Synchronize salary: when structured salary data is explicitly supplied
    if (salary !== undefined && salary !== null) {
      const { valid, errors, sanitized } = validateSalary(salary);
      if (!valid) {
        return res.status(400).json({ error: `Salary validation error: ${errors.join('; ')}` });
      }
      finalSalary = sanitized;
      // Regenerate packageRange from structured values
      finalPackageRange = formatSalary(sanitized, packageRange || '');
    }

    const isReactivated = Boolean(req.body.isReactivated || status === 'Reactivated');
    const reactivatedAt = isReactivated ? (req.body.reactivatedAt || new Date()) : null;

    const positionIsConfident = Boolean(req.body.isEngaged ?? req.body.isConfident);

    const now = new Date();
    const finalReceivedDate = receivedDate ? new Date(receivedDate) : now;
    const finalDateAssigned = assignee ? (dateAssigned ? new Date(dateAssigned) : now) : (dateAssigned ? new Date(dateAssigned) : null);

    const initialTaAssignments = [];
    const initialAssignmentHistory = [];
    const initialAllocationRounds = [];

    if (assignee) {
      const assignedTimestamp = finalDateAssigned || now;
      initialTaAssignments.push({
        ta: assignee,
        role: 'Primary',
        assignedAt: assignedTimestamp
      });
      initialAssignmentHistory.push({
        ta: assignee,
        role: 'Primary',
        assignedAt: assignedTimestamp,
        unassignedAt: null,
        action: 'Assigned'
      });
      initialAllocationRounds.push({
        taAssigned: assignee,
        roundNumber: 1,
        dateAssigned: assignedTimestamp,
        reason: 'Initial assignment',
        cvCountAtRound: cvCount || 0
      });
    }

    if (Array.isArray(parallelAssignees) && parallelAssignees.length > 0) {
      for (const pTaId of parallelAssignees) {
        if (!pTaId) continue;
        initialTaAssignments.push({
          ta: pTaId,
          role: 'Parallel',
          assignedAt: now
        });
        initialAssignmentHistory.push({
          ta: pTaId,
          role: 'Parallel',
          assignedAt: now,
          unassignedAt: null,
          action: 'Assigned'
        });
      }
    }

    const newPosition = await Position.create({
      jobOrderId,
      client,
      position,
      pLevel,
      status,
      isEngaged: positionIsConfident,
      engagedAt: positionIsConfident ? now : null,
      isReactivated,
      reactivatedAt,
      pipelineStage,
      assignee: assignee || null,
      parallelAssignees: Array.isArray(parallelAssignees) ? parallelAssignees : [],
      transferParallel,
      dateAssigned: finalDateAssigned,
      receivedDate: isNaN(finalReceivedDate.getTime()) ? now : finalReceivedDate,
      activatedAt: null, // Only activated when first placed on TA Board
      taAssignments: initialTaAssignments,
      assignmentHistory: initialAssignmentHistory,
      allocationRounds: initialAllocationRounds,
      expectedCloseDate,
      placedAt: finalPlacedAt,
      completionPercent,
      cvCount,
      targetCvCount,
      interviewedCount,
      secondInterviewCount,
      packageRange: finalPackageRange,
      salary: finalSalary,
      extShortlistCount,
      tags,
      remarks
    });

    liveEvents.emit('positions:changed');
    res.status(201).json(newPosition);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// PUT update
async function updatePosition(req, res) {
  try {
    const { id } = req.params;
    const updates = { ...req.body };

    const existing = await Position.findById(id).lean();
    if (!existing) {
      return res.status(404).json({ error: 'Position not found' });
    }

    // Validate placedAt if provided
    if (updates.placedAt !== undefined) {
      const placedAtParsed = parseAndValidatePlacedAt(updates.placedAt);
      if (placedAtParsed.error) {
        return res.status(400).json({ error: placedAtParsed.error });
      }
      updates.placedAt = placedAtParsed.value;
    }

    // Validate receivedDate if provided
    if (updates.receivedDate !== undefined) {
      if (updates.receivedDate === null || updates.receivedDate === '') {
        delete updates.receivedDate;
      } else {
        const parsedReceived = new Date(updates.receivedDate);
        if (isNaN(parsedReceived.getTime())) {
          return res.status(400).json({ error: 'Invalid receivedDate format' });
        }
        updates.receivedDate = parsedReceived;
      }
    }

    // Validate activatedAt and activationDateManuallyOverridden if provided
    if (updates.activatedAt !== undefined) {
      if (updates.activatedAt === null || updates.activatedAt === '') {
        updates.activatedAt = null;
        if (updates.activationDateManuallyOverridden === undefined) {
          updates.activationDateManuallyOverridden = true;
        }
      } else {
        const parsedActivated = new Date(updates.activatedAt);
        if (isNaN(parsedActivated.getTime())) {
          return res.status(400).json({ error: 'Invalid activatedAt format' });
        }
        updates.activatedAt = parsedActivated;
        const oldActStr = existing.activatedAt ? new Date(existing.activatedAt).toISOString().split('T')[0] : '';
        const newActStr = parsedActivated.toISOString().split('T')[0];
        if (updates.activationDateManuallyOverridden !== undefined) {
          updates.activationDateManuallyOverridden = Boolean(updates.activationDateManuallyOverridden);
        } else if (oldActStr !== newActStr) {
          updates.activationDateManuallyOverridden = true;
        }
      }
    } else if (updates.activationDateManuallyOverridden !== undefined) {
      updates.activationDateManuallyOverridden = Boolean(updates.activationDateManuallyOverridden);
    }

    // Validate serviceContributionScore (SC %) if provided
    if (updates.serviceContributionScore !== undefined) {
      if (updates.serviceContributionScore === null || updates.serviceContributionScore === '') {
        updates.serviceContributionScore = null;
      } else {
        const scNum = Number(updates.serviceContributionScore);
        if (isNaN(scNum) || scNum < 0 || scNum > 100) {
          return res.status(400).json({ error: 'SC % must be a number between 0 and 100' });
        }
        updates.serviceContributionScore = scNum;
      }
    }

    // Validate the CV target and its deadline if provided (empty clears them)
    if (updates.targetCvCount !== undefined) {
      if (updates.targetCvCount === null || updates.targetCvCount === '') {
        updates.targetCvCount = null;
      } else {
        const target = Number(updates.targetCvCount);
        if (!Number.isInteger(target) || target < 1 || target > 999) {
          return res.status(400).json({ error: 'CV target must be a whole number from 1 to 999' });
        }
        updates.targetCvCount = target;
      }
    }
    if (updates.expectedCloseDate !== undefined) {
      if (updates.expectedCloseDate === null || updates.expectedCloseDate === '') {
        updates.expectedCloseDate = null;
      } else {
        const closeDate = new Date(updates.expectedCloseDate);
        if (isNaN(closeDate.getTime())) {
          return res.status(400).json({ error: 'Invalid expectedCloseDate format' });
        }
        updates.expectedCloseDate = closeDate;
      }
    }

    const oldStatus = existing.status;
    const isStatusProvided = updates.status !== undefined;
    const newStatus = isStatusProvided ? updates.status : oldStatus;

    if (oldStatus !== 'Placed' && newStatus === 'Placed') {
      // Transition TO Placed:
      // Set placedAt to explicit valid date if supplied, otherwise now
      if (updates.placedAt === undefined || updates.placedAt === null) {
        updates.placedAt = new Date();
      }
    } else if (oldStatus === 'Placed' && newStatus !== 'Placed') {
      // Transition AWAY from Placed:
      // Clear placedAt to null (PositionHistory will preserve prior placement event)
      updates.placedAt = null;
    } else if (oldStatus === 'Placed' && newStatus === 'Placed') {
      // Position is already Placed:
      // Preserve existing placedAt when unrelated fields are edited.
      // Do not automatically refresh the timestamp.
      if (updates.placedAt === undefined) {
        delete updates.placedAt;
      }
    } else {
      // Not Placed and remains not Placed:
      if (updates.placedAt !== undefined) {
        updates.placedAt = null;
      }
    }

    if (newStatus === 'Reactivated' || updates.isReactivated === true) {
      updates.isReactivated = true;
      if (!existing.reactivatedAt && !updates.reactivatedAt) {
        updates.reactivatedAt = new Date();
      }
    }

    if (updates.isEngaged !== undefined) {
      updates.isEngaged = Boolean(updates.isEngaged);
      updates.engagedAt = updates.isEngaged ? (existing.engagedAt || new Date()) : null;
    }

    // Track per-TA assignment dates when assignee or parallelAssignees change via updatePosition
    const now = new Date();
    let currentTaAssignments = Array.isArray(existing.taAssignments)
      ? existing.taAssignments.map(a => ({ ...a }))
      : [];
    let currentAssignmentHistory = Array.isArray(existing.assignmentHistory)
      ? existing.assignmentHistory.map(h => ({ ...h }))
      : [];
    let taAssignmentsModified = false;

    // Seed existing primary/parallel into currentTaAssignments if legacy record had empty taAssignments
    if (currentTaAssignments.length === 0) {
      if (existing.assignee) {
        currentTaAssignments.push({
          ta: existing.assignee,
          role: 'Primary',
          assignedAt: existing.dateAssigned || existing.createdAt || now
        });
      }
      if (Array.isArray(existing.parallelAssignees)) {
        for (const pId of existing.parallelAssignees) {
          currentTaAssignments.push({
            ta: pId,
            role: 'Parallel',
            assignedAt: existing.dateAssigned || existing.createdAt || now
          });
        }
      }
    }

    if (updates.assignee !== undefined) {
      const oldPrimary = existing.assignee ? String(existing.assignee) : '';
      const newPrimary = updates.assignee ? String(updates.assignee) : '';
      if (oldPrimary !== newPrimary) {
        taAssignmentsModified = true;
        // Close previous primary in assignmentHistory without overwriting original assignedAt
        if (oldPrimary) {
          for (let i = currentAssignmentHistory.length - 1; i >= 0; i--) {
            if (String(currentAssignmentHistory[i].ta) === oldPrimary && currentAssignmentHistory[i].role === 'Primary' && !currentAssignmentHistory[i].unassignedAt) {
              currentAssignmentHistory[i].unassignedAt = now;
              break;
            }
          }
        }
        // Remove previous Primary from active taAssignments
        currentTaAssignments = currentTaAssignments.filter(a => a.role !== 'Primary');
        if (newPrimary) {
          currentTaAssignments.unshift({
            ta: updates.assignee,
            role: 'Primary',
            assignedAt: now
          });
          currentAssignmentHistory.push({
            ta: updates.assignee,
            role: 'Primary',
            assignedAt: now,
            unassignedAt: null,
            action: oldPrimary ? 'Reassigned' : 'Assigned'
          });
          if (!updates.dateAssigned) {
            updates.dateAssigned = now;
          }
        }
      }
    }

    if (updates.parallelAssignees !== undefined && Array.isArray(updates.parallelAssignees)) {
      const oldParallelIds = (existing.parallelAssignees || []).map(id => String(id));
      const newParallelIds = updates.parallelAssignees.filter(Boolean).map(id => String(id));

      const addedParallel = newParallelIds.filter(id => !oldParallelIds.includes(id));
      const removedParallel = oldParallelIds.filter(id => !newParallelIds.includes(id));

      if (addedParallel.length > 0 || removedParallel.length > 0) {
        taAssignmentsModified = true;
        // Mark removed parallel TAs as unassigned in history (preserving original assignedAt)
        for (const remId of removedParallel) {
          currentTaAssignments = currentTaAssignments.filter(
            a => !(a.role === 'Parallel' && String(a.ta) === remId)
          );
          for (let i = currentAssignmentHistory.length - 1; i >= 0; i--) {
            if (String(currentAssignmentHistory[i].ta) === remId && currentAssignmentHistory[i].role === 'Parallel' && !currentAssignmentHistory[i].unassignedAt) {
              currentAssignmentHistory[i].unassignedAt = now;
              break;
            }
          }
        }
        // Add newly assigned parallel TAs with their individual assignedAt timestamp
        for (const addId of addedParallel) {
          currentTaAssignments.push({
            ta: addId,
            role: 'Parallel',
            assignedAt: now
          });
          currentAssignmentHistory.push({
            ta: addId,
            role: 'Parallel',
            assignedAt: now,
            unassignedAt: null,
            action: 'Assigned'
          });
        }
        if (addedParallel.length > 0 && !existing.dateAssigned && !updates.dateAssigned) {
          updates.dateAssigned = now;
        }
      }
    }

    if (taAssignmentsModified) {
      updates.taAssignments = currentTaAssignments;
      updates.assignmentHistory = currentAssignmentHistory;
    }

    // Synchronize salary data on updates:
    // 1. When structured salary is explicitly provided
    if (updates.salary !== undefined) {
      if (updates.salary === null) {
        updates.salary = null;
      } else {
        const { valid, errors, sanitized } = validateSalary(updates.salary);
        if (!valid) {
          return res.status(400).json({ error: `Salary validation error: ${errors.join('; ')}` });
        }
        updates.salary = sanitized;
        // Regenerate packageRange from structured values
        updates.packageRange = formatSalary(sanitized, updates.packageRange || existing.packageRange || '');
      }
    }
    // 2. When legacy client submits only packageRange without salary:
    // We intentionally avoid overwriting or erasing existing.salary

    const skipFields = ['_id', '__v', 'createdAt', 'updatedAt', 'allocationRounds', 'taAssignments', 'assignmentHistory'];

    const historyEntries = [];
    // Ids and dates are compared in one form, so saving an unchanged value is not logged as a change
    const asText = (value) => {
      if (value === null || value === undefined) return '';
      if (value instanceof Date) return value.toISOString();
      if (value._bsontype === 'ObjectId') return String(value);
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
    };

    for (const field of Object.keys(updates)) {
      if (skipFields.includes(field)) continue;

      const oldValue = existing[field];
      const newValue = updates[field];

      const oldStr = asText(oldValue);
      const newStr = asText(newValue);

      if (oldStr !== newStr) {
        historyEntries.push({
          position: id,
          field,
          oldValue: oldStr,
          newValue: newStr
        });
      }
    }

    const updatedPosition = await Position.findByIdAndUpdate(
      id,
      updates,
      { new: true, runValidators: true }
    )
      .populate('client', 'clientId clientName')
      .populate('assignee', 'name status color')
      .populate('parallelAssignees', 'name status color')
      .populate('taAssignments.ta', 'name status color')
      .populate('assignmentHistory.ta', 'name status color')
      .lean();

    if (historyEntries.length > 0) {
      await PositionHistory.insertMany(historyEntries);
    }

    const [enriched] = await enrichPositionsWithCvAndSetMetrics([updatedPosition]);
    liveEvents.emit('positions:changed');   // ADD THIS LINE
    res.json({ ...enriched, flags: computeFlags(enriched) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// PUT assign – primary only (parallel handled via updatePosition)
async function assignPosition(req, res) {
  try {
    const { id } = req.params;
    const { taId, reason } = req.body;

    const position = await Position.findById(id);
    if (!position) {
      return res.status(404).json({ error: 'Position not found' });
    }

    const now = new Date();
    const oldAssignee = position.assignee ? String(position.assignee) : '';
    const newAssignee = taId ? String(taId) : '';

    // Seed taAssignments from legacy fields if empty
    if (!Array.isArray(position.taAssignments) || position.taAssignments.length === 0) {
      position.taAssignments = [];
      if (position.assignee) {
        position.taAssignments.push({
          ta: position.assignee,
          role: 'Primary',
          assignedAt: position.dateAssigned || position.createdAt || now
        });
      }
      if (Array.isArray(position.parallelAssignees)) {
        for (const pId of position.parallelAssignees) {
          position.taAssignments.push({
            ta: pId,
            role: 'Parallel',
            assignedAt: position.dateAssigned || position.createdAt || now
          });
        }
      }
    }
    if (!Array.isArray(position.assignmentHistory)) {
      position.assignmentHistory = [];
      if (position.assignee) {
        position.assignmentHistory.push({
          ta: position.assignee,
          role: 'Primary',
          assignedAt: position.dateAssigned || position.createdAt || now,
          unassignedAt: null,
          action: 'Assigned'
        });
      }
    }

    if (oldAssignee !== newAssignee) {
      // Mark previous primary entry as unassigned without overwriting its original assignedAt
      if (oldAssignee) {
        for (let i = position.assignmentHistory.length - 1; i >= 0; i--) {
          if (String(position.assignmentHistory[i].ta) === oldAssignee && position.assignmentHistory[i].role === 'Primary' && !position.assignmentHistory[i].unassignedAt) {
            position.assignmentHistory[i].unassignedAt = now;
            break;
          }
        }
      }
      // Keep parallel assignments with their existing assignedAt timestamps; replace Primary
      position.taAssignments = position.taAssignments.filter(a => a.role !== 'Primary');
      if (taId) {
        position.taAssignments.unshift({
          ta: taId,
          role: 'Primary',
          assignedAt: now
        });
        position.assignmentHistory.push({
          ta: taId,
          role: 'Primary',
          assignedAt: now,
          unassignedAt: null,
          action: oldAssignee ? 'Reassigned' : 'Assigned'
        });
      }
    }

    position.assignee = taId || null;
    if (taId) {
      position.dateAssigned = now;
    }

    // Only push to allocationRounds if assigning someone (not unassigning)
    if (taId) {
      position.allocationRounds.push({
        taAssigned: taId,
        roundNumber: position.allocationRounds.length + 1,
        dateAssigned: now,
        reason: reason || (oldAssignee ? 'Reassigned' : 'Primary assignment'),
        cvCountAtRound: position.cvCount
      });
    }

    // Reset reAssign override to 'auto' (clears manual override)
    if (position.flagOverrides?.reAssign) {
      position.flagOverrides.reAssign = 'auto';
    }

    await position.save();

    if (oldAssignee !== newAssignee) {
      await PositionHistory.create({
        position: id,
        field: 'assignee',
        oldValue: oldAssignee,
        newValue: newAssignee
      });
    }

    const populated = await Position.findById(id)
      .populate('client', 'clientId clientName')
      .populate('assignee', 'name status color')
      .populate('parallelAssignees', 'name status color')
      .populate('taAssignments.ta', 'name status color')
      .populate('assignmentHistory.ta', 'name status color')
      .lean();

    const [enriched] = await enrichPositionsWithCvAndSetMetrics([populated]);
    liveEvents.emit('positions:changed');   // ADD THIS LINE — currently missing
    res.json({ ...enriched, flags: computeFlags(enriched) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// PUT flag override
async function setFlagOverride(req, res) {
  try {
    const { id, flagName } = req.params;
    const { mode } = req.body;

    const validFlags = ['followUp', 'addOn', 'backup', 'goingGood', 'reAssign'];
    if (!validFlags.includes(flagName)) {
      return res.status(400).json({ error: `flagName must be one of: ${validFlags.join(', ')}` });
    }
    if (!['auto', 'on', 'off'].includes(mode)) {
      return res.status(400).json({ error: 'mode must be auto, on, or off' });
    }

    const existing = await Position.findById(id).lean();
    if (!existing) {
      return res.status(404).json({ error: 'Position not found' });
    }

    const oldMode = existing.flagOverrides?.[flagName] || 'auto';

    const updatedPosition = await Position.findByIdAndUpdate(
      id,
      { [`flagOverrides.${flagName}`]: mode },
      { new: true, runValidators: true }
    )
      .populate('client', 'clientId clientName')
      .populate('assignee', 'name status color')
      .populate('parallelAssignees', 'name status color')
      .populate('taAssignments.ta', 'name status color')
      .populate('assignmentHistory.ta', 'name status color')
      .lean();

    if (oldMode !== mode) {
      await PositionHistory.create({
        position: id,
        field: `flagOverrides.${flagName}`,
        oldValue: oldMode,
        newValue: mode
      });
    }

    const [enriched] = await enrichPositionsWithCvAndSetMetrics([updatedPosition]);
    liveEvents.emit('positions:changed');   // ADD THIS LINE
    res.json({ ...enriched, flags: computeFlags(enriched) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// DELETE
async function deletePosition(req, res) {
  try {
    const { id } = req.params;

    // Deleting would leave its CVs without a position, so only empty positions can be deleted
    const [cvs, sets, interviews] = await Promise.all(
      [CandidateSubmission, SubmissionSet, Interview].map(model => model.countDocuments({ position: id }))
    );
    if (cvs || sets || interviews) {
      return res.status(409).json({
        error: `This position has ${cvs} CVs, ${sets} sets and ${interviews} interviews, so it cannot be deleted. Change its status to Lost, Placed or Hold instead.`
      });
    }

    const deleted = await Position.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({ error: 'Position not found' });
    }

    const jd = await JobDescription.findOneAndDelete({ position: id });
    await Promise.allSettled((jd?.files || []).map(f => deleteFileFromR2({ key: f.storageKey })));
    await Promise.all([
      PositionHistory.deleteMany({ position: id }),
      TaShare.deleteMany({ position: id }),
      WeeklyRanking.updateMany({ positions: id }, { $pull: { positions: id } })
    ]);

    liveEvents.emit('positions:changed');   // ADD THIS LINE
    res.json({ message: 'Position deleted', deleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

// BULK UPDATE ENGAGEMENT / CONFIDENCE (Position-level)
async function bulkUpdateEngagement(req, res) {
  try {
    const { positionIds, clientIds, isEngaged } = req.body;
    let targetPositionIds = [];

    if (Array.isArray(positionIds) && positionIds.length > 0) {
      targetPositionIds = [...new Set(positionIds.map(String))];
    } else if (Array.isArray(clientIds) && clientIds.length > 0) {
      const positions = await Position.find({ client: { $in: clientIds } }, '_id').lean();
      targetPositionIds = positions.map(p => p._id.toString());
    }

    if (targetPositionIds.length === 0) {
      return res.status(400).json({ error: 'No valid positions provided' });
    }

    const engagedBool = Boolean(isEngaged);
    const engagedDate = engagedBool ? new Date() : null;

    // Update only the specified positions (Position-based)
    const positionUpdateResult = await Position.updateMany(
      { _id: { $in: targetPositionIds } },
      {
        $set: {
          isEngaged: engagedBool,
          engagedAt: engagedDate
        }
      }
    );

    const updatedPositions = await Position.find({ _id: { $in: targetPositionIds } })
      .populate('client', 'clientName')
      .lean();

    liveEvents.emit('positions:changed');
    res.json({
      success: true,
      modifiedPositionsCount: positionUpdateResult.modifiedCount,
      positions: updatedPositions.map(p => ({
        id: p._id,
        position: p.position,
        clientName: p.client?.clientName
      })),
      isEngaged: engagedBool
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = {
  getAllPositions,
  getPositionById,
  createPosition,
  updatePosition,
  assignPosition,
  setFlagOverride,
  deletePosition,
  bulkUpdateEngagement
};