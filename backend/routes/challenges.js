import { Router } from 'express'
import { protect } from '../auth/index.js'
import { EVENT_KEYS } from '../constants/defaults.js'
import { asyncHandler, badRequest } from '../lib/errors.js'
import { events } from '../lib/validation.js'
import { checkInChallenge, getChallengeState } from '../lib/challenges.js'

export const challengesRouter = Router()
challengesRouter.use(protect)

function filterKey(req) {
  const eventKey = req.query.event ? events(req.query.event)[0] : null
  const audienceKey = req.query.audience ? events(req.query.audience)[0] : null
  if (req.query.event && !EVENT_KEYS.includes(eventKey)) throw badRequest('Unknown event filter')
  if (req.query.audience && !EVENT_KEYS.includes(audienceKey)) throw badRequest('Unknown audience filter')
  return audienceKey || eventKey || 'general'
}

challengesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json(await getChallengeState(req.user.id, filterKey(req)))
  }),
)

challengesRouter.post(
  '/check-in',
  asyncHandler(async (req, res) => {
    res.json(await checkInChallenge(req.user.id, req.body?.kind, filterKey(req)))
  }),
)
