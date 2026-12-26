import { Schema, model } from 'mongoose'

const bookPageSchema = new Schema(
  {
    bookId: { type: String, required: true },
    page: { type: Number, required: true },
    text: { type: String, default: '' },
    textVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
)

bookPageSchema.index({ bookId: 1, page: 1 }, { unique: true })

export const BookPage = model('BookPage', bookPageSchema)
