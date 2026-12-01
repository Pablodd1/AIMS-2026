/**
 * Automated December 2026 Holiday & Clinic Campaign Scheduler
 * Runs in America/New_York (Miami) time inside aims-backend with MongoDB ActivityLog idempotency
 * so each approved campaign auto-sends ONCE at 10:00 AM EST (TCPA daytime safe) via SMS + Brevo Email.
 */
const User = require('../models/User');
const { sendSmsCampaign } = require('../controllers/notificationController');
const { sendViaBrevoApi } = require('./brevoMailer');
let ActivityLog = null;
try { ActivityLog = require('../models/ActivityLog'); } catch (_) {}

const SCHEDULED_CAMPAIGNS = [
  {
    key: 'dec_yearend_benefits_2026',
    date: '2026-12-01',
    hourEst: 10,
    campaignId: 'dec_yearend_benefits',
    title: 'Year-End Insurance / HSA / FSA Reminder',
    audience: 'all_with_phone',
    channel: 'both',
    emailSubject: 'Year-End Wellness Check-In & Featured Programs — Innovative Medical Wellness',
    message: 'Hi {{name}}, December reminder from {{clinic}}! Many annual deductibles & HSA/FSA funds reset Dec 31. Explore our physician-guided programs (in-office evaluation required):\n• EXOMIND™ Brain Wellness: https://innovativemedicalwellness.com/en/brain-health\n• Weight Loss, Anti-Aging, Regenerative Medicine & Chiropractic/Physical Therapy: https://innovativemedicalwellness.com\nReply here (no sensitive medical info), email info@innovativemedicalwellness.com or jasmelacosta@gmail.com, or call 305-864-1373. Reply STOP to opt out.',
  },
  {
    key: 'dec_hanukkah_2026',
    date: '2026-12-04',
    hourEst: 10,
    campaignId: 'dec_hanukkah',
    title: 'Happy Hanukkah (Festival of Lights)',
    audience: 'all_with_phone',
    channel: 'both',
    emailSubject: 'Warm Hanukkah Wishes from Innovative Medical Wellness 🕎',
    message: 'Chag Sameach & Happy Hanukkah from {{clinic}}! 🕎 Wishing you light, peace & good health.\n\nWe have December openings for EXOMIND™ (https://innovativemedicalwellness.com/en/brain-health), Weight Loss Programs, Anti-Aging Medicine, Regenerative Medicine & Chiropractic/Physical Therapy (evaluation required).\nReply here (no sensitive PHI), email info@innovativemedicalwellness.com or jasmelacosta@gmail.com, visit https://innovativemedicalwellness.com, or call 305-864-1373. Reply STOP to opt out.',
  },
  {
    key: 'reactivation_60d_2026_12',
    date: '2026-12-14',
    hourEst: 10,
    campaignId: 'reactivation_60d',
    title: '60+ Day Patient Reactivation',
    audience: 'inactive_60d',
    channel: 'both',
    emailSubject: 'Checking In From Innovative Medical Wellness — EXOMIND™, Weight Loss, Anti-Aging & Care Options',
    message: 'Hi {{name}}, checking in from {{clinic}}! We have expanded physician-guided programs we would love to discuss with you (evaluation required):\n• EXOMIND™: https://innovativemedicalwellness.com/en/brain-health\n• Weight Loss Programs, Anti-Aging Medicine, Regenerative Medicine & Chiropractic/Physical Therapy: https://innovativemedicalwellness.com\nReply here (no sensitive PHI), email info@innovativemedicalwellness.com or jasmelacosta@gmail.com, or call 305-864-1373. Reply STOP to opt out.',
  },
  {
    key: 'dec_christmas_holidays_2026',
    date: '2026-12-23',
    hourEst: 10,
    campaignId: 'dec_christmas_holidays',
    title: 'Merry Christmas & Happy Holidays',
    audience: 'all_with_phone',
    channel: 'both',
    emailSubject: 'Warm Holiday & Christmas Wishes from Innovative Medical Wellness 🎄',
    message: 'Season\'s Greetings & Merry Christmas from {{clinic}}! 🎄 Thank you for trusting us with your care this year.\n\nAsk us about EXOMIND™ (https://innovativemedicalwellness.com/en/brain-health), Weight Loss Programs, Anti-Aging Medicine, Regenerative Medicine & Chiropractic/Physical Therapy (evaluation required).\nReply here (no sensitive PHI), email info@innovativemedicalwellness.com or jasmelacosta@gmail.com, visit https://innovativemedicalwellness.com, or call 305-864-1373. Reply STOP to opt out.',
  },
  {
    key: 'dec_new_year_2027',
    date: '2026-12-30',
    hourEst: 10,
    campaignId: 'dec_new_year_2027',
    title: 'Happy New Year 2027 — Fresh Start',
    audience: 'all_with_phone',
    channel: 'both',
    emailSubject: 'Happy New Year 2027 from Innovative Medical Wellness — Start Strong ✨',
    message: 'Happy New Year 2027 from {{clinic}}! ✨ Start the year strong with a physician-guided consultation (in-office evaluation required):\n• EXOMIND™: https://innovativemedicalwellness.com/en/brain-health\n• Weight Loss Programs: https://innovativemedicalwellness.com/en/weight-loss-programs\n• Anti-Aging, Regenerative Medicine & Chiropractic/Physical Therapy: https://innovativemedicalwellness.com\nReply here (no sensitive PHI), email info@innovativemedicalwellness.com or jasmelacosta@gmail.com, or call 305-864-1373. Reply STOP to opt out.',
  },
];

