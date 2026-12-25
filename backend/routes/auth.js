import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { OAuth2Client } from 'google-auth-library'
import { Router } from 'express'
import { env } from '../lib/env.js'
import { EVENT_KEYS } from '../constants/defaults.js'
import { protect, signToken } from '../auth/index.js'
import { PasswordResetToken } from '../schema/PasswordResetToken.js'
import { TokenDenylist } from '../schema/TokenDenylist.js'
import { User } from '../schema/User.js'
import { asyncHandler, badRequest, conflict, notFound, unauthorized } from '../lib/errors.js'
import { sendPasswordResetEmail } from '../lib/email.js'
import { isEmail, normalizeEmail, optionalText, requiredText, sanitizeUser } from '../lib/validation.js'
import { passwordProblem } from '../lib/guards.js'
import { rateLimit } from '../lib/http-guards.js'

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'auth' })
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, keyPrefix: 'reset' })

export const authRouter = Router()
const googleClient = env.googleClientId ? new OAuth2Client(env.googleClientId) : null
const GENDERS = ['female', 'male']

function authResponse(user) {
  return { token: signToken(user), user: sanitizeUser(user) }
}

function resetTokenHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

function requiredGender(value) {
  const gender = String(value || '').trim().toLowerCase()
  if (!GENDERS.includes(gender)) throw badRequest('Please select male or female')
  return gender
}

authRouter.post(
  '/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const name = requiredText(req.body.name, 'Name')
    const email = normalizeEmail(req.body.email)
    if (!isEmail(email)) throw badRequest('A valid email address is required')

    const password = String(req.body.password || '')
    const pwProblem = passwordProblem(password)
    if (pwProblem) throw badRequest(pwProblem)

    const requestedRole = req.body.role || 'member'
    if (!['member', 'leader', 'overseer'].includes(requestedRole)) throw badRequest('Invalid role')

    const gender = requiredGender(req.body.gender)

    // Selecting "Overseer" at registration only records a request: the
    // account starts as a member, country + state/region are required
    // (they define the overseer's scope), and an admin must approve.
    const overseerRequested = requestedRole === 'overseer'
    // Leader is admin-approved too: selecting it records a request and the
    // account starts as a member (no self-granted role).
    const leaderRequested = requestedRole === 'leader'
    const country = overseerRequested
      ? requiredText(req.body.country, 'Country')
      : optionalText(req.body.country, 100)
    const state = overseerRequested
      ? requiredText(req.body.state, 'State / region')
      : optionalText(req.body.state, 100)

    if (await User.exists({ email })) throw conflict('An account with this email already exists')

    const user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role: 'member',
      overseerRequested,
      leaderRequested,
      gender,
      event: gender === 'female' ? 'women' : '',
      country,
      state,
      chapter: requiredText(req.body.chapter, 'Chapter'),
      zone: requiredText(req.body.zone, 'Zone'),
    })

    res.status(201).json(authResponse(user))
  }),
)

authRouter.post(
  '/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body.email)
    const password = String(req.body.password || '')
    if (!email || !password) throw badRequest('Email and password are required')

    const user = await User.findOne({ email }).select('+passwordHash')
    if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw unauthorized('Invalid email or password')
    }

    res.json(authResponse(user))
  }),
)

authRouter.post(
  '/forgot-password',
  resetLimiter,
  asyncHandler(async (req, res) => {
    const email = normalizeEmail(req.body.email)
    if (!isEmail(email)) throw badRequest('Enter a valid email address')

    const user = await User.findOne({ email })
    if (user) {
      const token = randomBytes(32).toString('hex')
      const expiresAt = new Date(Date.now() + env.passwordResetMinutes * 60 * 1000)

      await PasswordResetToken.deleteMany({ user: user._id })
      await PasswordResetToken.create({
        user: user._id,
        tokenHash: resetTokenHash(token),
        expiresAt,
      })

      const resetUrl = `${env.passwordResetUrl}?token=${encodeURIComponent(token)}`
      try {
        await sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl })
      } catch (error) {
        await PasswordResetToken.deleteMany({ user: user._id })
        console.error('Password reset email could not be sent:', error.message)
      }
    }

    res.json({
      ok: true,
      message: 'If that email is on our list, a reset link is on its way. Check your inbox and spam folder.',
    })
  }),
)

