const asyncHandler = require("express-async-handler");
const User = require('../models/User')
const Appointment = require('../models/Appointment')
const Patient = require('../models/Patients')
const { sendMessage } = require('./Twilio/twilio');
const { sendViaBrevoApi } = require('../utils/brevoMailer');
let ActivityLog = null;
try { ActivityLog = require('../models/ActivityLog'); } catch (_) {}

/**
 * Save notification phone numbers (max 3) and daily schedule toggle.
 * POST /api/post/updateNotificationSettings
 * Body: { phones: ["+1234567890", ...], enabled: true/false }
 */
const updateNotificationSettings = asyncHandler(async (req, res) => {
  try {
    const { phones, enabled } = req.body;
    const validPhones = (phones || []).slice(0, 3).filter(p => p && p.trim());
    await User.updateOne(
      { _id: req.user },
      { $set: { notificationPhones: validPhones, sendDailySchedule: enabled !== false } }
    );
    return res.json({ response: true, msg: "Notification settings saved" });
  } catch (e) {
    return res.json({ response: false, msg: "Failed to save settings" });
  }
});

/**
 * Format appointments into a readable schedule text.
 */
function formatSchedule(dateStr, appointments) {
  if (!appointments || appointments.length === 0) {
    return `No appointments scheduled for ${dateStr}.`;
  }

  let lines = [`📋 ${dateStr} — ${appointments.length} appointment(s)\n`];
  
  appointments.forEach((a, i) => {
    const name = a.name || 'Unknown';
    const time = a.time ? a.time.split(' ')[1] + ' ' + (a.time.split(' ')[2] || '') : 'Time TBD';
    const status = a.status || 'Scheduled';
    const email = a.email || '';
    lines.push(`${i+1}. ${time} — ${name} (${status})${email ? ' — ' + email : ''}`);
  });

  return lines.join('\n');
}

/**
 * Get today's and tomorrow's appointments for the doctor.
 * GET /api/get/dailySchedule
 */
const getDailySchedule = asyncHandler(async (req, res) => {
  try {
    const timezone = req.query.timezone || 'America/New_York';
    const now = new Date();
    
    // Get today and tomorrow dates in clinic timezone
    const today = now.toLocaleDateString('en-CA', { timeZone: timezone }); // YYYY-MM-DD
    const tomorrow = new Date(now.getTime() + 86400000)
      .toLocaleDateString('en-CA', { timeZone: timezone });

    const [todayAppts, tomorrowAppts] = await Promise.all([
      Appointment.find({ doctorID: req.user, time: { $regex: `^${today}`, $options: 'i' } })
        .sort({ time: 1 }),
      Appointment.find({ doctorID: req.user, time: { $regex: `^${tomorrow}`, $options: 'i' } })
        .sort({ time: 1 })
    ]);

    return res.json({
      response: true,
      today: { date: today, appointments: todayAppts, count: todayAppts.length },
      tomorrow: { date: tomorrow, appointments: tomorrowAppts, count: tomorrowAppts.length }
    });
  } catch (e) {
    return res.json({ response: false, msg: e.message });
  }
});

/**
 * Send daily schedule via SMS and email to notification phones.
 * POST /api/post/sendDailySchedule
 * Body: { date?: "today" | "tomorrow" } — defaults to "today"
 */
const sendDailySchedule = asyncHandler(async (req, res) => {
  try {
    const user = await User.findOne({ _id: req.user });
    if (!user) return res.json({ response: false, msg: "User not found" });

    const phones = user.notificationPhones || [];
    if (phones.length === 0) {
      return res.json({ response: false, msg: "No notification phones configured. Go to Settings to add phone numbers." });
    }

    const timezone = req.body.timezone || 'America/New_York';
    const now = new Date();
    const today = now.toLocaleDateString('en-CA', { timeZone: timezone });
    const tomorrow = new Date(now.getTime() + 86400000)
      .toLocaleDateString('en-CA', { timeZone: timezone });

    const [todayAppts, tomorrowAppts] = await Promise.all([
      Appointment.find({ doctorID: req.user, time: { $regex: `^${today}`, $options: 'i' } })
        .sort({ time: 1 }),
      Appointment.find({ doctorID: req.user, time: { $regex: `^${tomorrow}`, $options: 'i' } })
        .sort({ time: 1 })
    ]);

    // Build schedule message
    const todayText = `📅 Today (${today}):\n${formatSchedule(today, todayAppts)}`;
    const tomorrowText = `📅 Tomorrow (${tomorrow}):\n${formatSchedule(tomorrow, tomorrowAppts)}`;
    
    const clinicName = user.clinicName || 'Your Clinic';
    const msg = `🏥 ${clinicName} — Daily Schedule\n\n${todayText}\n\n${tomorrowText}\n\n— AI Dynamic`;

    // Send to all configured phone numbers
    const results = [];
    for (const phone of phones) {
      const ok = await sendMessage(msg, phone);
      results.push({ phone, sent: ok });
    }

    // Also send via email if businessMail is configured
    if (user.businessMail && user.appCode) {
      const nodemailer = require("nodemailer");
      const transporter = nodemailer.createTransport({
        port: 465, host: "smtp.gmail.com", service: "Gmail",
        auth: { user: user.businessMail, pass: user.appCode },
        secure: true,
      });
      try {
        await transporter.sendMail({
          from: user.businessMail,
          to: user.email,
          subject: `📅 ${clinicName} — Daily Schedule (${today})`,
          text: msg,
        });
        results.push({ email: user.email, sent: true });
      } catch (e) {
        results.push({ email: user.email, sent: false, error: e.message });
      }
    }

    const allSent = results.every(r => r.sent);
    return res.json({
      response: allSent,
      msg: allSent ? `Schedule sent to ${phones.length} number(s)` : "Some messages failed",
      results
    });
  } catch (e) {
    return res.json({ response: false, msg: e.message });
  }
});

