const mongoose = require('mongoose');

const ScribeDraftSchema = new mongoose.Schema({
  patientId: { type: String, required: true },
  transcript: { type: String, default: '' },
}, { timestamps: true });

ScribeDraftSchema.index({ patientId: 1 });
// ponytail: 90d TTL keeps Atlas quota flat; drafts are recovery only, visits are the record.
ScribeDraftSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 7776000 });

module.exports = mongoose.model('ScribeDraft', ScribeDraftSchema);
