const mongoose = require('mongoose');
const Position = require('../models/Position');
const PositionAttempt = require('../models/PositionAttempt');
const CandidateSubmission = require('../models/CandidateSubmission');
const SubmissionSet = require('../models/SubmissionSet');
const TA = require('../models/TA');
const { deriveUnverifiedLabel } = require('./cvValidator');
const { CLOSED_STATUSES } = require('./positionProgress');
const { DAY_MS } = require('./weeks');

const NOT_A_NAME = new Set(['cv', 'resume', 'curriculum', 'vitae', 'updated', 'update', 'final', 'new', 'copy', 'latest', 'of', 'mr', 'mrs', 'ms', 'miss', 'dr']);
const COMMON_TITLE_WORDS = new Set(['manager', 'senior', 'junior', 'executive', 'assistant', 'head', 'general', 'officer', 'deputy', 'chief', 'lead', 'group', 'and', 'for', 'the']);

const wordsOf = (text) => String(text || '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
const nameWords = (text) => [...new Set(wordsOf(text).filter(w => w.length > 1 && !NOT_A_NAME.has(w)))];
const titleWords = (text) => new Set(wordsOf(text).filter(w => w.length > 2 && !COMMON_TITLE_WORDS.has(w)));

/** True when one name is part of the other, for example "Nimal Perera" and "CV Nimal Perera 2026". */
function isSameName(a, b) {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length);
  return short.length >= 2 && short.every(word => long.includes(word));
}

const day = (date) => new Date(date).toISOString().slice(0, 10);
const showDate = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** What must be right before a set is saved. Throws a 400 error that can be shown as it is. */
async function requireSetDetails({ sentDate, sourcingTAs }) {
  const fail = (message) => { throw Object.assign(new Error(message), { statusCode: 400 }); };
  // One day of room, because the server clock can be behind Sri Lanka
  if (sentDate && sentDate.getTime() > Date.now() + DAY_MS) fail('The date sent to the client cannot be in the future.');
  if (sourcingTAs) {
    if (sourcingTAs.length === 0) fail('Choose the TA who found these CVs.');
    if (await TA.countDocuments({ _id: { $in: sourcingTAs } }) !== sourcingTAs.length) fail('One of these TAs no longer exists.');
  }
}

/**
 * Who found each file. One set can hold CVs from several TAs, so `fileTAs` is a list with one TA
 * for each file, in the same order. Returns null when it was not sent.
 */
async function readFileTAs(fileTAs, files) {
  if (!fileTAs) return null;
  let ids = null;
  try { ids = JSON.parse(fileTAs); } catch { /* handled below */ }
  if (!Array.isArray(ids) || ids.length !== files.length || !ids.every(id => typeof id === 'string' && mongoose.isValidObjectId(id))) {
    throw Object.assign(new Error('Choose the TA for each CV.'), { statusCode: 400 });
  }
  await requireSetDetails({ sourcingTAs: [...new Set(ids)] });
  return ids;
}

/**
 * Looks for the usual mistakes before CVs are saved. It only warns: the person decides.
 * Returns [{ text, files? }], where files are the CVs the warning is about.
 */
async function findSetWarnings({ positionId, setId, sentToClientAt, setNumber, sourcingTAs = [], files = [] }) {
  const position = await Position.findById(positionId).select('position client assignee parallelAssignees').lean();
  if (!position) throw Object.assign(new Error('Position not found.'), { statusCode: 404 });

  const [siblings, allSets, attempts] = await Promise.all([
    Position.find({ client: position.client, _id: { $ne: position._id } }).select('position jobOrderId status').lean(),
    SubmissionSet.find({ position: position._id }).select('setNumber setSequence sentToClientAt').sort({ setSequence: 1 }).lean(),
    PositionAttempt.find({ position: position._id }).select('primaryTA supportingTAs').lean()
  ]);
  const siblingById = new Map(siblings.map(p => [String(p._id), p]));
  const cvs = await CandidateSubmission
    .find({ position: { $in: [position._id, ...siblings.map(p => p._id)] } })
    .select('position unverifiedLabel setNumber').lean();

  const warnings = [];

  for (const file of files) {
    const name = deriveUnverifiedLabel(file);
    const same = cvs.filter(cv => isSameName(name, cv.unverifiedLabel));
    const here = same.find(cv => String(cv.position) === String(position._id));
    if (here) {
      warnings.push({ text: `${here.unverifiedLabel} is already in ${here.setNumber || 'this position'}. Count each person once: leave this CV out.`, files: [file] });
    } else if (same.length) {
      const other = siblingById.get(String(same[0].position));
      warnings.push({ text: `${same[0].unverifiedLabel} is already under ${other.position} (${other.jobOrderId}) for the same client. Check that this is the right job.` });
    }
  }

  // The rest is about a new set, not about adding CVs to a set that is there already
  if (setId) return warnings;

  const own = titleWords(position.position);
  const alike = siblings.filter(p => !CLOSED_STATUSES.includes(p.status) && [...titleWords(p.position)].some(w => own.has(w)));
  if (alike.length) {
    warnings.push({ text: `This client has a similar job: ${alike.map(p => `${p.position} (${p.jobOrderId})`).join(', ')}. Check that these CVs are for ${position.position}.` });
  }

  const onPosition = new Set([position.assignee, ...(position.parallelAssignees || []), ...attempts.flatMap(a => [a.primaryTA, ...(a.supportingTAs || [])])].filter(Boolean).map(String));
  const outside = sourcingTAs.filter(id => mongoose.isValidObjectId(id) && !onPosition.has(String(id)));
  if (outside.length) {
    const names = (await TA.find({ _id: { $in: outside } }).select('name').lean()).map(ta => ta.name).join(', ');
    if (names) warnings.push({ text: `${names} is not working on this position. Check who sent the CVs in the email.` });
  }

  const sequence = SubmissionSet.parseSetSequence(setNumber) || (allSets.at(-1)?.setSequence || 0) + 1;
  const sent = new Date(sentToClientAt);
  if (!isNaN(sent.getTime())) {
    const sameDay = allSets.find(s => day(s.sentToClientAt) === day(sent));
    const before = allSets.filter(s => s.setSequence < sequence).at(-1);
    const after = allSets.find(s => s.setSequence > sequence);
    if (sameDay) {
      warnings.push({ text: `${sameDay.setNumber} was sent on the same day. If these CVs were in the same email, add them to ${sameDay.setNumber} instead.` });
    } else if (before && before.sentToClientAt > sent) {
      warnings.push({ text: `${before.setNumber} was sent later, on ${showDate(before.sentToClientAt)}. Check the date and the set number.` });
    } else if (after && after.sentToClientAt < sent) {
      warnings.push({ text: `${after.setNumber} was sent earlier, on ${showDate(after.sentToClientAt)}. Check the date and the set number.` });
    }
  }
  const used = new Set(allSets.map(s => s.setSequence));
  const missing = [];
  for (let n = 1; n < sequence; n++) if (!used.has(n)) missing.push(SubmissionSet.formatSetNumber(n));
  if (missing.length) {
    const shown = missing.length > 3 ? `${missing.slice(0, 3).join(', ')} and ${missing.length - 3} more` : missing.join(', ');
    warnings.push({ text: `Not in the planner yet: ${shown}. Add what was sent to the client too.` });
  }

  return warnings;
}

module.exports = { requireSetDetails, readFileTAs, findSetWarnings, isSameName };