/**
 * Trigger daily schedule delivery (cron-friendly, no auth needed if called internally).
 * GET /api/get/triggerDailySchedule?userId=XX
 */
const triggerDailySchedule = asyncHandler(async (req, res) => {
  const userId = req.query.userId;
  if (!userId) return res.json({ response: false, msg: "userId required" });

  const user = await User.findOne({ _id: userId, sendDailySchedule: true });
  if (!user) return res.json({ response: false, msg: "User not found or daily schedule disabled" });

  // Miami (America/New_York) 7AM gate. Cron fires 11:00 and 12:00 UTC; only the run
  // that maps to 7:00 Miami passes — DST-safe without CRON_TZ (which would shift other jobs).
  // force=1 bypasses the gate for manual testing/ops.
  const miamiHour = Number(new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }));
  const force = req.query.force === '1';
  if (miamiHour !== 7 && !force) return res.json({ response: true, skipped: true, msg: `Skipped — Miami hour ${miamiHour}, not 7am` });

  const phones = user.notificationPhones || [];
  if (phones.length === 0) return res.json({ response: false, msg: "No phones configured" });

  const timezone = 'America/New_York';
  const now = new Date();
  const today = now.toLocaleDateString('en-CA', { timeZone: timezone });
  const tomorrow = new Date(now.getTime() + 86400000)
    .toLocaleDateString('en-CA', { timeZone: timezone });

  const [todayAppts, tomorrowAppts] = await Promise.all([
    Appointment.find({ doctorID: userId, time: { $regex: `^${today}`, $options: 'i' } }).sort({ time: 1 }),
    Appointment.find({ doctorID: userId, time: { $regex: `^${tomorrow}`, $options: 'i' } }).sort({ time: 1 })
  ]);

  const todayText = `📅 Today (${today}):\n${formatSchedule(today, todayAppts)}`;
  const tomorrowText = `📅 Tomorrow (${tomorrow}):\n${formatSchedule(tomorrow, tomorrowAppts)}`;
  const msg = `🏥 ${user.clinicName || 'Your Clinic'} — Daily Schedule\n\n${todayText}\n\n${tomorrowText}\n\n— AI Dynamic`;

  const results = [];
  for (const phone of phones) {
    const ok = await sendMessage(msg, phone);
    results.push({ phone, sent: ok });
  }

  // Email delivery — same nodemailer pattern as sendDailySchedule. Sends to the user's
  // account email (drjeffreydraesel@gmail.com for the cron user). businessMail/appCode = Gmail app password.
  if (user.businessMail && user.appCode) {
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
      port: 465, host: "smtp.gmail.com", service: "Gmail",
      auth: { user: user.businessMail, pass: user.appCode },
      secure: true,
    });
    try {
      await transporter.sendMail({
        from: user.businessMail,
        to: user.email,
        subject: `📅 ${user.clinicName || 'Your Clinic'} — Daily Schedule (${today})`,
        text: msg,
      });
      results.push({ email: user.email, sent: true });
    } catch (e) {
      results.push({ email: user.email, sent: false, error: e.message });
    }
  } else {
    results.push({ email: user.email || '(none)', sent: false, error: 'businessMail/appCode not configured' });
  }

  return res.json({ response: true, msg: `Sent to ${results.filter(r=>r.sent).length}/${results.length} number(s), email ${results.find(r=>r.email) ? (results.find(r=>r.email).sent ? 'OK' : 'FAILED') : 'n/a'}`, results });
});

function normalizeUsE164(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.startsWith('1')) return '+' + digits;
  if (String(raw || '').trim().startsWith('+') && digits.length >= 10) return '+' + digits;
  return null;
}

