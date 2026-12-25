import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

dotenv.config()

const number = (value, fallback) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

export const env = {
  port: number(process.env.PORT, 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/horemow',
  jwtSecret: process.env.JWT_SECRET || 'horemow-development-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173,https://horemowassignment-theta.vercel.app',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'HOREMOW <no-reply@horemow.org>',
  passwordResetUrl: process.env.PASSWORD_RESET_URL || 'https://horemowassignment-theta.vercel.app/reset-password',
  passwordResetMinutes: number(process.env.PASSWORD_RESET_MINUTES, 30),
  maxUploadMb: Math.min(50, number(process.env.MAX_UPLOAD_MB, 25)),
  autoSeed: process.env.AUTO_SEED === 'true',
  // Push notifications
  vapidPublicKey: process.env.VAPID_PUBLIC_KEY || '',
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:hello@horemow.org',
  // Full service-account JSON (Render env) or a local file path (gitignored).
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  firebaseServiceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH
    || (() => {
      const local = join(dirname(fileURLToPath(import.meta.url)), '..', 'secrets', 'firebase-admin-key.json')
      return existsSync(local) ? local : ''
    })(),
}

// Fail closed in production: weak/missing secrets, wildcard CORS with
// credentials, localhost Mongo and over-long tokens must not boot.
const JWT_EXPIRES_RE = /^(\d+)([smhd])$/
const jwtMatch = JWT_EXPIRES_RE.exec(env.jwtExpiresIn)
const jwtSeconds = jwtMatch
  ? Number(jwtMatch[1]) * { s: 1, m: 60, h: 3600, d: 86400 }[jwtMatch[2]]
  : 0
if (!jwtSeconds || jwtSeconds > 7 * 86400) {
  throw new Error('JWT_EXPIRES_IN must be like 15m, 12h or 1d (max 7d)')
}
if (env.nodeEnv === 'production') {
  if (!process.env.JWT_SECRET || env.jwtSecret.length < 32
    || env.jwtSecret.startsWith('horemow-development')) {
    throw new Error('JWT_SECRET must be set to a long random value (32+ chars) in production')
  }
  if (!process.env.MONGODB_URI && !process.env.MONGO_URI) {
    throw new Error('MONGODB_URI must be set in production')
  }
  const origins = env.clientOrigin.split(',').map((o) => o.trim()).filter(Boolean)
  if (!process.env.CLIENT_ORIGIN || origins.includes('*')
    || origins.some((o) => !/^https:\/\//.test(o))) {
    throw new Error('CLIENT_ORIGIN must list exact https origins in production (no wildcard)')
  }
}
