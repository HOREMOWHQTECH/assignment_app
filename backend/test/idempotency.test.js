import { test } from 'node:test'
import assert from 'node:assert/strict'
import { IdempotencyRecord } from '../schema/IdempotencyRecord.js'
import { idempotent } from '../lib/idempotency.js'

// Replay safety: the same Idempotency-Key must return the stored
// response without running the create handler again (no duplicates
// from offline-queue replay / lost responses).
test('idempotent: completed key replays stored response, handler runs once', async () => {
  const records = new Map()
  const originalCreate = IdempotencyRecord.create
  const originalFindOne = IdempotencyRecord.findOne
  const originalUpdateOne = IdempotencyRecord.updateOne
  IdempotencyRecord.create = async (doc) => {
    const id = `${doc.user}|${doc.route}|${doc.key}`
    if (records.has(id)) {
      const err = new Error('duplicate')
      err.code = 11000
      throw err
    }
    const record = { _id: id, ...doc, status: 'processing', updatedAt: new Date() }
    records.set(id, record)
    return record
  }
  IdempotencyRecord.findOne = async ({ user, route, key }) =>
    records.get(`${user}|${route}|${key}`) || null
  IdempotencyRecord.updateOne = async ({ _id }, update) => {
    Object.assign(records.get(_id), update)
  }
  try {
    const middleware = idempotent('messages')
    let handlerRuns = 0
    const run = async () => {
      const req = {
        headers: { 'idempotency-key': 'client-key-1' },
        body: {},
        user: { id: 'user-1' },
      }
      const res = {
        statusCode: 200,
        status(code) { this.statusCode = code; return this },
        json(body) { this.body = body; return this },
      }
      await middleware(req, res, () => {
        handlerRuns += 1
        res.status(201).json({ entry: { id: 'm1' } })
      })
      // Let the fire-and-forget record update land.
      await new Promise((resolve) => setImmediate(resolve))
      return res
    }
    const first = await run()
    assert.equal(first.statusCode, 201)
    assert.deepEqual(first.body, { entry: { id: 'm1' } })
    const replay = await run()
    assert.equal(handlerRuns, 1)
    assert.equal(replay.statusCode, 201)
    assert.deepEqual(replay.body, { entry: { id: 'm1' } })
  } finally {
    IdempotencyRecord.create = originalCreate
    IdempotencyRecord.findOne = originalFindOne
    IdempotencyRecord.updateOne = originalUpdateOne
  }
})
