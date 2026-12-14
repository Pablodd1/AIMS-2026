const mongoose = require('mongoose');
const { Schema } = mongoose;

// Per-user activity audit: what each user did (voice, mouse, text, navigation).
// Metadata only — no field values, no keystroke content, no PHI.
const ActivityLogSchema = new Schema({
  user:       { type: String },
  userId:     { type: Schema.Types.Mixed },
  actionType: { type: String, enum: ['voice', 'mouse', 'text', 'navigation', 'login', 'logout', 'other'] },
  action:     { type: String },
  detail:     { type: String, default: '' },
  details:    { type: Schema.Types.Mixed },
  path:       { type: String, default: '' },
}, { timestamps: true });

// Auto-expire activity logs after 30 days (Atlas M0 512MB quota protection)
ActivityLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2592000 });

// Hard database-level idempotency lock: a scheduled campaign key can only ever be recorded ONCE
ActivityLogSchema.index(
  { action: 1, 'details.scheduleKey': 1 },
  {
    unique: true,
    partialFilterExpression: {
      action: 'scheduled_campaign_sent',
      'details.scheduleKey': { $type: 'string' },
    },
  }
);

module.exports = mongoose.model('ActivityLog', ActivityLogSchema);
