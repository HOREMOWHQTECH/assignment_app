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
// (Women only for female users/admins) that it precedes — including
// messages logged before the 2027 periodStart (Dec 2026 early logging
// counts: 2 logged = General 2/100, Ministers/Youth 2/60). Only
// future-dated messages and messages on/after a conference start do
// not count toward that conference. Summary targets are the 2027
// per-conference message milestones (30/60/60/100 by default).
async function summaryFor(user, totalLogged, messages = null) {
  const targets2027 = await getConfig('targets-2027')
  const now = Date.now()
  const benchmarks = {}
  const loggedByKey = {}
  for (const [key, conference] of Object.entries(targets2027.conferences || {})) {
    benchmarks[key] = conference.messages
    const start = new Date(`${conference.startDate}T00:00:00.000Z`).getTime()
    loggedByKey[key] = messages
      ? messages.filter((entry) => {
          const time = new Date(entry.date).getTime()
          return Number.isFinite(time) && time <= now && time < start
        }).length
      : totalLogged
  }
  const conferences = messageConferenceSummary(user, benchmarks, totalLogged).map((row) => ({
    ...row,
    logged: loggedByKey[row.key] ?? row.logged,
    remaining: Math.max(0, row.target - (loggedByKey[row.key] ?? row.logged)),
    percent: row.target > 0
      ? Math.min(100, Math.round(((loggedByKey[row.key] ?? row.logged) / row.target) * 100))
      : null,
  }))
  return { totalLogged, conferences }
}

messagesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const entries = (await Message.find({ user: req.user.id }).sort({ date: -1, createdAt: -1 }).lean())
      .map(serializeUserEntry)
    res.json({ entries, summary: await summaryFor(req.dbUser, entries.length, entries) })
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
    const all = await Message.find({ user: req.user.id }).select('date').lean()
    res.status(201).json({
      entry: serializeUserEntry(entry),
      summary: await summaryFor(req.dbUser, all.length, all),
    })
  }),
)

messagesRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const entry = await Message.findOneAndDelete({ _id: req.params.id, user: req.user.id })
    if (!entry) throw notFound('Message not found')
    const all = await Message.find({ user: req.user.id }).select('date').lean()
    res.json({ ok: true, summary: await summaryFor(req.dbUser, all.length, all) })
  }),
)