/**
 * Send or dry-run preview an SMS or Email campaign via Twilio / Nodemailer.
 * POST /api/post/sendSmsCampaign
 * Body: { campaignId, message, emailSubject?: string, recipients?: [{name, phone, email}], audience?: string, channel?: 'sms'|'email'|'both', dryRun?: boolean }
 */
const sendSmsCampaign = asyncHandler(async (req, res) => {
  try {
    const { campaignId = 'custom', message, emailSubject, recipients, audience = 'custom', channel = 'sms', dryRun = true } = req.body || {};
    const rawMsg = String(message || '').trim();
    if (!rawMsg) return res.status(400).json({ response: false, msg: 'Campaign message is required.' });
    if (rawMsg.length > 2000) return res.status(400).json({ response: false, msg: 'Message too long (max 2000 chars).' });

    const user = await User.findById(req.user)
      .select('clinicName website email businessMail phone_number Address notificationPhones')
      .lean()
      .catch(() => null);

    const clinicName = (user && user.clinicName) || process.env.CLINIC_NAME || 'Innovative Medical Wellness';
    const clinicWebsite = (user && user.website) || process.env.CLINIC_WEBSITE || 'https://innovativemedicalwellness.com';
    const companyEmail = (user && (user.businessMail || user.email)) || 'info@innovativemedicalwellness.com';
    const clinicPhone = (user && user.phone_number) || '305-864-1373';
    const clinicAddress = (user && user.Address) || process.env.CLINIC_ADDRESS || 'North Miami Beach, FL';
    const jasmelEmail = 'jasmelacosta@gmail.com';

    // TCPA Opt-Out Enforcement: load phones whose latest opt-in/out event is STOP/UNSUBSCRIBE
    const optedOutPhones = new Set();
    if (ActivityLog && typeof ActivityLog.find === 'function') {
      const prefLogs = await ActivityLog.find({
        action: 'campaign_sms_reply',
        $or: [{ 'details.isOptOut': true }, { 'details.isResubscribe': true }],
      })
        .sort({ createdAt: 1 })
        .select('details.from details.isOptOut details.isResubscribe')
        .lean()
        .catch(() => []);
      prefLogs.forEach((l) => {
        const p = normalizeUsE164(l && l.details && l.details.from);
        if (!p) return;
        if (l.details.isOptOut) optedOutPhones.add(p);
        else if (l.details.isResubscribe) optedOutPhones.delete(p);
      });
    }

    // Strict internal staff & company exclusion registry.
    // Explicit user constraint: Never text/email Jeffrey Draesel/Draysol, Maria Draesel/Draysol, Caitlyn Moore, Caitlyn Draesel/Draysol, or company staff.
    const internalPhones = new Set();
    if (user) {
      if (user.phone_number) {
        const p0 = normalizeUsE164(user.phone_number);
        if (p0) internalPhones.add(p0);
      }
      if (Array.isArray(user.notificationPhones)) {
        user.notificationPhones.forEach((ph) => {
          const p = normalizeUsE164(ph);
          if (p) internalPhones.add(p);
        });
      }
    }

    function isExcludedCompanyContact(name, email, phone) {
      const n = String(name || '').toLowerCase();
      const em = String(email || '').toLowerCase();
      const ph = normalizeUsE164(phone);

      // Blocked staff and family name patterns
      const blockedNamePatterns = [
        /jeffrey/i,
        /draesel/i,
        /draysol/i,
        /maria/i,
        /caitlyn/i,
        /caitlin/i,
        /moore/i,
        /\badmin\b/i,
        /\bstaff\b/i,
        /\baims\b/i,
        /innovative\s*medical/i,
        /test\s*patient/i,
      ];

      for (const pat of blockedNamePatterns) {
        if (pat.test(n)) return true;
      }

      // Blocked internal email patterns
      if (em) {
        if (/draesel|draysol|caitlyn|jasmel\.?acosta/i.test(em)) return true;
        if (user && (em === String(user.email || '').toLowerCase() || em === String(user.businessMail || '').toLowerCase())) return true;
      }

      // Blocked internal clinic and doctor notification phone numbers, or TCPA opted-out numbers
      if (ph && (internalPhones.has(ph) || optedOutPhones.has(ph))) return true;

      return false;
    }

    const hasStop = /reply\s+stop/i.test(rawMsg);
    const finalTemplate = hasStop ? rawMsg : `${rawMsg}\nReply STOP to opt out.`;

    let targets = [];
    let excludedCount = 0;

    if (Array.isArray(recipients) && recipients.length) {
      recipients.forEach((r) => {
        if (isExcludedCompanyContact(r.name, r.email, r.phone)) {
          excludedCount++;
        } else {
          const ph = normalizeUsE164(r.phone);
          const em = String(r.email || '').trim();
          if (ph || em) targets.push({ name: r.name || 'Patient', phone: ph, email: em });
        }
      });
    } else {
      const pats = await Patient.find({ doc_id: req.user })
        .select('fullName email phoneNumber visitDates updatedAt createdAt')
        .limit(1000)
        .lean();
      const now = Date.now();
      const filtered = pats.filter((p) => {
        if (isExcludedCompanyContact(p.fullName, p.email, p.phoneNumber)) {
          excludedCount++;
          return false;
        }
        const phone = normalizeUsE164(p.phoneNumber);
        const email = String(p.email || '').trim();
        if (channel === 'sms' && !phone) return false;
        if (channel === 'email' && !email) return false;
        if (channel === 'both' && !phone && !email) return false;

        if (audience === 'inactive_60d') {
          const last = Array.isArray(p.visitDates) && p.visitDates.length ? p.visitDates[p.visitDates.length - 1] : null;
          if (!last) return true;
          const ts = Date.parse(last);
          return !isNaN(ts) && (now - ts) > 60 * 86400000;
        }
        if (audience === 'completed_recent_7d') {
          const last = Array.isArray(p.visitDates) && p.visitDates.length ? p.visitDates[p.visitDates.length - 1] : null;
          if (!last) return false;
          const ts = Date.parse(last);
          return !isNaN(ts) && (now - ts) <= 7 * 86400000;
        }
        return true;
      });
      targets = filtered.map((p) => ({
        name: p.fullName || 'Patient',
        phone: normalizeUsE164(p.phoneNumber),
        email: String(p.email || '').trim()
      }));
    }

    // Deduplicate by normalized phone (or email when phone is absent) and cap batch at 1000 per call
    const seen = new Set();
    const deduped = [];
    for (const t of targets) {
      const key = t.phone ? `ph:${t.phone}` : (t.email ? `em:${t.email.toLowerCase()}` : '');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      deduped.push(t);
      if (deduped.length >= 1000) break;
    }

    const renderBody = (name) => finalTemplate
      .replace(/\{\{\s*name\s*\}\}/gi, String(name || 'there').split(/\s+/)[0])
      .replace(/\{\{\s*clinic\s*\}\}/gi, clinicName)
      .replace(/\{\{\s*website\s*\}\}/gi, clinicWebsite)
      .replace(/\{\{\s*company_email\s*\}\}/gi, companyEmail)
      .replace(/\{\{\s*contact_email\s*\}\}/gi, jasmelEmail)
      .replace(/\{\{\s*phone\s*\}\}/gi, clinicPhone);

    const SERVICE_LINKS = {
      exomind: 'https://innovativemedicalwellness.com/en/brain-health',
      biohacking: 'https://innovativemedicalwellness.com/en/biohacking-and-optimization',
      weightLoss: 'https://innovativemedicalwellness.com/en/weight-loss-programs',
      antiAging: 'https://innovativemedicalwellness.com/en/anti-aging-medicine',
      regenerative: 'https://innovativemedicalwellness.com/en/regenerative-medicine',
      chiroPt: 'https://innovativemedicalwellness.com/en/chiropractic-and-physical-therapy',
    };

    const EMAIL_PRESETS = {
      dec_yearend_benefits: {
        subject: `Year-End Wellness Check-In & Featured Programs — ${clinicName}`,
        heroTitle: `Year-End Benefits &amp; Wellness Check-In`,
        intro: `As December begins, we want to send a helpful year-end reminder from <strong>${clinicName}</strong>. For many patients, annual health insurance deductibles, HSA, and FSA wellness funds reset on December 31—making early December a great time to schedule any remaining evaluations or supportive visits before holiday schedules fill up.`,
        highlight: `<strong>December Schedule &amp; Featured Physician-Guided Programs:</strong><br>
        Whether you are looking to complete year-end <strong>Chiropractic &amp; Physical Therapy</strong> visits or explore our expanded offerings—including <strong>EXOMIND™ Brain Wellness</strong>, <strong>Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, and <strong>Regenerative Medicine</strong>—our clinical team would be glad to speak with you (in-office evaluation required for candidacy; insurance/HSA/FSA eligibility varies by plan).`,
        ctaSubject: 'Year-End Consultation & Program Inquiry',
        closing: 'Wishing you a healthy, stress-free December!',
      },
      dec_hanukkah: {
        subject: `Warm Hanukkah Wishes from ${clinicName} 🕎`,
        heroTitle: `Warm Hanukkah Wishes from ${clinicName}`,
        intro: `As the Festival of Lights begins, all of us at <strong>${clinicName}</strong> wish you, your family, and your loved ones a joyful, peaceful, and healthy Hanukkah.`,
        highlight: `<strong>Here for Your Health Through the Holiday Season:</strong><br>
        Holiday travel, hosting, and busy schedules can take a toll on your energy, mental clarity, and mobility. Our office has December consultation openings for <strong>EXOMIND™ Brain Wellness</strong>, <strong>Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, <strong>Regenerative Medicine</strong>, and <strong>Chiropractic &amp; Physical Therapy</strong> (in-office evaluation required for candidacy).`,
        ctaSubject: 'December Consultation & Program Inquiry',
        closing: 'Chag Sameach — wishing you eight bright nights of peace and wellness!',
      },
      dec_christmas_holidays: {
        subject: `Warm Holiday & Christmas Wishes from ${clinicName} 🎄`,
        heroTitle: `Warm Holiday &amp; Christmas Wishes`,
        intro: `From our entire clinical team at <strong>${clinicName}</strong>, we wish you and your family a Merry Christmas and a warm, peaceful holiday season. Thank you for allowing us to be part of your health and wellness journey throughout the year.`,
        highlight: `<strong>Holiday Hours &amp; Looking Ahead to the New Year:</strong><br>
        Our office is happy to help you coordinate any pre- or post-holiday appointments. We also invite you to explore our physician-guided programs—<strong>EXOMIND™</strong>, <strong>Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, <strong>Regenerative Medicine</strong>, and <strong>Chiropractic &amp; Physical Therapy</strong>—during an individualized in-office consultation.`,
        ctaSubject: 'Holiday & New Year Consultation Inquiry',
        closing: 'Wishing you and your loved ones a restful, healthy, and joyful holiday season!',
      },
      dec_new_year_2027: {
        subject: `Happy New Year 2027 from ${clinicName} — Start Strong ✨`,
        heroTitle: `Happy New Year 2027 from ${clinicName}`,
        intro: `As we welcome 2027, everyone at <strong>${clinicName}</strong> wishes you a healthy, energized, and fulfilling New Year!`,
        highlight: `<strong>Start 2027 With a Personalized Physician-Guided Plan:</strong><br>
        A new year is the ideal time to invest in your mental wellness, longevity, and physical strength. Schedule a January consultation to learn more about <strong>EXOMIND™ Brain Wellness</strong>, <strong>Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, <strong>Regenerative Medicine</strong>, and <strong>Chiropractic &amp; Physical Therapy</strong> (in-office clinical evaluation required for candidacy).`,
        ctaSubject: '2027 Wellness & Program Consultation Inquiry',
        closing: 'Here is to a strong, healthy, and vibrant 2027!',
      },
      reactivation_60d: {
        subject: `Checking In From ${clinicName} — EXOMIND™, Weight Loss, Anti-Aging & Care Options`,
        heroTitle: `Checking In From ${clinicName} — New Protocols &amp; Programs`,
        intro: `It has been a while since we last saw you at <strong>${clinicName}</strong>, and our team wanted to personally check in and share our expanded physician-guided clinical programs.`,
        highlight: `<strong>Practice Update — Expanded Clinical &amp; Wellness Programs:</strong><br>
        Whenever you have a moment, we would be glad to talk with you about our current offerings, including <strong>EXOMIND™ Brain Wellness &amp; Biohacking</strong>, <strong>Medical Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, <strong>Regenerative Medicine</strong>, and <strong>Chiropractic &amp; Physical Therapy</strong>. All care plans are tailored individually following an in-office evaluation.`,
        ctaSubject: 'Consultation & Care Programs Inquiry',
        closing: 'We look forward to hearing from you whenever the timing is right.',
      },
      post_visit_review: {
        subject: `Thank You for Visiting ${clinicName} — Quick Follow-Up`,
        heroTitle: `Thank You for Visiting ${clinicName}`,
        intro: `Thank you for coming in to see us at <strong>${clinicName}</strong>. We appreciate the trust you place in our clinical team and hope your recent visit was helpful and comfortable.`,
        highlight: `<strong>Follow-Up, Reviews &amp; Additional Care Options:</strong><br>
        If you have any non-urgent scheduling questions or would like to ask about our other physician-guided services—such as <strong>EXOMIND™</strong>, <strong>Weight Loss Programs</strong>, <strong>Anti-Aging Medicine</strong>, <strong>Regenerative Medicine</strong>, or <strong>Chiropractic &amp; Physical Therapy</strong>—simply reply or call our office. If you enjoyed your visit, we deeply appreciate a brief Google review!`,
        ctaSubject: 'Follow-Up Appointment Question',
        closing: 'Thank you again for choosing our practice!',
      },
    };

    const baseCampKey = String(campaignId || '').replace(/_test$/i, '');
    const preset = EMAIL_PRESETS[baseCampKey] || EMAIL_PRESETS.dec_christmas_holidays;
    const sub = String(emailSubject || '').trim() || preset.subject;

    const renderHtml = (name) => `
<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  body { margin:0; padding:0; background:#F4F1E8; font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; color:#1A1916; }
  .email-container { max-width:600px; margin:24px auto; background:#ffffff; border-radius:14px; overflow:hidden; border:1px solid #D9CCA6; box-shadow:0 4px 15px rgba(0,0,0,0.06); }
  .header { background:#0F766E; color:#ffffff; padding:24px 20px; text-align:center; }
  .header h1 { margin:0; font-size:21px; font-weight:800; }
  .content { padding:26px 24px; line-height:1.6; font-size:15px; color:#334155; }
  .highlight-box { background:#F8FAFC; border-left:4px solid #0F766E; padding:14px 16px; margin:18px 0; border-radius:0 8px 8px 0; }
  .channels { margin:20px 0; padding:0; list-style:none; }
  .channels li { margin-bottom:10px; font-weight:600; color:#0F172A; }
  .btn { display:inline-block; background:#0F766E; color:#ffffff !important; padding:12px 22px; text-decoration:none; border-radius:8px; font-weight:700; font-size:14px; margin:8px 4px; }
  .footer { background:#F1F5F9; padding:16px 20px; text-align:center; font-size:11.5px; color:#64748B; border-top:1px solid #E2E8F0; line-height:1.5; }
</style>
</head>
<body>
<div class="email-container">
  <div class="header">
    <h1>${preset.heroTitle}</h1>
  </div>
  <div class="content">
    <p>Dear ${String(name || 'there').split(/\s+/)[0]},</p>
    <p>${preset.intro}</p>
    
    <div class="highlight-box">
      ${preset.highlight}
    </div>

    <div style="background:#F0FDFA; border:1px solid #99F6E4; border-radius:10px; padding:14px 16px; margin:16px 0;">
      <div style="font-weight:800; color:#115E59; margin-bottom:8px; font-size:14px;">Explore Our Featured Programs &amp; Services:</div>
      <ul style="margin:0; padding-left:18px; line-height:1.7; font-size:14px;">
        <li>🧠 <a href="${SERVICE_LINKS.exomind}" style="color:#0F766E; font-weight:700;">EXOMIND™ Brain Wellness</a> &amp; <a href="${SERVICE_LINKS.biohacking}" style="color:#0F766E; font-weight:700;">Biohacking &amp; Optimization</a></li>
        <li>⚖️ <a href="${SERVICE_LINKS.weightLoss}" style="color:#0F766E; font-weight:700;">Medical Weight Loss Programs</a></li>
        <li>✨ <a href="${SERVICE_LINKS.antiAging}" style="color:#0F766E; font-weight:700;">Anti-Aging Medicine</a></li>
        <li>🌿 <a href="${SERVICE_LINKS.regenerative}" style="color:#0F766E; font-weight:700;">Regenerative Medicine</a></li>
        <li>🦴 <a href="${SERVICE_LINKS.chiroPt}" style="color:#0F766E; font-weight:700;">Chiropractic &amp; Physical Therapy</a></li>
      </ul>
    </div>

    <p>If you would like to learn more or schedule a consultation, you can reach us in whichever way is easiest for you:</p>
    <ul class="channels">
      <li>📱 <strong>Text:</strong> Reply directly to our clinic SMS line</li>
      <li>📧 <strong>Email:</strong> <a href="mailto:${companyEmail}?cc=${jasmelEmail}">${companyEmail}</a> or <a href="mailto:${jasmelEmail}">${jasmelEmail}</a></li>
      <li>🌐 <strong>Website:</strong> <a href="${clinicWebsite}">${clinicWebsite}</a></li>
      <li>📞 <strong>Phone:</strong> Call us at ${clinicPhone} &mdash; or reply and let us know if you prefer that we call you.</li>
    </ul>

    <div style="text-align:center; margin:24px 0 12px;">
      <a href="${clinicWebsite}" class="btn">Visit Our Website</a>
      <a href="mailto:${companyEmail}?cc=${jasmelEmail}&subject=${encodeURIComponent(preset.ctaSubject)}" class="btn" style="background:#2F62B5;">Email Our Office</a>
    </div>

    <p>${preset.closing}</p>
    <p style="margin-bottom:0;">Warmest regards,<br><strong>${clinicName} Team</strong></p>
  </div>
  <div class="footer">
    <strong>${clinicName}</strong> &bull; ${clinicAddress} &bull; ${clinicPhone}<br>
    <em>Medical &amp; HIPAA Notice: This message is for general informational purposes only and does not constitute medical advice. Individual results vary; all treatments require an in-office clinical evaluation. Please do not reply with sensitive personal health information (PHI).</em><br>
    To stop receiving clinic emails, <a href="mailto:${companyEmail}?subject=Unsubscribe">click here to unsubscribe</a> or reply UNSUBSCRIBE.
  </div>
</div>
</body>
</html>`;

    if (dryRun) {
      const sample = deduped[0] || { name: 'Patient', phone: '+13055551234', email: 'patient@example.com' };
      return res.json({
        response: true,
        dryRun: true,
        campaignId,
        channel,
        audience,
        recipientCount: deduped.length,
        excludedStaffCount: excludedCount,
        sampleRecipients: deduped.slice(0, 10),
        sampleSubject: sub,
        sampleMessage: renderBody(sample.name),
        sampleHtml: renderHtml(sample.name),
      });
    }

    const results = [];
    let transporter = null;
    let fromAddress = `"${clinicName}" <${process.env.SMTP_FROM_EMAIL || companyEmail}>`;
    const replyToAddress = process.env.SMTP_REPLY_TO || 'info@innovativemedicalwellness.com';
    if (channel === 'email' || channel === 'both') {
      const nodemailer = require('nodemailer');
      if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        const smtpPort = Number(process.env.SMTP_PORT || 587);
        transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        fromAddress = process.env.SMTP_FROM || `"${clinicName}" <info@innovativemedicalwellness.com>`;
      } else if (user && user.businessMail && user.appCode) {
        transporter = nodemailer.createTransport({
          port: 465, host: 'smtp.gmail.com', service: 'Gmail',
          auth: { user: user.businessMail, pass: user.appCode },
          secure: true,
        });
        fromAddress = `"${clinicName}" <${user.businessMail}>`;
      } else if (process.env.NODE_MAILER_USER && process.env.NODE_MAILER_PASS) {
        transporter = nodemailer.createTransport({
          port: 465, host: 'smtp.gmail.com', service: 'Gmail',
          auth: { user: process.env.NODE_MAILER_USER, pass: process.env.NODE_MAILER_PASS },
          secure: true,
        });
        fromAddress = `"${clinicName}" <${process.env.NODE_MAILER_USER}>`;
      }
    }

    for (const t of deduped) {
      let smsSent = false;
      let emailSent = false;
      let error = null;

      // SMS Delivery
      if ((channel === 'sms' || channel === 'both') && t.phone) {
        try {
          const ok = await sendMessage(renderBody(t.name), t.phone);
          smsSent = ok !== false;
        } catch (e) {
          error = e.message;
        }
      }

      // Email Delivery (Brevo API primary -> Custom SMTP -> Gmail fallback)
      if ((channel === 'email' || channel === 'both') && t.email) {
        try {
          if (process.env.BREVO_API_KEY) {
            await sendViaBrevoApi({
              to: t.email,
              subject: sub,
              text: renderBody(t.name),
              html: renderHtml(t.name),
              senderName: clinicName,
              senderEmail: process.env.SMTP_FROM_EMAIL || 'info@innovativemedicalwellness.com',
              replyToEmail: replyToAddress,
            });
            emailSent = true;
          } else if (transporter) {
            await transporter.sendMail({
              from: fromAddress,
              replyTo: replyToAddress,
              to: t.email,
              subject: sub,
              text: renderBody(t.name),
              html: renderHtml(t.name),
            });
            emailSent = true;
          }
        } catch (e) {
          error = (error ? error + '; ' : '') + 'Email error: ' + e.message;
        }
      }

      const sent = (channel === 'both') ? (smsSent || emailSent) : (channel === 'email' ? emailSent : smsSent);
      results.push({ name: t.name, phone: t.phone, email: t.email, sent, smsSent, emailSent, error });
    }

    const sentCount = results.filter((r) => r.sent).length;
    if (ActivityLog && typeof ActivityLog.create === 'function') {
      ActivityLog.create({
        userId: req.user,
        action: 'campaign_sent',
        details: { campaignId, channel, audience, recipientCount: deduped.length, sentCount, failedCount: results.length - sentCount },
      }).catch(() => {});
    }
    return res.json({
      response: true,
      dryRun: false,
      campaignId,
      channel,
      recipientCount: deduped.length,
      sentCount,
      failedCount: results.length - sentCount,
      results,
    });
  } catch (error) {
    console.error('sendSmsCampaign error:', error);
    return res.status(500).json({ response: false, msg: error.message });
  }
});

