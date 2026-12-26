import { Router } from 'express'
import { protect } from '../auth/index.js'
import { computeReport, computeStreak } from '../lib/report.js'
import { getConfig } from '../lib/config.js'
import { goalMessage } from '../lib/kpi.js'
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
    const [report, streak, benchmarks, soulTargets, prayerTargets, fastingTargets, eventTargets, targets2027] =
      await Promise.all([
        computeReport(req.user.id, eventKey),
        computeStreak(req.user.id),
        getConfig('benchmarks'),
        getConfig('soul-targets'),
        getConfig('prayer-targets'),
        getConfig('fasting-targets'),
        getConfig('event-targets'),
        getConfig('targets-2027'),
      ])
    const pick = (obj) => Object.fromEntries(visible.map((k) => [k, obj?.[k] ?? null]))
    res.json({
      event: eventKey,
      visibleConferences: visible,
      hero: {
        percent: report.heroPercent,
        belowGoal: report.heroPercent !== null && report.heroPercent < 50,
        message: goalMessage(report.heroPercent),
      },
      streak,
      conferences: report.conferences,
      assignments: report.assignments,
      // 2027 assignment config, Women stripped for users who cannot
      // see that conference. Legacy target maps kept for old clients.
      assignment2027: {
        ...report.assignment2027,
        config: {
          ...targets2027,
          conferences: pick(targets2027.conferences),
        },
      },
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