function getMiamiNow(now = new Date()) {
  const date = now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' }); // YYYY-MM-DD
  const hour = Number(now.toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }));
  return { date, hour };
}

function isJobDue(job, miamiNow) {
  // Strict TCPA daytime window: fire on exact scheduled date between scheduled hour (10 AM) and 6 PM EST
  return miamiNow.date === job.date && miamiNow.hour >= job.hourEst && miamiNow.hour < 18;
}

async function resolveClinicOwnerId() {
  if (process.env.CAMPAIGN_OWNER_USER_ID) return process.env.CAMPAIGN_OWNER_USER_ID;
  const owner = await User.findOne({
    email: /^drjeffreydraesel@gmail\.com$/i,
  }).select('_id').lean().catch(() => null);
  if (owner && owner._id) return String(owner._id);
  const byClinic = await User.findOne({
    clinicName: /innovative/i,
    email: { $not: /\.old\./i },
  }).select('_id').lean().catch(() => null);
  if (byClinic && byClinic._id) return String(byClinic._id);
  const firstUser = await User.findOne({ email: { $not: /\.old\./i } }).select('_id').lean().catch(() => null);
  return firstUser ? String(firstUser._id) : null;
}

const inFlightKeys = new Set();

async function runScheduledCampaignJob(job) {
  if (!ActivityLog || typeof ActivityLog.findOne !== 'function') return { skipped: true, reason: 'No ActivityLog' };
  if (inFlightKeys.has(job.key)) return { skipped: true, reason: 'In flight' };

  const alreadySent = await ActivityLog.findOne({
    action: 'scheduled_campaign_sent',
    'details.scheduleKey': job.key,
  }).lean().catch(() => null);
  if (alreadySent) return { skipped: true, reason: 'Already sent' };

  const ownerId = await resolveClinicOwnerId();
  if (!ownerId) return { skipped: true, reason: 'No clinic owner user found' };

  inFlightKeys.add(job.key);
  let resultPayload = null;
  try {
    // Invoke sendSmsCampaign using a lightweight mock req/res
    const mockReq = {
      user: ownerId,
      body: {
        campaignId: job.campaignId,
        audience: job.audience,
        channel: job.channel,
        emailSubject: job.emailSubject,
        message: job.message,
        dryRun: false,
      },
    };
    const mockRes = {
      statusCode: 200,
      status(c) { this.statusCode = c; return this; },
      json(data) { resultPayload = data; return this; },
    };

    await sendSmsCampaign(mockReq, mockRes);

    // Only persist the idempotency lock if recipients actually matched (> 0)
    if (resultPayload && resultPayload.response && resultPayload.recipientCount > 0) {
      await ActivityLog.create({
        userId: ownerId,
        action: 'scheduled_campaign_sent',
        details: {
          scheduleKey: job.key,
          campaignId: job.campaignId,
          title: job.title,
          recipientCount: resultPayload.recipientCount,
          sentCount: resultPayload.sentCount,
          failedCount: resultPayload.failedCount,
          completedAt: new Date().toISOString(),
        },
      }).catch(() => {});
    }
  } finally {
    inFlightKeys.delete(job.key);
  }

  // Email delivery receipt to Jasmel via Brevo API
  if (process.env.BREVO_API_KEY) {
    const sent = (resultPayload && resultPayload.sentCount) || 0;
    const total = (resultPayload && resultPayload.recipientCount) || 0;
    const failed = (resultPayload && resultPayload.failedCount) || 0;
    await sendViaBrevoApi({
      to: 'jasmelacosta@gmail.com',
      subject: `✅ Auto-Campaign Sent: ${job.title} (${sent}/${total})`,
      text: `Your scheduled December campaign "${job.title}" (${job.campaignId}) has completed.\n\nChannel: ${job.channel.toUpperCase()}\nAudience: ${job.audience}\nDelivered: ${sent}/${total} (${failed} failed)\nDate (Miami): ${job.date}\n\nStaff Exclusion Guard & TCPA STOP suppression were automatically enforced.`,
      senderName: 'AIMS Campaign Scheduler',
      senderEmail: process.env.SMTP_FROM_EMAIL || 'info@innovativemedicalwellness.com',
    }).catch((e) => console.error('[CampaignScheduler] Receipt email failed:', e.message));
  }

  console.log(`[CampaignScheduler] Dispatched ${job.key}: sent=${resultPayload && resultPayload.sentCount}/${resultPayload && resultPayload.recipientCount}`);
  return { skipped: false, result: resultPayload };
}

