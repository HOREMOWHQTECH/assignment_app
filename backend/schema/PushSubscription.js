import { Schema, model } from 'mongoose'

// One row per device/browser subscription.
// platform: 'android' | 'ios' | 'web'
// token: FCM registration token, Expo push token (ExponentPushToken[…]),
//        or the Web Push endpoint URL for web subscriptions.
const pushSubscriptionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    platform: { type: String, enum: ['android', 'ios', 'web'], required: true },
    token: { type: String, required: true },
    // Web Push keys { p256dh, auth } (null for native tokens)
    keys: { type: Schema.Types.Mixed, default: null },
    userAgent: { type: String, default: '' },
  },
  { timestamps: true },
)

pushSubscriptionSchema.index({ platform: 1, token: 1 }, { unique: true })

export const PushSubscription = model('PushSubscription', pushSubscriptionSchema)
