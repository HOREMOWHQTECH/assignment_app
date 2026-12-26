import { Schema, model } from 'mongoose'

const commentarySchema = new Schema(
  {
    id: { type: String, required: true, unique: true },
    title: { type: String, required: true, trim: true },
    author: { type: String, default: 'Unknown', trim: true },
    audiences: { type: [String], default: ['general'] },
    custom: { type: Boolean, default: true },
    pdf: { type: Boolean, default: false },
    fileId: { type: Schema.Types.ObjectId },
    pages: { type: Number, default: 0 },
    searchable: { type: Boolean, default: false },
    indexed: { type: Boolean, default: false },
    // Extraction version of cached page text (lib/pdf-cache.js). A
    // mismatch re-extracts instead of serving old-order text to audio.
    textVersion: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
)

export const Commentary = model('Commentary', commentarySchema)
