/**
 * Multi-channel Clinic Alert Notifier (Email via Brevo + SMS via Twilio + Telegram Bot)
 * Fires whenever a patient Confirms, Requests Reschedule, or Cancels an appointment.
 */
const { sendViaBrevoApi } = require('./brevoMailer');
const { sendMessage } = require('../controllers/Twilio/twilio');

function toE164(raw) {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 10) return '+1' + d;
  if (d.length === 11 && d[0] === '1') return '+' + d;
  if (String(raw || '').trim().startsWith('+') && d.length >= 10) return '+' + d;
  return null;
}

async function sendTelegramAlert(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { ok: false, skipped: 'TELEGRAM_BOT_TOKEN/TELEGRAM_CHAT_ID not configured' };
  const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Telegram HTTP ${resp.status}: ${body.slice(0, 200)}`);
  }
  return { ok: true };
}

async function notifyClinicAppointmentEvent({ eventType, patientName, phone, apptTime, patientId, apptId, note, clinicNotificationPhones }) {
  const who = patientName || 'A patient';
  const labels = {
    confirmed: '✅ Patient CONFIRMED Appointment',
    reschedule: '🔄 Patient REQUESTED RESCHEDULE',
    cancelled: '❌ Patient CANCELLED Appointment',
  };
  const title = labels[eventType] || `📅 Appointment Update: ${eventType}`;
  const chartUrl = patientId ? `https://aimedicalscriber.com/PatientFich/${patientId}` : 'https://aimedicalscriber.com/AppointmentSelection';
  const noteLine = note ? `\nNote / Preferred Time: ${note}` : '';
  const summary = `${title}\nPatient: ${who}\nPhone: ${phone || 'N/A'}\nAppointment: ${apptTime || 'N/A'}${noteLine}\nChart: ${chartUrl}`;

  const out = { email: 'skipped', sms: 'skipped', telegram: 'skipped' };

  // 1. Email (Brevo API primary -> clinicAlertMail fallback left to caller if needed)
  const alertEmails = (process.env.CLINIC_ALERT_EMAIL || 'jasmelacosta@gmail.com')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.BREVO_API_KEY && alertEmails.length) {
    try {
      const r = await sendViaBrevoApi({
        to: alertEmails,
        subject: `${title} — ${who} (${apptTime || ''})`,
        text: summary,
        senderName: 'AIMS Clinic Alerts',
        senderEmail: process.env.SMTP_FROM_EMAIL || 'info@innovativemedicalwellness.com',
      });
      out.email = r && r.ok ? 'sent' : ((r && r.blocked) ? 'blocked:AIMS_OUTBOUND_DISABLED' : 'skipped');
    } catch (e) {
      out.email = `failed: ${e.message}`;
    }
  }

  // 2. SMS to configured alert numbers (CLINIC_ALERT_PHONES env or doctor notificationPhones)
  const rawPhones = process.env.CLINIC_ALERT_PHONES
    ? process.env.CLINIC_ALERT_PHONES.split(',')
    : (Array.isArray(clinicNotificationPhones) ? clinicNotificationPhones : []);
  const targets = [...new Set(rawPhones.map(toE164).filter(Boolean))];
  if (targets.length) {
    try {
      let sent = 0;
      for (const ph of targets.slice(0, 3)) {
        if (await sendMessage(summary, ph)) sent += 1;
      }
      out.sms = sent ? 'sent' : (process.env.AIMS_OUTBOUND_DISABLED === 'true' ? 'blocked:AIMS_OUTBOUND_DISABLED' : 'skipped');
    } catch (e) {
      out.sms = `failed: ${e.message}`;
    }
  }

  // 3. Telegram Bot alert (when TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID are set)
  try {
    const tg = await sendTelegramAlert(summary);
    out.telegram = tg.ok ? 'sent' : tg.skipped;
  } catch (e) {
    out.telegram = `failed: ${e.message}`;
  }

  return out;
}

module.exports = { notifyClinicAppointmentEvent, sendTelegramAlert };
