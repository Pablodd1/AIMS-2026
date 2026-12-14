const asyncHandler = require('express-async-handler');
const fs = require('fs');
const path = require('path');
const ScribeDraft = require('../models/ScribeDraft');

const CHUNK_ROOT = path.join(process.cwd(), 'uploads', 'scribe-chunks');
const AUDIO_ROOT = path.join(process.cwd(), 'uploads', 'scribe-audio');
const AUDIO_RETENTION_MS = Math.max(1, Number(process.env.SCRIBE_AUDIO_RETENTION_DAYS) || 30) * 86400000;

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

let lastAudioPrune = 0;
// 6-hourly sweep: full consult audio backups expire after SCRIBE_AUDIO_RETENTION_DAYS (default 30d)
// so VPS disk usage stays bounded.
function pruneAudio(opts) {
  const force = !!(opts && opts.force);
  const root = (opts && opts.root) || AUDIO_ROOT;
  const maxAgeMs = (opts && typeof opts.maxAgeMs === 'number') ? opts.maxAgeMs : AUDIO_RETENTION_MS;
  const now = (opts && typeof opts.now === 'number') ? opts.now : Date.now();
  if (!force && now - lastAudioPrune < 21600000) return 0;
  if (!force) lastAudioPrune = now;
  let removed = 0;
  try {
    fs.readdirSync(root).forEach((d) => {
      const full = path.join(root, d);
      try {
        const st = fs.statSync(full);
        if (!st.isDirectory()) return;
        const files = fs.readdirSync(full);
        let remaining = files.length;
        files.forEach((f) => {
          const fp = path.join(full, f);
          try {
            const fst = fs.statSync(fp);
            if (fst.isFile() && now - fst.mtimeMs > maxAgeMs) {
              fs.unlinkSync(fp);
              remaining -= 1;
              removed += 1;
            }
          } catch (e) {}
        });
        if (remaining <= 0) {
          fs.rmSync(full, { recursive: true, force: true });
        }
      } catch (e) {}
    });
  } catch (e) {}
  return removed;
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
    pruneAudio();
    res.json({ response: true, msg: 'audio saved' });
  } catch (e) {
    try { fs.unlinkSync(req.file.path); } catch (e2) {}
    res.json({ response: false, msg: e.message });
  }
});

module.exports = { keepChunk, pruneAudio, saveScribeDraft, getScribeDraft, uploadScribeAudio };