async function checkAndRunDueCampaigns() {
  // EMERGENCY KILL-SWITCH: Auto-scheduler is OFF by default until explicitly enabled AND verified
  if (process.env.ENABLE_CAMPAIGN_SCHEDULER !== 'true' || process.env.DISABLE_CAMPAIGN_SCHEDULER === 'true') return [];
  const miamiNow = getMiamiNow();
  const outcomes = [];
  for (const job of SCHEDULED_CAMPAIGNS) {
    if (isJobDue(job, miamiNow)) {
      try {
        const res = await runScheduledCampaignJob(job);
        outcomes.push({ key: job.key, ...res });
      } catch (e) {
        console.error(`[CampaignScheduler] Error running ${job.key}:`, e.message);
        outcomes.push({ key: job.key, error: e.message });
      }
    }
  }
  return outcomes;
}

let schedulerTimer = null;
function startCampaignScheduler() {
  if (schedulerTimer) return;
  // Check 30s after startup, then every 10 minutes
  setTimeout(() => { checkAndRunDueCampaigns().catch(() => {}); }, 30000);
  schedulerTimer = setInterval(() => { checkAndRunDueCampaigns().catch(() => {}); }, 10 * 60 * 1000);
  if (schedulerTimer.unref) schedulerTimer.unref();
  console.log(`[CampaignScheduler] Active — ${SCHEDULED_CAMPAIGNS.length} December 2026 campaigns armed (America/New_York 10:00 AM EST).`);
}

async function getScheduledCampaignsStatus(req, res) {
  try {
    const sentLogs = (ActivityLog && typeof ActivityLog.find === 'function')
      ? await ActivityLog.find({ action: 'scheduled_campaign_sent' }).lean().catch(() => [])
      : [];
    const sentMap = new Map(sentLogs.map((l) => [l && l.details && l.details.scheduleKey, l]));
    const items = SCHEDULED_CAMPAIGNS.map((j) => {
      const log = sentMap.get(j.key);
      return {
        key: j.key,
        date: j.date,
        timeEst: `${j.hourEst}:00 AM EST`,
        campaignId: j.campaignId,
        title: j.title,
        audience: j.audience,
        channel: j.channel,
        status: log ? 'sent' : 'scheduled',
        sentAt: log ? log.createdAt : null,
      };
    });
    return res.json({ response: true, timezone: 'America/New_York', scheduled: items });
  } catch (e) {
    return res.status(500).json({ response: false, msg: e.message });
  }
}

module.exports = {
  SCHEDULED_CAMPAIGNS,
  getMiamiNow,
  isJobDue,
  checkAndRunDueCampaigns,
  startCampaignScheduler,
  getScheduledCampaignsStatus,
};
