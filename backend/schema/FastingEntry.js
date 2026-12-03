import { Schema, model } from 'mongoose'

const fastingEntrySchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    events: { type: [String], default: ['general'] },
    date: { type: Date, required: true },
  },
  { timestamps: true },
)

fastingEntrySchema.index({ user: 1, date: 1 }, { unique: true })

export const FastingEntry = model('FastingEntry', fastingEntrySchema)
