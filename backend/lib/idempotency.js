import { IdempotencyRecord } from '../schema/IdempotencyRecord.js'

// Claim-first idempotency for create endpoints. Clients (web offline
// queue, mobile offline queue) send a stable Idempotency-Key per queued
// mutation; replays return the original response, never a duplicate.
export function idempotent(route) {
  return async (req, res, next) => {
    const key = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '').slice(0, 200)
    if (!key || !req.user?.id) return next()
    let record
    try {
      record = await IdempotencyRecord.create({ user: req.user.id, route, key })
    } catch (err) {
      if (err?.code !== 11000) return next(err)
      record = await IdempotencyRecord.findOne({ user: req.user.id, route, key })
      if (!record) return next()
      if (record.status === 'completed') {
        return res.status(record.statusCode || 200).json(record.response)
      }
      if (record.status === 'processing' && Date.now() - new Date(record.updatedAt).getTime() < 60_000) {
        return res.status(409).json({ error: 'That change is already being saved. Try again in a moment.' })
      }
      // Stale processing / failed: take over the claim and retry.
      record.status = 'processing'
      await record.save()
    }
    const originalJson = res.json.bind(res)
    res.json = (body) => {
      const statusCode = res.statusCode || 200
      const update = statusCode < 400
        ? { status: 'completed', statusCode, response: body }
        : { status: 'failed', statusCode, response: null }
      IdempotencyRecord.updateOne({ _id: record._id }, update).catch(() => {})
      return originalJson(body)
    }
    return next()
  }
}
