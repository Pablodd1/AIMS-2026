/**
 * Brevo Transactional Email API helper (https://api.brevo.com/v3/smtp/email)
 * Uses existing process.env.BREVO_API_KEY so AIMS sends cleanly from
 * "Innovative Medical Wellness <info@innovativemedicalwellness.com>" without needing separate SMTP credentials.
 */
async function sendViaBrevoApi({ to, subject, html, text, senderName, senderEmail, replyToEmail, attachments }) {
  if (process.env.AIMS_OUTBOUND_DISABLED === "true") {
    console.log('[AIMS] outbound email BLOCKED ->', to);
    return { ok: false, blocked: true, reason: 'AIMS_OUTBOUND_DISABLED' };
  }
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) {
    throw new Error('BREVO_API_KEY is not configured');
  }
  const fromEmail = senderEmail || process.env.SMTP_FROM_EMAIL || 'info@innovativemedicalwellness.com';
  const fromName = senderName || process.env.CLINIC_NAME || 'Innovative Medical Wellness';
  const replyEmail = replyToEmail || process.env.SMTP_REPLY_TO || fromEmail;

  const recipients = (Array.isArray(to) ? to : [to])
    .map((e) => String(e || '').trim())
    .filter(Boolean)
    .map((email) => ({ email }));

  if (!recipients.length) {
    throw new Error('No recipient email provided');
  }

  const payload = {
    sender: { name: fromName, email: fromEmail },
    replyTo: { name: fromName, email: replyEmail },
    to: recipients,
    subject: String(subject || '(No Subject)'),
  };
  if (html) payload.htmlContent = String(html);
  if (text) payload.textContent = String(text);
  if (Array.isArray(attachments) && attachments.length) {
    payload.attachment = attachments
      .filter((a) => a && a.filename && a.content)
      .map((a) => ({
        name: a.filename,
        content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : String(a.content),
      }));
  }

  const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'content-type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Brevo API HTTP ${resp.status}: ${errText.slice(0, 300)}`);
  }
  const data = await resp.json().catch(() => ({}));
  return { ok: true, messageId: data.messageId || null };
}

module.exports = { sendViaBrevoApi };
