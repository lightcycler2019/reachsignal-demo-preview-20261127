'use strict';

// Offline data model only: all evidence is caller-supplied and untrusted.
// This version deliberately cannot produce valid or invalid mailbox status.
const OUTCOMES = Object.freeze({
  discovery: ['found', 'error'],
  mx: ['present', 'absent', 'error'],
  catch_all: ['accepted', 'not_accepted', 'error'],
  mailbox: ['accepted', 'rejected', 'error']
});

function assertKeys(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError(`${label} must be an object`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new TypeError(`${label}: unexpected ${key}`);
}

function createCandidate(input) {
  assertKeys(input, ['email', 'origin', 'evidence'], 'candidate');
  const {email, origin, evidence} = input;
  // Intentionally conservative ASCII syntax, not a deliverability check or complete RFC parser.
  if (typeof email !== 'string' || !/^[a-z0-9][a-z0-9._%+-]*@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email) || email.split('@')[0].includes('..')) throw new TypeError('email syntax invalid; use lowercase ASCII');
  if (!['pattern','public_source'].includes(origin)) throw new TypeError('origin invalid');
  if (!Array.isArray(evidence)) throw new TypeError('evidence must be an array');
  const domain = email.split('@')[1];
  const records = evidence.map(record => {
    assertKeys(record, ['type','outcome','subject','source','errorCode'], 'evidence');
    if (!Object.hasOwn(OUTCOMES, record.type)) throw new TypeError('evidence type invalid');
    if (!OUTCOMES[record.type].includes(record.outcome)) throw new TypeError('evidence outcome invalid');
    const expected = ['mx','catch_all'].includes(record.type) ? domain : email;
    if (record.subject !== expected) throw new TypeError('evidence subject mismatch');
    assertKeys(record.source, ['method','observedAt','url'], 'source');
    const {method, observedAt, url} = record.source;
    if (typeof method !== 'string' || !method.trim()) throw new TypeError('source method required');
    if (typeof observedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(observedAt) || !Number.isFinite(Date.parse(observedAt)) || new Date(observedAt).toISOString() !== observedAt) throw new TypeError('source observedAt must be canonical UTC ISO timestamp');
    if (url !== undefined) {
      let parsed;
      try { parsed = new URL(url); } catch { throw new TypeError('source url invalid'); }
      if (typeof url !== 'string' || !['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new TypeError('source url invalid');
    }
    if (record.type === 'discovery' && record.outcome === 'found' && !url) throw new TypeError('discovery source url required');
    if (record.outcome === 'error') {
      if (typeof record.errorCode !== 'string' || !/^[A-Z][A-Z0-9_]{0,63}$/.test(record.errorCode)) throw new TypeError('errorCode required');
    } else if (record.errorCode !== undefined) throw new TypeError('errorCode only allowed for error');
    const source = Object.freeze({method, observedAt, ...(url !== undefined ? {url} : {})});
    return Object.freeze({type:record.type, outcome:record.outcome, subject:record.subject, source, ...(record.errorCode !== undefined ? {errorCode:record.errorCode} : {})});
  });
  if (origin === 'public_source' && !records.some(r => r.type === 'discovery' && r.outcome === 'found')) throw new TypeError('public_source requires discovery evidence');
  // Conservative precedence: any observed catch-all acceptance remains risky, even
  // with errors or conflicting later observations, pending manual reconciliation.
  const status = records.some(r => r.type === 'catch_all' && r.outcome === 'accepted') ? 'risky' : 'unknown';
  return Object.freeze({email, origin, status, evidence:Object.freeze(records)});
}
if (typeof module !== 'undefined' && module.exports) module.exports = {createCandidate};
else globalThis.ContactModel = Object.freeze({createCandidate});
