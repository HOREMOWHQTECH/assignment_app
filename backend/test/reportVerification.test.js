import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reportVerificationCode, verifyReportCode } from '../lib/reportVerification.js'

const payload = {
  reportId: 'HOR-20261227-ABCD1234',
  generatedAt: '2026-12-27T09:41:20.000Z',
  user: { name: 'Joy Idara', zone: 'Garki Zone' },
  scope: 'youth',
  conferences: [{
    key: 'youth', label: 'Youth Conference', percent: 42.5,
    components: [{ key: 'books', logged: 4, target: 10, percent: 40, unit: 'books' }],
  }],
}
const secret = 'test-secret-at-least-long-enough'

test('verification code is grouped, stable and verifies', () => {
  const code = reportVerificationCode(payload, secret)
  assert.match(code, /^[0-9A-F]{4}(-[0-9A-F]{4}){3}$/)
  assert.equal(code, reportVerificationCode(payload, secret))
  assert.equal(verifyReportCode(payload, code, secret), true)
})

test('altering name, zone or a score invalidates the code', () => {
  const code = reportVerificationCode(payload, secret)
  assert.equal(verifyReportCode({ ...payload, user: { ...payload.user, name: 'Other' } }, code, secret), false)
  assert.equal(verifyReportCode({ ...payload, user: { ...payload.user, zone: 'Other Zone' } }, code, secret), false)
  const forged = structuredClone(payload)
  forged.conferences[0].components[0].logged = 10
  assert.equal(verifyReportCode(forged, code, secret), false)
  assert.equal(verifyReportCode(payload, code, 'wrong-secret'), false)
})
