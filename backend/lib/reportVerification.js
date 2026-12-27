// Tamper-evident report verification. The server signs the exact
// identity + numbers printed on a report sheet with an HMAC keyed by
// the server secret: changing a name, zone or score on the sheet
// invalidates the code, and a forger without the secret cannot mint
// a matching code for altered numbers. This makes falsification
// detectable, not impossible -- verification needs the server secret
// (verifyReportCode), so codes are checked by the system/admin, not
// by eyeballing the PDF.
import { createHmac, timingSafeEqual } from 'node:crypto'

const canonicalConference = (conference) => ({
  key: conference?.key || '',
  label: conference?.label || '',
  percent: conference?.percent ?? null,
  components: (conference?.components || []).map((c) => ({
    key: c?.key || '',
    logged: c?.logged ?? 0,
    target: c?.target ?? 0,
    percent: c?.percent ?? null,
    unit: c?.unit || '',
  })),
})

export function canonicalReportPayload({ reportId, generatedAt, user, scope, conferences }) {
  return JSON.stringify({
    reportId: reportId || '',
    generatedAt: generatedAt || '',
    name: user?.name || '',
    zone: user?.zone || '',
    scope: scope || 'all',
    conferences: (conferences || []).map(canonicalConference),
  })
}

export function reportVerificationCode(payload, secret) {
  const hex = createHmac('sha256', String(secret || ''))
    .update(canonicalReportPayload(payload))
    .digest('hex')
    .slice(0, 16)
    .toUpperCase()
  return hex.replace(/(.{4})(?=.)/g, '$1-')
}

export function verifyReportCode(payload, code, secret) {
  const expected = reportVerificationCode(payload, secret)
  const given = String(code || '').trim().toUpperCase()
  if (given.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}
