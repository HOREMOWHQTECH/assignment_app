import { Router } from 'express'
import { protect } from '../auth/index.js'
import { env } from '../lib/env.js'
import { asyncHandler, badRequest } from '../lib/errors.js'
import { pushConfigured, sendPushToUser } from '../lib/push.js'
import { PushSubscription } from '../schema/PushSubscription.js'

export const pushRouter = Router()
pushRouter.use(protect)

pushRouter.get(
  '/vapid-public-key',
  asyncHandler(async (_req, res) => {
    res.json({ publicKey: env.vapidPublicKey || '', configured: pushConfigured() })
  }),
)

pushRouter.post(
  '/subscribe',
  asyncHandler(async (req, res) => {
    const platform = String(req.body?.platform || '')
    if (!['android', 'ios', 'web'].includes(platform)) throw badRequest('Invalid platform')

    let token
    let keys = null
    if (platform === 'web') {
      const sub = req.body.subscription
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
        throw badRequest('Invalid web push subscription')
      }
      token = sub.endpoint
      keys = { p256dh: sub.keys.p256dh, auth: sub.keys.auth }
    } else {
      token = String(req.body.token || '').trim()
      if (!token || token.length < 10 || token.length > 500) throw badRequest('Invalid device token')
    }

    const doc = await PushSubscription.findOneAndUpdate(
      { platform, token },
      {
        $set: {
          user: req.user.id,
          keys,
          userAgent: String(req.body.userAgent || req.headers['user-agent'] || '').slice(0, 300),
        },
        $setOnInsert: { platform, token },
      },
      { upsert: true, new: true },
    )
    res.status(201).json({ subscriptionId: doc._id.toString(), platform })
  }),
)

pushRouter.delete(
  '/unsubscribe',
  asyncHandler(async (req, res) => {
    const platform = String(req.body?.platform || '')
    const token = platform === 'web'
      ? String(req.body?.endpoint || '')
      : String(req.body?.token || '')
    if (token) {
      await PushSubscription.deleteMany({ user: req.user.id, platform, token })
    } else if (platform) {
      await PushSubscription.deleteMany({ user: req.user.id, platform })
    }
    res.json({ ok: true })
  }),
)

pushRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const sent = await sendPushToUser(req.user.id, {
      title: 'HOREMOW',
      body: 'Push notifications are working on this device.',
      data: { type: 'test', url: '/' },
    })
    res.json({ sent, configured: pushConfigured() })
  }),
)
