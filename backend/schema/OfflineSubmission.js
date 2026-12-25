import { Schema, model } from 'mongoose'

// A monthly paper assignment form filled offline by a member, scanned,
// OCR'd in the browser, reviewed by the overseer, then applied here.
// One submission per (overseer, member, month) — re-applying is rejected.
const offlineSubmissionSchema = new Schema(
  {
    overseer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    member: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    month: { type: String, required: true }, // YYYY-MM
    totals: { type: Schema.Types.Mixed, default: {} },
    soulNames: { type: [String], default: [] },
    bookTitles: { type: [String], default: [] },
    bibleBook: { type: String, default: '' },
    ocrText: { type: String, default: '' },
    scanFileId: { type: Schema.Types.ObjectId, default: null },
    scanName: { type: String, default: '' },
    note: { type: String, default: '' },
    applied: { type: Schema.Types.Mixed, default: {} },
    // Claim-first idempotency: the row is created (processing) before any
    // assignment writes, so a retry resumes/returns instead of duplicating.
    status: { type: String, enum: ['processing', 'completed', 'failed'], default: 'completed' },
    idempotencyKey: { type: String, default: '' },
  },
  { timestamps: true },
)

offlineSubmissionSchema.index({ overseer: 1, member: 1, month: 1 }, { unique: true })

export const OfflineSubmission = model('OfflineSubmission', offlineSubmissionSchema)
