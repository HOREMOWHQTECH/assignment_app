import { Schema, model } from 'mongoose'

const challengeSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['daily', 'weekly'], required: true },
    // 'YYYY-MM-DD' for daily challenges, 'week-YYYY-MM-DD' (Monday) for weekly.
    period: { type: String, required: true },
    category: { type: String, required: true },
    label: { type: String, default: '' },
    icon: { type: String, default: '' },
    path: { type: String, default: '' },
    title: { type: String, required: true },
    description: { type: String, default: '' },
    unit: { type: String, default: '' },
    targetValue: { type: Number, default: 0 },
    startPct: { type: Number, default: 0 },
    targetPct: { type: Number, default: 0 },
    doneDates: { type: [String], default: [] },
    completedAt: { type: Date },
  },
  { timestamps: true },
)

challengeSchema.index({ user: 1, kind: 1, period: 1 }, { unique: true })

export const Challenge = model('Challenge', challengeSchema)