authRouter.post(
  '/reset-password',
  resetLimiter,
  asyncHandler(async (req, res) => {
    const token = String(req.body.token || '').trim()
    const newPassword = String(req.body.newPassword || '')
    if (!token) throw badRequest('This reset link is incomplete. Request a new one.')
    const pwProblem = passwordProblem(newPassword)
    if (pwProblem) throw badRequest(pwProblem.replace('Password', 'New password'))

    const reset = await PasswordResetToken.findOne({
      tokenHash: resetTokenHash(token),
      expiresAt: { $gt: new Date() },
    })
    if (!reset) throw badRequest('This reset link is invalid or has expired. Request a new one.')

    const user = await User.findById(reset.user).select('+passwordHash')
    if (!user) {
      await PasswordResetToken.deleteMany({ user: reset.user })
      throw badRequest('This reset link is invalid or has expired. Request a new one.')
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10)
    user.passwordSet = true
    user.tokenVersion = (user.tokenVersion || 0) + 1 // revoke existing sessions
    await user.save()
    await PasswordResetToken.deleteMany({ user: user._id })

    res.json({ ok: true })
  }),
)

authRouter.post(
  '/google',
  authLimiter,
  asyncHandler(async (req, res) => {
    const credential = req.body.credential || req.body.idToken || req.body.token
    if (!credential) throw badRequest('A Google ID token is required')
    if (!googleClient) throw badRequest('GOOGLE_CLIENT_ID is not configured on the server')

    let payload
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: env.googleClientId })
      payload = ticket.getPayload()
    } catch {
      throw unauthorized('Invalid Google ID token')
    }
    if (!payload?.email || !payload?.sub) throw unauthorized('Google account details are unavailable')
    const emailVerified = payload.email_verified === true || payload.email_verified === 'true'

    const email = normalizeEmail(payload.email)
    let user = await User.findOne({ googleId: payload.sub })
    if (!user) {
      // Linking by email is only safe when Google verified that email.
      if (!emailVerified) throw unauthorized('Google email is not verified')
      user = await User.findOne({ email })
    }

    if (user) {
      if (!user.googleId) {
        user.googleId = payload.sub
        await user.save()
      }
    } else {
      user = await User.create({
        name: payload.name || email.split('@')[0],
        email,
        googleId: payload.sub,
        role: 'member',
        passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        passwordSet: false,
      })
    }

    res.json(authResponse(user))
  }),
)

// Rotate a still-valid token: the old jti is denylisted, a fresh token is
// issued. Lets the web client keep a short-lived token in sessionStorage.
authRouter.post(
  '/refresh',
  protect,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id)
    if (!user) throw notFound('User not found')
    if (req.user.jti) {
      await TokenDenylist.updateOne(
        { jti: req.user.jti },
        {
          $setOnInsert: { jti: req.user.jti },
          $set: { expiresAt: new Date((req.user.exp || Math.floor(Date.now() / 1000)) * 1000) },
        },
        { upsert: true },
      )
    }
    res.json(authResponse(user))
  }),
)

authRouter.post(
  '/logout',
  protect,
  asyncHandler(async (req, res) => {
    const expiresAt = new Date((req.user.exp || Math.floor(Date.now() / 1000)) * 1000)
    await TokenDenylist.updateOne(
      { jti: req.user.jti },
      { $setOnInsert: { jti: req.user.jti }, $set: { expiresAt } },
      { upsert: true },
    )
    res.json({ ok: true })
  }),
)

