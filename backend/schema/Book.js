import { Schema, model } from 'mongoose'

const bookSchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    author: { type: String, required: true, trim: true },
    audiences: { type: [String], default: ['general'] },
    custom: { type: Boolean, default: false },
    pdf: { type: Boolean, default: false },
    pages: { type: Number, default: 0 },
    indexed: { type: Boolean, default: false },
    // Extraction version of cached page text (lib/pdf-cache.js). A
    // mismatch re-extracts instead of serving old-order text to audio.
    textVersion: { type: Number, default: 0 },
    // Structured blocks produced by lib/book-text-cleaner.js:
    // { version, cleanedAt, chapters: [{ title, blocks }], toc, report }
    content: { type: Schema.Types.Mixed, default: null },
    fileId: { type: Schema.Types.ObjectId },
    coverFileId: { type: Schema.Types.ObjectId },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

export const Book = model('Book', bookSchema)
