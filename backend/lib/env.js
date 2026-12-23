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
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173,https://horemowassignment-theta.vercel.app',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'HOREMOW <no-reply@horemow.org>',
  passwordResetUrl: process.env.PASSWORD_RESET_URL || 'https://horemowassignment-theta.vercel.app/reset-password',
  passwordResetMinutes: number(process.env.PASSWORD_RESET_MINUTES, 30),
  maxUploadMb: number(process.env.MAX_UPLOAD_MB, 50),
  autoSeed: process.env.AUTO_SEED !== 'false',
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

if (env.nodeEnv === 'production' && env.jwtSecret.startsWith('horemow-development')) {
  throw new Error('JWT_SECRET must be set to a long random value in production')
}
