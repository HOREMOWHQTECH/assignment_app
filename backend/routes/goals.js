import { Router } from 'express'
import { protect } from '../auth/index.js'
import { computeReport, computeStreak } from '../lib/report.js'
import { getConfig } from '../lib/config.js'
import { visibleConferenceKeys } from '../lib/guards.js'
import { asyncHandler, badRequest, forbidden } from '../lib/errors.js'
import { events } from '../lib/validation.js'
import { EVENT_KEYS } from '../constants/defaults.js'

export const goalsRouter = Router()
goalsRouter.use(protect)

// GET /api/goals?event=general — one contract for web + mobile goal
// surfaces: hero aggregate, per-conference logged/target/percent
// (percent null = no target configured, render a dash), assignments,
// and the raw target configs filtered to conferences the user can see
// (a man never receives a Women target row).
goalsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const eventKey = req.query.event ? events(req.query.event)[0] : 'general'
    if (!EVENT_KEYS.includes(eventKey)) throw badRequest('Unknown event filter')
    const visible = visibleConferenceKeys(req.dbUser)
    if (!visible.includes(eventKey)) throw forbidden('That conference is not available for your account')
    const [report, streak, benchmarks, soulTargets, prayerTargets, fastingTargets, eventTargets] =
      await Promise.all([
        computeReport(req.user.id, eventKey),
        computeStreak(req.user.id),
        getConfig('benchmarks'),
        getConfig('soul-targets'),
        getConfig('prayer-targets'),
        getConfig('fasting-targets'),
        getConfig('event-targets'),
      ])
    const pick = (obj) => Object.fromEntries(visible.map((k) => [k, obj?.[k] ?? null]))
    res.json({
      event: eventKey,
      visibleConferences: visible,
      hero: {
        percent: report.heroPercent,
        belowGoal: report.heroPercent !== null && report.heroPercent < 50,
        message: report.heroPercent === null
          ? 'No conference target set yet'
          : report.heroPercent < 50 ? 'Goal score below 50%' : 'Goal score on track',
      },
      streak,
      conferences: report.conferences,
      assignments: report.assignments,
      targets: {
        messages: pick(benchmarks),
        souls: pick(soulTargets),
        fasting: pick(fastingTargets),
        prayerDaily: prayerTargets,
        conferences: pick(eventTargets),
      },
    })
  }),
)
