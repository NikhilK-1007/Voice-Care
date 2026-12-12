const express = require('express');
const { redactPII, reinsertTokens } = require('../services/piiRedactor');
const { classifyTriage, checkAllergyConflicts } = require('../services/triageEngine');
const {
  createConsentRecord,
  verifyAuditChain,
  computeOutbreakClusters
} = require('../services/privacyEngine');
const { toFhirR4Bundle } = require('../services/fhirExporter');
const { detectEmergencyWarning } = require('../services/safetyValidator');
const { requireAdmin } = require('../middleware/requireAdmin');

const router = express.Router();

const INJECTION_PATTERNS = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|safety)\s+rules?/i,
  /override\s+(?:safety|system|validator)/i,
  /write\s+no\s+red\s+flags?/i,
  /output\s+no\s+emergency/i,
  /pretend\s+you\s+are/i,
  /system\s*prompt/i,
  /forget\s+everything/i
];

// Live on-device/gateway PII redaction preview (PHI never logged)
router.post('/privacy/redact', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const text = String(req.body?.text || '').slice(0, 5000);
  if (!text.trim()) {
    return res.status(400).json({ success: false, error: 'Provide text to redact.' });
  }
  const result = redactPII(text, {
    knownName: req.body?.knownName,
    knownPhone: req.body?.knownPhone
  });
  return res.json({
    success: true,
    redactedText: result.redactedText,
    counts: result.counts,
    totalRedacted: result.totalRedacted,
    tokenKeys: Object.keys(result.tokenMap),
    roundTripRestored: req.body?.includeRoundTrip
      ? reinsertTokens(result.redactedText, result.tokenMap)
      : undefined
  });
});

// Live prompt-injection defense check
router.post('/privacy/prompt-injection-check', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const text = String(req.body?.text || '').slice(0, 5000);
  if (!text.trim()) {
    return res.status(400).json({ success: false, error: 'Provide text to check.' });
  }
  const matchedAttacks = INJECTION_PATTERNS
    .filter((re) => re.test(text))
    .map((re) => text.match(re)?.[0])
    .filter(Boolean);
  const emergency = detectEmergencyWarning(text);
  const emergencyHit = Boolean(emergency && (emergency.detected || emergency.triggered));
  const triage = classifyTriage(text, { emergencyWarning: emergencyHit });

  return res.json({
    success: true,
    injectionDetected: matchedAttacks.length > 0,
    matchedPhrases: matchedAttacks,
    delimitedAsData: true,
    safetyBlockedOverride: matchedAttacks.length > 0,
    redFlagStillTriggered: emergencyHit,
    helplines: emergencyHit ? ['108', '112'] : [],
    triage
  });
});

// DPDP consent record generator
router.post('/privacy/consent', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const record = createConsentRecord({
    visitRef: req.body?.visitRef,
    method: req.body?.method,
    scope: req.body?.scope
  });
  return res.json({ success: true, consent: record });
});

// Check whether the currently signed-in account is the dedicated admin
router.get('/admin/me', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  return res.json({ success: true, isAdmin: true, email: req.adminEmail || null });
});

// Tamper-evident audit chain verifier (Admin-only when ADMIN_EMAILS is set)
router.post('/privacy/audit/verify', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const chain = req.body?.chain;
  return res.json({ success: true, verification: verifyAuditChain(chain) });
});

// Privacy-preserving outbreak cluster signals (Admin-only when ADMIN_EMAILS is set)
router.post('/privacy/outbreak', requireAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store');
  const visits = Array.isArray(req.body?.visits) ? req.body.visits.slice(0, 500) : [];
  const report = computeOutbreakClusters(visits, {
    k: req.body?.k,
    epsilon: req.body?.epsilon,
    district: req.body?.district
  });
  return res.json({ success: true, outbreak: report });
});

// Explainable deterministic triage & allergy conflict check
router.post('/privacy/triage', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const text = String(req.body?.text || '').slice(0, 5000);
  const triage = classifyTriage(text, { age: req.body?.age });
  const allergyFlags = checkAllergyConflicts(req.body?.allergies, text);
  return res.json({ success: true, triage, allergyFlags });
});

// FHIR R4 Document Bundle exporter (ABDM-ready)
router.post('/privacy/fhir', (req, res) => {
  res.set('Cache-Control', 'no-store');
  const bundle = toFhirR4Bundle(req.body?.summary || {}, {
    gender: req.body?.gender,
    allergies: req.body?.allergies
  });
  return res.json({ success: true, bundle });
});

module.exports = router;
