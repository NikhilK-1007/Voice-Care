/**
 * VoiceCare FHIR R4 Export Builder (ABDM-Ready Interoperability)
 *
 * Converts a VoiceCare 8-section consultation summary into a clean FHIR R4
 * Document Bundle containing:
 *   - Composition (structured clinical intake note)
 *   - Patient (tokenized / anonymized ID, no Aadhaar required)
 *   - Observation resources for stated symptoms & duration
 *   - AllergyIntolerance when allergies are recorded
 */

function toFhirR4Bundle(summary = {}, options = {}) {
  const now = new Date().toISOString();
  const bundleId = String(summary.id || `vc-${Date.now()}`).replace(/[^A-Za-z0-9-]/g, '-');
  const patientRef = `Patient/anon-${bundleId.slice(0, 12)}`;
  const sections = summary.englishSections || summary.sections || summary || {};
  const symptoms = Array.isArray(sections.symptoms) ? sections.symptoms : [];

  const entries = [
    {
      fullUrl: `urn:uuid:comp-${bundleId}`,
      resource: {
        resourceType: 'Composition',
        id: `comp-${bundleId}`,
        status: 'preliminary',
        type: {
          coding: [
            {
              system: 'http://loinc.org',
              code: '34117-2',
              display: 'History and physical note'
            }
          ]
        },
        subject: { reference: patientRef },
        date: summary.createdAt || now,
        title: 'VoiceCare Clinical Intake Summary (Communication Aid)',
        section: [
          {
            title: 'Main Health Concern',
            text: { status: 'generated', div: `<div>${escapeXml(sections.mainHealthConcern || 'Not mentioned by patient')}</div>` }
          },
          {
            title: 'Symptoms (Patient-Stated)',
            text: {
              status: 'generated',
              div: `<div>${escapeXml(symptoms.length ? symptoms.join(', ') : 'Not mentioned by patient')}</div>`
            }
          },
          {
            title: 'Duration',
            text: { status: 'generated', div: `<div>${escapeXml(sections.duration || 'Not mentioned by patient')}</div>` }
          },
          {
            title: 'Severity',
            text: { status: 'generated', div: `<div>${escapeXml(sections.severity || 'Not mentioned by patient')}</div>` }
          },
          {
            title: 'Medical History',
            text: { status: 'generated', div: `<div>${escapeXml(sections.relevantMedicalHistory || 'Not mentioned by patient')}</div>` }
          },
          {
            title: 'Current Medications',
            text: { status: 'generated', div: `<div>${escapeXml(sections.currentMedications || 'Not mentioned by patient')}</div>` }
          }
        ]
      }
    },
    {
      fullUrl: `urn:uuid:patient-${bundleId}`,
      resource: {
        resourceType: 'Patient',
        id: `anon-${bundleId.slice(0, 12)}`,
        meta: {
          tag: [
            {
              system: 'https://nrces.in/ndhm/fhir/r4/CodeSystem/ndhm-identifier-type-code',
              code: 'ABHA-READY',
              display: 'Tokenized local-first patient reference'
            }
          ]
        },
        gender: normalizeGender(options.gender),
        extension: summary.consentHash
          ? [
              {
                url: 'https://voicecare.in/fhir/StructureDefinition/dpdp-consent-hash',
                valueString: String(summary.consentHash)
              }
            ]
          : []
      }
    }
  ];

  symptoms.forEach((symptom, idx) => {
    entries.push({
      fullUrl: `urn:uuid:obs-${bundleId}-${idx}`,
      resource: {
        resourceType: 'Observation',
        id: `obs-${bundleId}-${idx}`,
        status: 'preliminary',
        code: { text: String(symptom) },
        subject: { reference: patientRef },
        effectiveDateTime: summary.createdAt || now,
        valueString: 'Reported by patient'
      }
    });
  });

  if (options.allergies && !/^(none|no|nil|n\/a)/i.test(String(options.allergies).trim())) {
    entries.push({
      fullUrl: `urn:uuid:allergy-${bundleId}`,
      resource: {
        resourceType: 'AllergyIntolerance',
        id: `allergy-${bundleId}`,
        patient: { reference: patientRef },
        code: { text: String(options.allergies).trim() },
        clinicalStatus: {
          coding: [
            {
              system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical',
              code: 'active'
            }
          ]
        }
      }
    });
  }

  return {
    resourceType: 'Bundle',
    id: `bundle-${bundleId}`,
    type: 'document',
    timestamp: now,
    meta: {
      profile: ['https://nrces.in/ndhm/fhir/r4/StructureDefinition/DocumentBundle']
    },
    entry: entries
  };
}

function normalizeGender(g) {
  const s = String(g || '').trim().toLowerCase();
  if (s.startsWith('m')) return 'male';
  if (s.startsWith('f')) return 'female';
  if (s.startsWith('o')) return 'other';
  return 'unknown';
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

module.exports = {
  toFhirR4Bundle
};
