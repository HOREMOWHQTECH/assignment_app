import { Schema, model } from 'mongoose'

const bibleEntrySchema = new Schema(
  {
    book: { type: String, required: true },
    chapter: { type: Number, required: true },
    status: { type: String, enum: ['done', 'progress'], required: true },
  },
  { _id: false },
)

const bibleRecentSchema = new Schema(
  {
    book: { type: String, required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
)

const bibleProgressSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    entries: { type: [bibleEntrySchema], default: [] },
    // Leaders' commentary chapters: separate progress, same book/chapter shape.
    commentaryEntries: { type: [bibleEntrySchema], default: [] },
    recent: { type: [bibleRecentSchema], default: [] },
  },
  { timestamps: true },
)

bibleProgressSchema.index({ user: 1, 'entries.book': 1, 'entries.chapter': 1 })

export const BibleProgress = model('BibleProgress', bibleProgressSchema)
