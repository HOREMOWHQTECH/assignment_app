import { Router } from 'express'
import { protect } from '../auth/index.js'
import { idempotent } from '../lib/idempotency.js'
import { FastingEntry } from '../schema/FastingEntry.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { events } from '../lib/validation.js'
import { serializeUserEntry } from '../lib/serialize.js'

export const fastingRouter = Router()
fastingRouter.use(protect)

function startOfDay(value) {
  const date = value ? new Date(value) : new Date()
  if (Number.isNaN(date.getTime())) throw badRequest('Enter a valid fasting date')
  date.setUTCHours(0, 0, 0, 0)
  return date
}

fastingRouter.get(
  '/entries',
  asyncHandler(async (req, res) => {
    const entries = (await FastingEntry.find({ user: req.user.id }).sort({ date: -1 }).lean()).map(serializeUserEntry)
    res.json({ entries })
  }),
)

fastingRouter.post(
  '/entries',
  idempotent('fasting'),
  asyncHandler(async (req, res) => {
    const date = startOfDay(req.body?.date)
    const entryEvents = events(req.body?.events)
    const existing = await FastingEntry.findOne({ user: req.user.id, date })
    if (existing) throw badRequest('You already logged a fast for this day.')

    const entry = await FastingEntry.create({ user: req.user.id, events: entryEvents, date })
    res.status(201).json({ entry })
  }),
)

fastingRouter.delete(
  '/entries/:id',
  asyncHandler(async (req, res) => {
    const entry = await FastingEntry.findOne({ _id: req.params.id, user: req.user.id })
    if (!entry) throw notFound('Fasting entry not found')
    await FastingEntry.deleteOne({ _id: entry._id })
    res.json({ ok: true })
  }),
)
