import { randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { env } from '../lib/env.js'
import { TokenDenylist } from '../schema/TokenDenylist.js'
import { User } from '../schema/User.js'
import { ApiError, asyncHandler } from '../lib/errors.js'

export function signToken(user) {
  return jwt.sign(
    { role: user.role, tv: user.tokenVersion || 0 },
    env.jwtSecret,
    { subject: user._id.toString(), jwtid: randomUUID(), expiresIn: env.jwtExpiresIn },
  )
}

// Every request re-checks the user in the DB: a demoted/deleted user or a
// token issued before a password/email/role change (tokenVersion bump)
// stops working immediately, not at token expiry.
export const protect = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) throw new ApiError(401, 'Authentication required')

  let payload
  try {
    payload = jwt.verify(token, env.jwtSecret)
  } catch {
    throw new ApiError(401, 'Invalid or expired token')
  }
  if (payload.jti && await TokenDenylist.exists({ jti: payload.jti })) {
    throw new ApiError(401, 'Invalid or expired token')
  }
  const user = await User.findById(payload.sub)
    .select('name email role gender event chapter zone country state overseerRequested leaderRequested tokenVersion passwordSet')
    .lean()
  if (!user || (payload.tv || 0) !== (user.tokenVersion || 0)) {
    throw new ApiError(401, 'Invalid or expired token')
  }
  req.user = {
    id: user._id.toString(),
    role: user.role,
    gender: user.gender || '',
    event: user.event || '',
    jti: payload.jti,
    exp: payload.exp,
  }
  req.dbUser = user
  next()
})

export function requireAdmin(req, _res, next) {
  if (req.user?.role !== 'admin') return next(new ApiError(403, 'Admin access required'))
  next()
}
