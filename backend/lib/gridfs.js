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

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim())
  if (!match) return null

  let start = match[1] === '' ? null : Number(match[1])
  let end = match[2] === '' ? null : Number(match[2])
  if (start === null && end === null) return null

  if (start === null) {
    // Suffix range: bytes=-500 means the last 500 bytes.
    const length = Math.min(end, size)
    start = size - length
    end = size - 1
  } else {
    end = end === null ? size - 1 : Math.min(end, size - 1)
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= size) {
    return null
  }
  return { start, end }
}

async function streamFile(id, req, res, fallback = {}) {
  if (!ObjectId.isValid(id)) throw badRequest('Invalid file id')

  const objectId = new ObjectId(id)
  const file = await getBucket().find({ _id: objectId }).toArray()
  if (!file.length) return false

  const meta = file[0]
  const filename = (meta.filename || fallback.filename || 'file').replace(/"/g, '')
  const size = meta.length
  const rangeHeader = req?.headers?.range
  const range = rangeHeader ? parseRange(rangeHeader, size) : null

  if (rangeHeader && !range) {
    res.status(416)
    res.setHeader('Content-Range', `bytes */${size}`)
    res.end()
    return true
  }

  const start = range ? range.start : 0
  const end = range ? range.end : size - 1

  const SAFE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/gif']
  const storedType = meta.contentType || fallback.contentType || ''
  const contentType = SAFE_TYPES.includes(storedType) ? storedType : 'application/octet-stream'
  res.setHeader('Content-Type', contentType)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Disposition', `${contentType === 'application/octet-stream' ? 'attachment' : 'inline'}; filename="${filename}"`)
  res.setHeader('Accept-Ranges', 'bytes')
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
    stream.on('error', reject)
    stream.on('end', resolve)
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
