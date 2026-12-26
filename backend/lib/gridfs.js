import mongoose from 'mongoose'
import { GridFSBucket, ObjectId } from 'mongodb'
import { badRequest } from './errors.js'

let bucket

function getBucket() {
  if (!bucket) {
    bucket = new GridFSBucket(mongoose.connection.db, { bucketName: 'horemow-pdfs' })
  }
  return bucket
}

async function uploadFile(buffer, filename, contentType, metadata = {}) {
  if (!buffer?.length) throw badRequest('A file is required')

  const id = new ObjectId()
  await new Promise((resolve, reject) => {
    const stream = getBucket().openUploadStream(filename, { id, contentType, metadata })
    stream.on('error', reject)
    stream.on('finish', resolve)
    stream.end(buffer)
  })
  return id
}

export async function uploadPdf(buffer, filename, metadata = {}) {
  return uploadFile(buffer, filename, 'application/pdf', metadata)
}

export async function uploadImage(buffer, filename, contentType, metadata = {}) {
  return uploadFile(buffer, filename, contentType || 'image/jpeg', metadata)
}

// Parse a single byte range. Returns { start, end }, 'unsatisfiable'
// for a well-formed range outside the file (416), or null when the
// header should be ignored and the whole file served (200) — invalid
// syntax and multi-range requests must never break the reader, which
// only ever asks for one range at a time.
export function parseRange(header, size) {
  const value = String(header || '').trim()
  if (!value || value.includes(',')) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(value)
  if (!match) return null

  let start = match[1] === '' ? null : Number(match[1])
  let end = match[2] === '' ? null : Number(match[2])
  if (start === null && end === null) return null
  if (size <= 0) return 'unsatisfiable'

  if (start === null) {
    // Suffix range: bytes=-500 means the last 500 bytes.
    if (end <= 0) return 'unsatisfiable'
    const length = Math.min(end, size)
    start = size - length
    end = size - 1
  } else {
    if (start >= size) return 'unsatisfiable'
    end = end === null ? size - 1 : Math.min(end, size - 1)
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    return null
  }
  return { start, end }
}

const SAFE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']

// The route knows what it is serving (a book PDF, a cover image). A
// stored type that is missing or generic octet-stream must not turn a
// PDF into an anonymous download the reader/browser refuses to open
// inline; a stored safe type always wins.
export function resolveContentType(storedType, fallbackType) {
  const stored = String(storedType || '').split(';')[0].trim().toLowerCase()
  if (SAFE_TYPES.includes(stored)) return stored
  const fallback = String(fallbackType || '').split(';')[0].trim().toLowerCase()
  return SAFE_TYPES.includes(fallback) ? fallback : 'application/octet-stream'
}

const EXT_BY_TYPE = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

// Content-Disposition that can never throw: Node rejects header values
// outside latin1, so a stored filename like "God's Book - Part 1.pdf"
// with a curly apostrophe or en-dash used to 500 every open of that
// book. Send an ASCII filename plus RFC 5987 filename* with the real
// name, and guarantee the extension matches the served type.
export function contentDisposition(filename, contentType) {
  let name = String(filename || 'file').replace(/[\r\n"]/g, '').trim() || 'file'
  const ext = EXT_BY_TYPE[contentType]
  if (ext && !name.toLowerCase().endsWith(ext) && !(contentType === 'image/jpeg' && /\.jpe?g$/i.test(name))) {
    name = `${name.replace(/\.[a-z0-9]{1,8}$/i, '')}${ext}`
  }
  const ascii = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7e]/g, '-')
    .replace(/\s+/g, ' ')
    .trim() || `file${ext || ''}`
  const encoded = encodeURIComponent(name).replace(/['()]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
  const disposition = contentType === 'application/octet-stream' ? 'attachment' : 'inline'
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

async function streamFile(id, req, res, fallback = {}) {
  if (!ObjectId.isValid(id)) throw badRequest('Invalid file id')

  const objectId = new ObjectId(id)
  const file = await getBucket().find({ _id: objectId }).toArray()
  if (!file.length) return false

  const meta = file[0]
  const filename = meta.filename || fallback.filename || 'file'
  const size = meta.length
  const etag = `"${objectId.toString()}-${size}-${meta.uploadDate ? new Date(meta.uploadDate).getTime() : 0}"`
  // If-Range: only honour the range when the validator still matches,
  // otherwise serve the whole current file (never a mixed-version slice).
  const ifRange = req?.headers?.['if-range']
  const rangeHeader = ifRange && ifRange !== etag ? null : req?.headers?.range
  const range = rangeHeader ? parseRange(rangeHeader, size) : null

  if (range === 'unsatisfiable') {
    res.status(416)
    res.setHeader('Content-Range', `bytes */${size}`)
    res.setHeader('Accept-Ranges', 'bytes')
    res.end()
    return true
  }

  const start = range ? range.start : 0
  const end = range ? range.end : size - 1
  const contentType = resolveContentType(meta.contentType, fallback.contentType)
  res.setHeader('Content-Type', contentType)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', contentDisposition(filename, contentType))
  res.setHeader('Accept-Ranges', 'bytes')
  res.setHeader('ETag', etag)
  if (meta.uploadDate) res.setHeader('Last-Modified', new Date(meta.uploadDate).toUTCString())
  res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate')
  res.setHeader('Content-Length', Math.max(0, end - start + 1))
  if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  res.status(range ? 206 : 200)

  if (req?.method === 'HEAD' || size === 0) {
    res.end()
    return true
  }

  await new Promise((resolve, reject) => {
    const stream = getBucket().openDownloadStream(objectId, { start, end: end + 1 })
    let settled = false
    const done = (fn, value) => {
      if (settled) return
      settled = true
      fn(value)
    }
    stream.on('error', (error) => {
      // Headers may already be on the wire: ending the response is the
      // only honest signal left; never throw into the error handler,
      // which would try to send JSON over a partial PDF.
      if (res.headersSent) {
        res.destroy(error)
        done(resolve)
      } else {
        done(reject, error)
      }
    })
    stream.on('end', () => done(resolve))
    // Reader aborted (range probe, retry, tab closed): stop pulling
    // bytes from GridFS instead of streaming a whole book to nobody.
    res.on('close', () => {
      stream.destroy()
      done(resolve)
    })
    stream.pipe(res)
  })
  return true
}

export async function streamPdf(id, req, res) {
  return streamFile(id, req, res, { contentType: 'application/pdf', filename: 'book.pdf' })
}

// Load a protected PDF into memory so it can be converted to readable page text server-side.
export async function downloadPdfBuffer(id) {
  if (!ObjectId.isValid(id)) throw badRequest('Invalid file id')
  const objectId = new ObjectId(id)
  const file = await getBucket().find({ _id: objectId }).toArray()
  if (!file.length) return null
  const chunks = []
  await new Promise((resolve, reject) => {
    const stream = getBucket().openDownloadStream(objectId)
    stream.on('error', reject)
    stream.on('end', resolve)
    stream.on('data', (chunk) => chunks.push(chunk))
  })
  return Buffer.concat(chunks)
}

export async function streamImage(id, req, res) {
  return streamFile(id, req, res, { contentType: 'image/jpeg', filename: 'cover.jpg' })
}

export async function deleteFile(id) {
  if (!id || !ObjectId.isValid(id)) return
  await getBucket().delete(new ObjectId(id))
}