/**
 * Twilio Inbound SMS Webhook — receives patient text replies to +18332164335.
 * POST /api/post/twilioInbound
 */
const twilioInbound = asyncHandler(async (req, res) => {
  // Kill switch mutes the REPLY only - opt-out/resubscribe records must still persist
  const muted = process.env.AIMS_OUTBOUND_DISABLED === "true";
  try {
    const fromRaw = (req.body && (req.body.From || req.body.from)) || '';
    const bodyText = String((req.body && (req.body.Body || req.body.body)) || '').trim();
    const messageSid = (req.body && req.body.MessageSid) || '';
    const fromE164 = normalizeUsE164(fromRaw) || String(fromRaw).trim();
    const digits10 = String(fromE164).replace(/\D/g, '').slice(-10);

    let matchedPatient = null;
    if (digits10.length === 10 && Patient && typeof Patient.findOne === 'function') {
      matchedPatient = await Patient.findOne({
        phoneNumber: { $regex: digits10.split('').join('\\D*') },
      }).select('_id fullName email doc_id').lean().catch(() => null);
    }

    const isOptOut = /^\s*(stop|unsubscribe|cancel|end|quit)\s*$/i.test(bodyText);
    const isResubscribe = /^\s*(start|unstop|yes)\s*$/i.test(bodyText);

    if (ActivityLog && typeof ActivityLog.create === 'function') {
      await ActivityLog.create({
        userId: (matchedPatient && matchedPatient.doc_id) || undefined,
        action: 'campaign_sms_reply',
        details: {
          from: fromE164,
          patientId: matchedPatient ? String(matchedPatient._id) : null,
          patientName: matchedPatient ? matchedPatient.fullName : 'Unmatched Number',
          body: bodyText.slice(0, 1000),
          messageSid,
          isOptOut,
          isResubscribe,
        },
      }).catch(() => {});
    }

    // Forward patient reply to clinic / Jasmel email if configured
    if (!isOptOut && !isResubscribe && process.env.NODE_MAILER_USER && process.env.NODE_MAILER_PASS) {
      try {
        const nodemailer = require('nodemailer');
        const transporter = nodemailer.createTransport({
          port: 465, host: 'smtp.gmail.com', service: 'Gmail',
          auth: { user: process.env.NODE_MAILER_USER, pass: process.env.NODE_MAILER_PASS },
          secure: true,
        });
        const who = matchedPatient ? `${matchedPatient.fullName} (${fromE164})` : fromE164;
        await transporter.sendMail({
          from: process.env.NODE_MAILER_USER,
          to: 'jasmelacosta@gmail.com',
          subject: `📱 Patient SMS Reply from ${who}`,
          text: `Patient: ${who}\nMessage:\n${bodyText}\n\nReceived: ${new Date().toISOString()}`,
        });
      } catch (_) {}
    }

    res.set('Content-Type', 'text/xml');
    if (muted) {
      console.log('[AIMS] inbound reply muted - no auto-reply sent');
      return res.send('<Response></Response>');
    }
    if (isOptOut) {
      return res.send('<Response><Message>You have been unsubscribed from Innovative Medical Wellness text messages. Reply START to resubscribe.</Message></Response>');
    }
    if (isResubscribe) {
      return res.send('<Response><Message>You have been resubscribed to Innovative Medical Wellness text messages. Reply STOP anytime to opt out.</Message></Response>');
    }
    return res.send('<Response><Message>Thank you for messaging Innovative Medical Wellness! Our team received your text and will reply or call you shortly.</Message></Response>');
  } catch (e) {
    res.set('Content-Type', 'text/xml');
    return res.send('<Response></Response>');
  }
});

