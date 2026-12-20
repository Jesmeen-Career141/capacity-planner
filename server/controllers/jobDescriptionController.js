const crypto = require('crypto');
const mongoose = require('mongoose');
const JobDescription = require('../models/JobDescription');
const Position = require('../models/Position');
const WeeklyAllocation = require('../models/WeeklyAllocation');
const { uploadFileToR2, deleteFileFromR2, getFileBufferFromR2 } = require('../utils/r2Storage');

const MAX_FILES = 10;

// Looks at the file itself, not at its name
function detectType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mimeType: 'image/jpeg', ext: 'jpg' };
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mimeType: 'image/png', ext: 'png' };
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return { mimeType: 'image/webp', ext: 'webp' };
  if (buffer.toString('latin1', 0, 5) === '%PDF-') return { mimeType: 'application/pdf', ext: 'pdf' };
  return null;
}

// What the browser gets. The storage key stays on the server.
const toView = (jd) => ({
  text: jd?.text || '',
  files: (jd?.files || []).map(f => ({ _id: f._id, fileName: f.fileName, mimeType: f.mimeType, uploadedAt: f.uploadedAt })),
  updatedAt: jd?.updatedAt || null
});

// Admins may read every JD. A TA may read the JD of positions they have or had on the board.
async function requireCanRead(req, res, next) {
  try {
    const { positionId } = req.params;
    if (!mongoose.isValidObjectId(positionId)) return res.status(400).json({ error: 'Choose a position.' });
    if (req.user.role === 'admin') return next();
    const ta = req.user.ta?._id;
    const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
    const isTheirs = ta && (
      await Position.exists({ _id: positionId, $or: [{ assignee: ta }, { parallelAssignees: ta }] })
      || await WeeklyAllocation.exists({
        ta,
        $or: days.flatMap(d => ['position', 'position2', 'addOns'].map(slot => ({ [`days.${d}.${slot}`]: positionId })))
      })
    );
    if (!isTheirs) return res.status(403).json({ error: 'You can view your own work only.', code: 'ADMIN_ONLY' });
    next();
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function getJobDescription(req, res) {
  try {
    res.json(toView(await JobDescription.findOne({ position: req.params.positionId }).lean()));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function getJobDescriptionFile(req, res) {
  try {
    const jd = await JobDescription.findOne({ position: req.params.positionId }).lean();
    const file = jd?.files.find(f => String(f._id) === req.params.fileId);
    if (!file) return res.status(404).json({ error: 'This file no longer exists.' });
    const buffer = await getFileBufferFromR2({ key: file.storageKey });
    res.set({ 'Content-Type': file.mimeType, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' });
    res.send(buffer);
  } catch (err) {
    console.error('JD file could not be read:', err.message);
    res.status(502).json({ error: 'The file could not be opened. Please try again.' });
  }
}

async function saveText(req, res) {
  try {
    const { positionId } = req.params;
    if (typeof req.body?.text !== 'string') return res.status(400).json({ error: 'The text is missing.' });
    if (req.body.text.length > 30000) return res.status(400).json({ error: 'The text is too long (30,000 characters at most).' });
    if (!await Position.exists({ _id: positionId })) return res.status(404).json({ error: 'Position not found' });
    const jd = await JobDescription.findOneAndUpdate(
      { position: positionId },
      { $set: { text: req.body.text } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();
    res.json(toView(jd));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

async function addFiles(req, res) {
  const uploaded = [];
  try {
    const { positionId } = req.params;
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ error: 'Choose a photo or PDF.' });
    if (!await Position.exists({ _id: positionId })) return res.status(404).json({ error: 'Position not found' });
    const types = files.map(f => detectType(f.buffer));
    if (types.some(t => !t)) return res.status(400).json({ error: 'Only JPG, PNG or WebP photos and PDF files can be added.' });
    const tooMany = `A position can have ${MAX_FILES} JD files at most.`;
    const current = await JobDescription.findOne({ position: positionId }).select('files').lean();
    if ((current?.files.length || 0) + files.length > MAX_FILES) return res.status(400).json({ error: tooMany });

    for (const [i, file] of files.entries()) {
      const storageKey = `job-descriptions/${positionId}/${crypto.randomUUID()}.${types[i].ext}`;
      await uploadFileToR2({ buffer: file.buffer, key: storageKey, mimeType: types[i].mimeType });
      uploaded.push({ storageKey, fileName: file.originalname.slice(0, 200) || `JD.${types[i].ext}`, mimeType: types[i].mimeType });
    }
    const jd = await JobDescription.findOneAndUpdate(
      { position: positionId },
      { $push: { files: { $each: uploaded } } },
      { upsert: true, returnDocument: 'after', runValidators: true }
    ).lean();
    res.status(201).json(toView(jd));
  } catch (err) {
    // Nothing was saved, so do not leave stray files behind
    await Promise.allSettled(uploaded.map(f => deleteFileFromR2({ key: f.storageKey })));
    console.error('JD upload failed:', err.message);
    res.status(502).json({ error: 'The upload did not work. Please try again.' });
  }
}

async function deleteFile(req, res) {
  try {
    const { positionId, fileId } = req.params;
    const jd = await JobDescription.findOne({ position: positionId });
    const file = jd?.files.id(fileId);
    if (!file) return res.status(404).json({ error: 'This file no longer exists.' });
    const { storageKey } = file;
    file.deleteOne();
    await jd.save();
    await deleteFileFromR2({ key: storageKey }).catch(err => console.error('JD file left in storage:', err.message));
    res.json(toView(jd));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}

module.exports = { requireCanRead, getJobDescription, getJobDescriptionFile, saveText, addFiles, deleteFile, detectType };
