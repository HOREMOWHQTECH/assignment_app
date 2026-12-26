import { Schema, model } from 'mongoose'

const commentaryPageSchema = new Schema(
  {
    commentaryId: { type: String, required: true },
    page: { type: Number, required: true },
    text: { type: String, required: true },
    textVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
)

commentaryPageSchema.index({ commentaryId: 1, page: 1 }, { unique: true })
commentaryPageSchema.index({ text: 'text' }, { name: 'commentary_text', default_language: 'english' })

export const CommentaryPage = model('CommentaryPage', commentaryPageSchema)