/**
 * Campaign Monitoring & Patient Reply Stats
 * GET /api/get/campaignStats
 */
const getCampaignStats = asyncHandler(async (req, res) => {
  try {
    if (!ActivityLog || typeof ActivityLog.find !== 'function') {
      return res.json({ response: true, campaignsSent: 0, repliesReceived: 0, campaigns: [], replies: [] });
    }
    const [campaigns, replies] = await Promise.all([
      ActivityLog.find({ action: 'campaign_sent' }).sort({ createdAt: -1 }).limit(25).lean().catch(() => []),
      ActivityLog.find({ action: 'campaign_sms_reply' }).sort({ createdAt: -1 }).limit(50).lean().catch(() => []),
    ]);
    return res.json({
      response: true,
      campaignsSent: campaigns.length,
      repliesReceived: replies.length,
      campaigns: campaigns.map((c) => ({ id: c._id, at: c.createdAt, ...(c.details || {}) })),
      replies: replies.map((r) => ({ id: r._id, at: r.createdAt, ...(r.details || {}) })),
    });
  } catch (e) {
    return res.status(500).json({ response: false, msg: e.message });
  }
});

module.exports = {
  updateNotificationSettings,
  getDailySchedule,
  sendDailySchedule,
  triggerDailySchedule,
  sendSmsCampaign,
  twilioInbound,
  getCampaignStats,
};
