import multer from 'multer'
import { env } from './env.js'
import { ApiError } from './errors.js'
import { sniffFile } from './guards.js'

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 2 },
  fileFilter(_req, file, cb) {
    if (file.fieldname === 'file' || file.fieldname === 'cover') return cb(null, true)
    return cb(new ApiError(400, 'Unexpected file field'), false)
  },
})

export const uploadBookFiles = upload.fields([
  { name: 'file', maxCount: 1 },
  { name: 'cover', maxCount: 1 },
])

// Content is verified by magic bytes, never by client mime/extension.
// The sniffed type is attached as file.sniffed and is what gets stored.
export function verifyBookUploads(req, _res, next) {
  const pdf = req.files?.file?.[0]
  const cover = req.files?.cover?.[0]
  if (pdf) {
    pdf.sniffed = sniffFile(pdf.buffer)
    if (pdf.sniffed?.kind !== 'pdf') return next(new ApiError(400, 'Only PDF files are allowed'))
  }
  if (cover) {
    cover.sniffed = sniffFile(cover.buffer)
    if (cover.sniffed?.kind !== 'image') {
      return next(new ApiError(400, 'Cover must be a JPG, PNG, WEBP or GIF image'))
    }
  }
  return next()
}
