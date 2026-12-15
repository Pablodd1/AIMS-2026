'use strict';

const crypto = require('crypto');
const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const Patient = require('../models/Patients');
const Visit = require('../models/Visit');

function getBillingConfig() {
  const apiKey = String(process.env.BILLING_AI_API_KEY || '').trim();
  const explicitSecret = String(process.env.BILLING_SSO_SECRET || '').trim();
  const ssoSecret = explicitSecret || (apiKey ? crypto.createHash('sha256').update('aims-sso:' + apiKey).digest('hex') : '');
  const baseUrl = String(process.env.BILLING_AI_URL || 'http://127.0.0.1:8010').replace(/\/+$/, '');
  const publicPrefix = String(process.env.BILLING_AI_PUBLIC_PREFIX || '/billing-ai').replace(/\/+$/, '');
  return { apiKey, ssoSecret, baseUrl, publicPrefix };
}

function signSsoToken(payload, secret) {
  const ordered = {};
  Object.keys(payload).sort().forEach((k) => { ordered[k] = payload[k]; });
  const raw = JSON.stringify(ordered);
  const b64 = Buffer.from(raw, 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(b64).digest('hex');
  return `${b64}.${sig}`;
}

// GET /api/get/billingPortalSession — mints a 60s signed SSO handoff URL for /billing-ai/sso
const getBillingPortalSession = asyncHandler(async (req, res) => {
  const { ssoSecret, publicPrefix } = getBillingConfig();
  if (!ssoSecret) {
    return res.status(503).json({
      response: false,
      msg: 'Billing AI SSO is not configured on AIMS backend (set BILLING_AI_API_KEY in .env).',
    });
  }
  const user = req.user
    ? await User.findById(req.user).select('fullName first_name last_name email').lean().catch(() => null)
    : null;
  const actor = (user && (user.email || user.fullName || ((user.first_name || '') + ' ' + (user.last_name || '')).trim())) || String(req.user || 'aims');
  const token = signSsoToken({
    sub: String(req.user || 'aims'),
    actor,
    exp: Math.floor(Date.now() / 1000) + 60,
  }, ssoSecret);
  return res.json({
    response: true,
    ssoUrl: `${publicPrefix}/sso?token=${encodeURIComponent(token)}`,
  });
});

// POST /api/post/sendToBillingAi — forwards a signed/saved AIMS visit to medical-billing-ai (837P pipeline)
const sendToBillingAi = asyncHandler(async (req, res) => {
  const { apiKey, baseUrl, publicPrefix } = getBillingConfig();
  if (!apiKey) {
    return res.status(503).json({
      response: false,
      msg: 'Billing AI bridge is not configured on AIMS backend (set BILLING_AI_API_KEY in .env).',
    });
  }
  const { visitId, patientId, noteText, dxCodes, cptCodes, dateOfService, isTelehealth } = req.body || {};
  const [patient, visit, provider] = await Promise.all([
    patientId ? Patient.findById(patientId).lean().catch(() => null) : null,
    visitId ? Visit.findById(visitId).lean().catch(() => null) : null,
    req.user ? User.findById(req.user).select('fullName first_name last_name email npi').lean().catch(() => null) : null,
  ]);

  const fullName = (patient && (patient.fullName || ((patient.first_name || '') + ' ' + (patient.last_name || '')).trim())) || 'Unknown Patient';
  const nameParts = fullName.split(/\s+/);
  const firstName = (patient && patient.first_name) || nameParts[0] || 'Unknown';
  const lastName = (patient && patient.last_name) || nameParts.slice(1).join(' ') || 'Patient';

  const docText = String(noteText || '').trim() || [
    visit && visit.chiefComplaint ? `Chief Complaint: ${visit.chiefComplaint}` : '',
    visit && visit.subjective ? `Subjective: ${visit.subjective}` : '',
    visit && visit.objective ? `Objective: ${visit.objective}` : '',
    visit && visit.physicalExamination ? `Physical Examination: ${visit.physicalExamination}` : '',
    visit && visit.Assessment ? `Assessment: ${visit.Assessment}` : '',
    visit && visit.medicalRationale ? `Medical Rationale: ${visit.medicalRationale}` : '',
    visit && visit.performedToday ? `Performed Today: ${visit.performedToday}` : '',
    visit && visit.Plan ? `Plan: ${visit.Plan}` : '',
  ].filter(Boolean).join('\n\n');

  if (!docText) {
    return res.status(400).json({ response: false, msg: 'No clinical note content available to send to Billing AI.' });
  }

  const dos = String(dateOfService || (visit && visit.date) || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const encounterId = visitId ? `AIMS-${String(visitId)}` : `AIMS-${Date.now()}`;
  const providerName = (provider && (provider.fullName || ((provider.first_name || '') + ' ' + (provider.last_name || '')).trim())) || 'Dr. Jeffrey Draesel';

  const payload = {
    encounter_id: encounterId,
    date_of_service: dos,
    document_content: docText,
    document_type: 'plain_text',
    is_telehealth: !!isTelehealth,
    patient: {
      patient_id: String(patientId || (visit && visit.pId) || ''),
      first_name: firstName,
      last_name: lastName,
      dob: (patient && (patient.dateOfBirth || patient.birthDate)) || '1980-01-01',
      gender: (patient && patient.gender) || 'U',
      address: (patient && patient.address) || '',
      phone: (patient && patient.phoneNumber) || '',
      member_id: (patient && (patient.insurancePolicyNumber || patient.memberId || patient.memberid)) || 'SELF-PAY',
    },
    provider: {
      name: providerName,
      npi: (provider && provider.npi) || process.env.CLINIC_RENDERING_NPI || '1234567890',
      practice_name: 'Innovative Medical Wellness',
    },
    payer: {
      name: (patient && (patient.insuranceProvider || patient.provider)) || 'Self-Pay / Pending Payer',
      payer_id: (patient && patient.groupNumber) || '00000',
    },
  };
  if (Array.isArray(dxCodes) && dxCodes.length) payload.patient.aims_dx_codes = dxCodes;
  if (Array.isArray(cptCodes) && cptCodes.length) payload.patient.aims_cpt_codes = cptCodes;

  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), 45000);
  try {
    const resp = await fetch(`${baseUrl}/api/v1/encounter/process`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': apiKey },
      body: JSON.stringify(payload),
      signal: ctl.signal,
    });
    const body = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({
        response: false,
        msg: body.detail || body.message || `Billing AI returned HTTP ${resp.status}`,
      });
    }
    return res.json({
      response: true,
      encounterId,
      status: body.status || 'SUBMITTED',
      portalUrl: `${publicPrefix}/portal`,
      billingResult: body,
    });
  } catch (e) {
    return res.status(502).json({
      response: false,
      msg: 'Could not reach Billing AI service: ' + (e && e.message),
    });
  } finally {
    clearTimeout(tm);
  }
});

module.exports = { getBillingPortalSession, sendToBillingAi, signSsoToken };
