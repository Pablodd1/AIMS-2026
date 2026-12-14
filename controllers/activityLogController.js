const asyncHandler = require('express-async-handler');
const ActivityLog = require('../models/ActivityLog');

const ALLOWED = ['voice', 'mouse', 'text', 'navigation', 'login', 'logout', 'other'];

// POST /api/post/activityLog  { events: [{actionType, detail, path}] }
// ponytail: per-user throttle for noisy 'mouse' events (in-memory, resets hourly); a stuck tab once flooded 2.4M rows in 2 days and filled the Atlas M0 quota. Full throttle = per-user counters in Redis if ever needed.
const mouseBudget = new Map(); // user -> { minute: 0, count: 0 }
const MOUSE_PER_MIN = 30;

const logActivity = asyncHandler(async (req, res) => {
  const events = Array.isArray(req.body && req.body.events) ? req.body.events.slice(0, 50) : [];
  if (!events.length) return res.json({ response: true, inserted: 0 });
  const uid = String(req.user);
  const nowMin = Math.floor(Date.now() / 60000);
  let budget = mouseBudget.get(uid);
  if (!budget || budget.minute !== nowMin) { budget = { minute: nowMin, count: 0 }; mouseBudget.set(uid, budget); }
  const rows = events
    .filter((e) => {
      if (!e || !ALLOWED.includes(e.actionType)) return false;
      if (e.actionType === 'mouse') {
        if (budget.count >= MOUSE_PER_MIN) return false;
        budget.count += 1;
      }
      return true;
    })
    .map((e) => ({
      user: String(req.user),
      actionType: e.actionType,
      detail: String(e.detail || '').slice(0, 200),
      path: String(e.path || '').slice(0, 150),
    }));
  if (!rows.length) return res.json({ response: true, inserted: 0 });
  const out = await ActivityLog.insertMany(rows, { ordered: false }).catch(() => null);
  return res.json({ response: true, inserted: out ? out.length : 0 });
});

// GET /api/get/activityLogs?limit=200&user=<id> — admin sees all, others only their own
const getActivityLogs = asyncHandler(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 200, 1000);
  const Doctor = require('../models/Doctor');
  const Assistant = require('../models/Assistant');
  const User = require('../models/User');
  const caller = await User.findById(req.user).select('admin').lean().catch(() => null);
  const isAdmin = !!(caller && caller.admin);
  const scope = isAdmin ? {} : { user: String(req.user) };
  if (req.query.user) scope.user = String(req.query.user);
  const logs = await ActivityLog.find(scope).sort({ createdAt: -1 }).limit(limit).lean();
  const ids = [...new Set(logs.map((l) => l.user).filter(Boolean))];
  const names = {};
  for (const id of ids.slice(0, 100)) {
    const d = (await Doctor.findById(id).select('username first_name last_name').lean().catch(() => null))
      || (await Assistant.findById(id).select('username first_name last_name').lean().catch(() => null))
      || (await User.findById(id).select('first_name last_name').lean().catch(() => null));
    if (d) names[id] = d.username || [d.first_name, d.last_name].filter(Boolean).join(' ') || id;
  }
  return res.json({ response: true, count: logs.length, isAdmin, logs: logs.map((l) => ({ ...l, userName: names[l.user] || l.user })) });
});

module.exports = { logActivity, getActivityLogs };
