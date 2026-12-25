import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rateLimit, securityHeaders } from '../lib/http-guards.js'

function mockRes() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    setHeader(k, v) { this.headers[k] = v },
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

test('rateLimit allows up to max then 429', () => {
  const limiter = rateLimit({ windowMs: 60000, max: 2, keyPrefix: 't' })
  const req = { ip: '1.2.3.4' }
  let nexts = 0
  limiter(req, mockRes(), () => { nexts += 1 })
  limiter(req, mockRes(), () => { nexts += 1 })
  const res = mockRes()
  limiter(req, res, () => { nexts += 1 })
  assert.equal(nexts, 2)
  assert.equal(res.statusCode, 429)
})

test('securityHeaders sets nosniff/frame/referrer', () => {
  const res = mockRes()
  securityHeaders({}, res, () => {})
  assert.equal(res.headers['X-Content-Type-Options'], 'nosniff')
  assert.equal(res.headers['X-Frame-Options'], 'DENY')
  assert.equal(res.headers['Referrer-Policy'], 'no-referrer')
})