authRouter.get(
  '/me',
  protect,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id)
    if (!user) throw notFound('User not found')
    res.json({ user: sanitizeUser(user) })
  }),
)

authRouter.patch(
  '/me',
  protect,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id).select('+passwordHash')
    if (!user) throw notFound('User not found')

    const patch = {}
    if (req.body.name !== undefined) patch.name = requiredText(req.body.name, 'Name')
    if (req.body.chapter !== undefined) patch.chapter = requiredText(req.body.chapter, 'Chapter')
    if (req.body.zone !== undefined) patch.zone = requiredText(req.body.zone, 'Zone')
    for (const field of ['country', 'state']) {
      if (req.body[field] !== undefined) patch[field] = optionalText(req.body[field], 200)
    }
    if (req.body.gender !== undefined) {
      const gender = requiredGender(req.body.gender)
      patch.gender = gender
      if (gender === 'female' && !user.event) patch.event = 'women'
    }
    if (req.body.event !== undefined) {
      const event = optionalText(req.body.event, 100)
      if (event && !EVENT_KEYS.includes(event)) throw badRequest('Invalid event')
      patch.event = event
    }
    if (req.body.role !== undefined) {
      const role = String(req.body.role)
      // Resubmitting the current role is a no-op (profile forms echo it),
      // so overseers/admins can complete their profile without tripping
      // the role-change guards below.
      if (role !== user.role) {
        if (user.role === 'admin') throw badRequest('Admin accounts cannot change their own role')
        // Overseer is admin-managed only (approve/remove in Admin > Users);
        // overseers cannot demote themselves or switch to/from the role here.
        if (user.role === 'overseer') throw badRequest('Overseer role is managed by an administrator')
        if (!['member', 'leader'].includes(role)) throw badRequest('Invalid role')
        if (role === 'leader' && user.role === 'member') {
          // Request only — an admin grants leader. No self-promotion.
          patch.leaderRequested = true
        } else {
          patch.role = role
          patch.leaderRequested = false
          patch.tokenVersion = (user.tokenVersion || 0) + 1
        }
      }
    }
    if (req.body.email !== undefined) {
      const email = normalizeEmail(req.body.email)
      if (!isEmail(email)) throw badRequest('A valid email address is required')
      if (email !== user.email) {
        if (await User.exists({ email })) {
          throw conflict('An account with this email already exists')
        }
        // Changing the sign-in email needs the current password and revokes
        // every other session (a fresh token is returned below).
        const hasPassword = Boolean(user.passwordHash) && user.passwordSet !== false
        if (!hasPassword) throw badRequest('Set a password before changing your email')
        const currentPassword = String(req.body.currentPassword || '')
        if (!currentPassword || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
          throw unauthorized('Enter your current password to change your email')
        }
        patch.tokenVersion = (patch.tokenVersion ?? user.tokenVersion ?? 0) + 1
      }
      patch.email = email
    }

    Object.assign(user, patch)
    await user.save()
    res.json(patch.tokenVersion !== undefined
      ? authResponse(user)
      : { user: sanitizeUser(user) })
  }),
)

authRouter.patch(
  '/password',
  protect,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id).select('+passwordHash')
    if (!user) throw notFound('User not found')

    const newPassword = String(req.body.newPassword || '')
    const pwProblem = passwordProblem(newPassword)
    if (pwProblem) throw badRequest(pwProblem.replace('Password', 'New password'))

    // Google-created accounts can set a password without an existing one.
    const hasPassword = Boolean(user.passwordHash) && user.passwordSet !== false
    if (hasPassword) {
      const currentPassword = String(req.body.currentPassword || '')
      if (!currentPassword || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
        throw unauthorized('Current password is incorrect')
      }
    }

    user.passwordHash = await bcrypt.hash(newPassword, 10)
    user.passwordSet = true
    user.tokenVersion = (user.tokenVersion || 0) + 1 // revoke other sessions
    await user.save()
    res.json({ ok: true, ...authResponse(user) })
  }),
)
