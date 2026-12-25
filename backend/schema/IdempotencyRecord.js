import { Schema, model } from 'mongoose'

// One row per (user, route, Idempotency-Key). Lets web/mobile offline
// queues replay a create safely: a completed key replays its stored
// response instead of creating a duplicate entry.
const schema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    route: { type: String, required: true },
    key: { type: String, required: true, maxlength: 200 },
    status: { type: String, enum: ['processing', 'completed', 'failed'], default: 'processing' },
    statusCode: { type: Number, default: 0 },
    response: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
)
schema.index({ user: 1, route: 1, key: 1 }, { unique: true })
schema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 })
export const IdempotencyRecord = model('IdempotencyRecord', schema)
