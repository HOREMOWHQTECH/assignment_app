import { Router } from 'express'
import { protect } from '../auth/index.js'
import { User } from '../schema/User.js'
import { computeReport, computeStreak } from '../lib/report.js'
import { EVENT_FILTERS, EVENT_KEYS } from '../constants/defaults.js'
import { asyncHandler, badRequest, forbidden, notFound } from '../lib/errors.js'
import { events, sanitizeUser } from '../lib/validation.js'
import { visibleConferenceKeys } from '../lib/guards.js'

export const dashboardRouter = Router()
dashboardRouter.use(protect)

// GET /api/dashboard?event=general|women|ministries|youth
// Real data only. Conference percent = prayer minutes logged in that
// conference's configured period / its required target (event-targets
// config, leaders/members). No target configured => percent: null (dash).
// Hero percent aggregates the visible conferences that have a target.
// See docs/API_CONTRACT.md — mobile consumes the same shape.
dashboardRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const eventKey = req.query.event ? events(req.query.event)[0] : null
    const audienceKey = req.query.audience ? events(req.query.audience)[0] : null
    if (req.query.event && !EVENT_KEYS.includes(eventKey)) throw badRequest('Unknown event filter')
    if (req.query.audience && !EVENT_KEYS.includes(audienceKey)) throw badRequest('Unknown audience filter')

    const user = await User.findById(req.user.id)
    if (!user) throw notFound('User not found')

    const visible = visibleConferenceKeys(user)
    const filterKey = audienceKey || eventKey || 'general'
    if (!visible.includes(filterKey)) {
      throw forbidden('That conference is not available for your account')
    }

    const [report, streak] = await Promise.all([
      computeReport(req.user.id, filterKey),
      computeStreak(req.user.id),
    ])

    const profile = sanitizeUser(user)
    const roleLabels = { admin: 'Administrator', leader: 'Leader', overseer: 'Overseer', member: 'General Member' }
    const eventFilters = EVENT_FILTERS.filter((filter) => visible.includes(filter.value))
    const heroPercent = report.heroPercent

    res.json({
      user: {
        ...profile,
        role: roleLabels[user.role] || roleLabels.member,
        roleKey: user.role,
      },
      goal: {
        percent: heroPercent,
        grade: report.grade,
        belowGoal: heroPercent !== null && heroPercent < 50,
        message: heroPercent === null
          ? 'No conference target set yet'
          : heroPercent < 50
            ? 'Goal score below 50%'
            : 'Goal score on track',
      },
      streak,
      filters: {
        events: eventFilters,
        audiences: eventFilters,
        event: filterKey,
        audience: filterKey,
      },
      conferences: report.conferences,
      assignments: report.assignments,
      report,
    })
  }),
)
