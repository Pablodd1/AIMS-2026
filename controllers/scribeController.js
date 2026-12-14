const asyncHandler = require('express-async-handler');
const fs = require('fs');
const path = require('path');
const ScribeDraft = require('../models/ScribeDraft');

const CHUNK_ROOT = path.join(process.cwd(), 'uploads', 'scribe-chunks');
const AUDIO_ROOT = path.join(process.cwd(), 'uploads', 'scribe-audio');

const safeId = (s) => String(s || '').replace(/[^a-zA-Z0-9_-]/g, '');

// Live STT route calls this with a transcribed 6s webm: keep the audio instead of
// deleting it, so a tab crash mid-consult never loses the recording.
const keepChunk = (pid, filePath) => {
  try {
    const dir = path.join(CHUNK_ROOT, safeId(pid));
    fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(filePath, path.join(dir, Date.now() + '.webm'));
    pruneChunks();
  } catch (e) {
    try { fs.unlinkSync(filePath); } catch (e2) {}
  }
};

let lastPrune = 0;
// Hourly sweep: chunk dirs whose consult never finished (crash before Stop) get 24h.
function pruneChunks() {
  const now = Date.now();
  if (now - lastPrune < 3600000) return;
  lastPrune = now;
  try {
    fs.readdirSync(CHUNK_ROOT).forEach((d) => {
      const full = path.join(CHUNK_ROOT, d);
      try {
        if (fs.statSync(full).isDirectory() && now - fs.statSync(full).mtimeMs > 86400000) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      } catch (e) {}
    });
  } catch (e) {}
}

// Debounced transcript autosave (client calls every ~10s while recording + on Stop).
const saveScribeDraft = asyncHandler(async (req, res) => {
  const { patientId, transcript } = req.body || {};
  if (!patientId) return res.json({ response: false, msg: 'patientId required' });
  await ScribeDraft.findOneAndUpdate(
    { patientId: String(patientId) },
    { $set: { transcript: String(transcript || '').slice(0, 400000) } },
    { upsert: true }
  );
  res.json({ response: true, msg: 'draft saved' });
});

const getScribeDraft = asyncHandler(async (req, res) => {
  const patientId = String(req.query.patientId || '');
  if (!patientId) return res.json({ response: false, msg: 'patientId required' });
  const d = await ScribeDraft.findOne({ patientId }).lean();
  res.json({ response: true, draft: d ? { transcript: d.transcript, updatedAt: d.updatedAt } : null });
});

// Full consult audio uploaded at Stop: one playable file, then the 6s chunks go.
const uploadScribeAudio = asyncHandler(async (req, res) => {
  const patientId = safeId((req.body || {}).patientId);
  if (!req.file) return res.json({ response: false, msg: 'No file' });
  if (!patientId) {
    try { fs.unlinkSync(req.file.path); } catch (e) {}
    return res.json({ response: false, msg: 'patientId required' });
  }
  try {
    const dir = path.join(AUDIO_ROOT, patientId);
    fs.mkdirSync(dir, { recursive: true });
    const dest = path.join(dir, Date.now() + '-full.webm');
    fs.renameSync(req.file.path, dest);
    try { fs.rmSync(path.join(CHUNK_ROOT, patientId), { recursive: true, force: true }); } catch (e) {}
    res.json({ response: true, msg: 'audio saved' });
  } catch (e) {
    try { fs.unlinkSync(req.file.path); } catch (e2) {}
    res.json({ response: false, msg: e.message });
  }
});

module.exports = { keepChunk, saveScribeDraft, getScribeDraft, uploadScribeAudio };
