import { Router } from 'express'
import { protect } from '../auth/index.js'
import { idempotent } from '../lib/idempotency.js'
import { Message } from '../schema/Message.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { requiredText } from '../lib/validation.js'
import { serializeUserEntry } from '../lib/serialize.js'
import { getConfig } from '../lib/config.js'
import { messageConferenceSummary, visibleConferenceKeys } from '../lib/guards.js'

export const messagesRouter = Router()
messagesRouter.use(protect)

// A logged message counts toward ALL conferences applicable to the user
// (Women only for female users/admins). Summary targets are the admin
// `benchmarks` config per conference.
async function summaryFor(user, totalLogged) {
  const benchmarks = await getConfig('benchmarks')
  return { totalLogged, conferences: messageConferenceSummary(user, benchmarks, totalLogged) }
}

messagesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const entries = (await Message.find({ user: req.user.id }).sort({ date: -1, createdAt: -1 }).lean())
      .map(serializeUserEntry)
    res.json({ entries, summary: await summaryFor(req.dbUser, entries.length) })
  }),
)

messagesRouter.post(
  '/',
  idempotent('messages'),
  asyncHandler(async (req, res) => {
    const date = req.body.date ? new Date(req.body.date) : new Date()
    if (Number.isNaN(date.getTime())) throw badRequest('Enter a valid date')
    const entry = await Message.create({
      user: req.user.id,
      title: requiredText(req.body.title, 'Title'),
      speaker: requiredText(req.body.speaker, 'Speaker'),
      // Server-assigned: counts toward every applicable conference,
      // whatever tags a client sends.
      audiences: visibleConferenceKeys(req.dbUser),
      date,
    })
    const totalLogged = await Message.countDocuments({ user: req.user.id })
    res.status(201).json({
      entry: serializeUserEntry(entry),
      summary: await summaryFor(req.dbUser, totalLogged),
    })
  }),
)

messagesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const entry = await Message.findOneAndDelete({ _id: req.params.id, user: req.user.id })
    if (!entry) throw notFound('Message not found')
    const totalLogged = await Message.countDocuments({ user: req.user.id })
    res.json({ ok: true, summary: await summaryFor(req.dbUser, totalLogged) })
  }),
)
