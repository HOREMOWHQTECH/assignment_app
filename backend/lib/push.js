import { readFileSync } from 'node:fs'
import { env } from './env.js'
import { PushSubscription } from '../schema/PushSubscription.js'

// Push delivery for all platforms:
// - android/ios with an FCM registration token  -> Firebase Admin (FCM HTTP v1)
// - android/ios with an Expo token (ExponentPushToken[…]) -> Expo Push API
// - web subscriptions -> Web Push (VAPID keys from env)
// Everything is lazily initialised and a no-op (returns 0) when the
// relevant credentials are not configured, so the app runs fine without push.

let firebaseApp = null
let firebaseTried = false

async function getFirebaseApp() {
  if (firebaseApp || firebaseTried) return firebaseApp
  firebaseTried = true
  try {
    let credential
    if (env.firebaseServiceAccountJson) {
      credential = JSON.parse(env.firebaseServiceAccountJson)
    } else if (env.firebaseServiceAccountPath) {
      credential = JSON.parse(readFileSync(env.firebaseServiceAccountPath, 'utf8'))
    } else {
      return null
    }
    const admin = await import('firebase-admin')
    if (!admin.apps.length) {
      firebaseApp = admin.initializeApp({ credential: admin.credential.cert(credential) })
    } else {
      firebaseApp = admin.apps[0]
    }
    return firebaseApp
  } catch (error) {
    console.warn('Firebase Admin not initialised:', error?.message || error)
    return null
  }
}

let webPushLib = null
let webPushReady = false

async function getWebPush() {
  if (!env.vapidPublicKey || !env.vapidPrivateKey) return null
  if (!webPushLib) webPushLib = await import('web-push')
  if (!webPushReady) {
    webPushLib.setVapidDetails(env.vapidSubject, env.vapidPublicKey, env.vapidPrivateKey)
    webPushReady = true
  }
  return webPushLib.default || webPushLib
}

function isExpoToken(token) {
  return typeof token === 'string' && (token.startsWith('ExponentPushToken[') || token.startsWith('ExpoPushToken['))
}

async function sendExpo(tokens, title, body, data) {
  const messages = tokens.map((token) => ({
    to: token,
    sound: 'default',
    title,
    body,
    data: data || {},
  }))
  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(messages),
  })
  if (!res.ok) throw new Error(`Expo push failed (${res.status})`)
  const payload = await res.json().catch(() => null)
  const results = payload?.data || []
  const invalid = tokens.filter((_, i) => results[i]?.status === 'error'
    && ['DeviceNotRegistered', 'InvalidCredentials'].includes(results[i]?.details?.error))
  return invalid
}

async function sendFcm(tokens, title, body, data) {
  const app = await getFirebaseApp()
  if (!app) return { sent: 0, invalid: [] }
  const admin = await import('firebase-admin')
  const stringData = {}
  for (const [k, v] of Object.entries(data || {})) stringData[k] = String(v)
  const response = await admin.messaging().sendEachForMulticast({
    tokens,
    notification: { title, body },
    data: stringData,
    android: { priority: 'high', notification: { sound: 'default' } },
    apns: { payload: { aps: { sound: 'default' } } },
  })
  const invalid = []
  response.responses.forEach((r, i) => {
    if (!r.success) {
      const code = r.error?.code || ''
      if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token') || code.includes('invalid-argument')) {
        invalid.push(tokens[i])
      } else {
        console.warn('FCM send failed:', code, r.error?.message || '')
      }
    }
  })
  return { sent: response.successCount, invalid }
}

async function sendWeb(subscription, title, body, data) {
  const webPush = await getWebPush()
  if (!webPush) return { sent: 0, invalid: [] }
  try {
    await webPush.sendNotification(subscription, JSON.stringify({ title, body, data: data || {} }))
    return { sent: 1, invalid: [] }
  } catch (error) {
    const status = error?.statusCode
    if (status === 404 || status === 410) return { sent: 0, invalid: [subscription.endpoint] }
    console.warn('Web push failed:', error?.message || error)
    return { sent: 0, invalid: [] }
  }
}

/**
 * Send a push to every device/browser registered for a user.
 * Returns the number of successful deliveries. Never throws.
 */
export async function sendPushToUser(userId, { title, body, data = {} }) {
  try {
    const subs = await PushSubscription.find({ user: userId }).lean()
    if (!subs.length) return 0
    let sent = 0
    const invalidIds = []

    const expoSubs = subs.filter((s) => s.platform !== 'web' && isExpoToken(s.token))
    const fcmSubs = subs.filter((s) => s.platform !== 'web' && !isExpoToken(s.token))
    const webSubs = subs.filter((s) => s.platform === 'web')

    if (expoSubs.length) {
      try {
        const invalid = await sendExpo(expoSubs.map((s) => s.token), title, body, data)
        sent += expoSubs.length - invalid.length
        invalidIds.push(...expoSubs.filter((s) => invalid.includes(s.token)).map((s) => s._id))
      } catch (error) {
        console.warn('Expo push error:', error?.message || error)
      }
    }

    if (fcmSubs.length) {
      const { sent: fcmSent, invalid } = await sendFcm(fcmSubs.map((s) => s.token), title, body, data)
      sent += fcmSent
      invalidIds.push(...fcmSubs.filter((s) => invalid.includes(s.token)).map((s) => s._id))
    }

    for (const sub of webSubs) {
      const subscription = { endpoint: sub.token, keys: sub.keys }
      const res = await sendWeb(subscription, title, body, data)
      sent += res.sent
      if (res.invalid.length) invalidIds.push(sub._id)
    }

    if (invalidIds.length) {
      await PushSubscription.deleteMany({ _id: { $in: invalidIds } }).catch(() => {})
    }
    return sent
  } catch (error) {
    console.warn('sendPushToUser failed:', error?.message || error)
    return 0
  }
}

export function pushConfigured() {
  return {
    fcm: Boolean(env.firebaseServiceAccountJson || env.firebaseServiceAccountPath),
    webPush: Boolean(env.vapidPublicKey && env.vapidPrivateKey),
  }
}
