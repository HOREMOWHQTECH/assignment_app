import { Router } from 'express'
import { protect } from '../auth/index.js'
import { BibleBook } from '../schema/BibleBook.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { serializeBibleBook } from '../lib/serialize.js'

export const bibleRouter = Router()
bibleRouter.use(protect)

function groupProgress(entries = []) {
  const progress = {}
  for (const entry of entries) {
    if (!progress[entry.book]) progress[entry.book] = {}
    progress[entry.book][entry.chapter] = entry.status
  }
  return progress
}

bibleRouter.get(
  '/books',
  asyncHandler(async (_req, res) => {
    const books = await BibleBook.find({ custom: true }).sort({ name: 1 }).lean()
    res.json({ books: books.map(serializeBibleBook) })
  }),
)

bibleRouter.get(
  '/progress',
  asyncHandler(async (req, res) => {
    const doc = await BibleProgress.findOne({ user: req.user.id }).lean()
    res.json({ progress: groupProgress(doc?.entries), recent: (doc?.recent || []).slice(0, 10) })
  }),
)

const updateProgress = asyncHandler(async (req, res) => {
  const book = String(req.body.book || '').trim()
  const chapter = Number(req.body.chapter)
  const rawStatus = String(req.body.status ?? '').trim()

  if (!book || !Number.isInteger(chapter) || chapter < 1) throw badRequest('book and a valid chapter are required')
  if (!['done', 'progress', '', 'none', 'clear'].includes(rawStatus)) {
    throw badRequest('status must be done, progress, or empty to clear')
  }

  const bookDoc = await BibleBook.findOne({ name: book }).lean()
  if (!bookDoc) throw notFound('Bible book not found')
  if (chapter > bookDoc.chapters) throw badRequest('Chapter is out of range for this book')

  const doc = await BibleProgress.findOne({ user: req.user.id })
    ?? new BibleProgress({ user: req.user.id, entries: [] })

  const index = doc.entries.findIndex((entry) => entry.book === book && entry.chapter === chapter)
  const clearing = ['', 'none', 'clear'].includes(rawStatus)

  if (clearing && index >= 0) doc.entries.splice(index, 1)
  else if (!clearing) {
    if (index >= 0) doc.entries[index].status = rawStatus
    else doc.entries.push({ book, chapter, status: rawStatus })
    if (rawStatus === 'done') {
      doc.recent = (doc.recent || []).filter((entry) => entry.book !== book)
      doc.recent.unshift({ book, at: new Date() })
      doc.recent = doc.recent.slice(0, 10)
    }
  }

  await doc.save()
  res.json({ progress: groupProgress(doc.entries), recent: (doc.recent || []).slice(0, 10) })
})

bibleRouter.post('/progress', updateProgress)
bibleRouter.post('/log', updateProgress)

// ---------------------------------------------------------------------------
// Scripture lookup for the book reader.
//
// Proxies bible-api.com (public-domain WEB translation) server-side so the
// frontend never talks to a third party directly. Responses are cached in
// memory — scripture text is immutable, so a day-long TTL is safe.
// ---------------------------------------------------------------------------
const VERSE_CACHE_TTL_MS = 24 * 60 * 60 * 1000
const VERSE_CACHE_MAX = 500
const verseCache = new Map() // key -> { at, data }

bibleRouter.get(
  '/verse',
  asyncHandler(async (req, res) => {
    const ref = String(req.query.ref || '').trim()
    if (!ref || ref.length > 80 || !/^[A-Za-z0-9 .,'’\-–:]+$/.test(ref) || !/\d+\s*:\s*\d+/.test(ref)) {
      throw badRequest('A valid scripture reference like "John 3:16" is required')
    }

    const key = ref.toLowerCase().replace(/\s+/g, ' ')
    const hit = verseCache.get(key)
    if (hit && Date.now() - hit.at < VERSE_CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'private, max-age=86400')
      return res.json(hit.data)
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const upstream = `https://bible-api.com/${encodeURIComponent(key).replace(/%20/g, '+')}?translation=web`
      const upstreamRes = await fetch(upstream, {
        signal: controller.signal,
        headers: { 'User-Agent': 'HOREMOW-Reader/1.0' },
      })
      if (!upstreamRes.ok) throw notFound('Scripture reference not found')
      const data = await upstreamRes.json()

      const payload = {
        reference: data.reference || ref,
        translation: data.translation_name || 'World English Bible',
        verses: (data.verses || []).map((v) => ({ verse: v.verse, text: v.text })),
      }
      if (!payload.verses.length) throw notFound('Scripture reference not found')

      if (verseCache.size >= VERSE_CACHE_MAX) {
        verseCache.delete(verseCache.keys().next().value)
      }
      verseCache.set(key, { at: Date.now(), data: payload })

      res.setHeader('Cache-Control', 'private, max-age=86400')
      res.json(payload)
    } finally {
      clearTimeout(timer)
    }
  }),
)
