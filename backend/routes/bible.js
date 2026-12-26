import { Router } from 'express'
import { protect } from '../auth/index.js'
import { BibleBook } from '../schema/BibleBook.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { asyncHandler, badRequest, forbidden, notFound } from '../lib/errors.js'
import { getConfig } from '../lib/config.js'
import {
  applyBookCompletion,
  applyChapter,
  bibleAssignment,
  canonicalBook,
  groupProgress,
  mergeBibleBooks,
} from '../lib/bible.js'
import { prayerRoleOf, resolveTargets2027 } from '../lib/targets2027.js'
import { idempotent } from '../lib/idempotency.js'

export const bibleRouter = Router()
bibleRouter.use(protect)

// Canonical 66 books (constants, real chapter counts) merged with any
// Admin custom books. The 2027 assignment (Admin targets-2027 ranges:
// default Proverbs–Ezekiel, milestones Women Proverbs–Song of Solomon,
// Ministers/Youth Proverbs–Isaiah, General Proverbs–Ezekiel) carries
// real logged/target/percent per visible conference — a man never
// receives Women. Leaders get separate commentary progress.
async function biblePayload(req, doc) {
  const [custom, stored] = await Promise.all([
    BibleBook.find({ custom: true }).lean(),
    getConfig('targets-2027'),
  ])
  const progressDoc =
    doc === undefined ? await BibleProgress.findOne({ user: req.user.id }).lean() : doc
  const entries = progressDoc?.entries || []
  const commentaryEntries = progressDoc?.commentaryEntries || []
  return {
    books: mergeBibleBooks(custom),
    assignment: bibleAssignment({
      config: stored,
      user: req.user,
      entries,
      commentaryEntries,
    }),
    progress: groupProgress(entries),
    commentaryProgress: groupProgress(commentaryEntries),
    recent: (progressDoc?.recent || []).slice(0, 10),
  }
}

bibleRouter.get(
  '/books',
  asyncHandler(async (req, res) => {
    const { books, assignment } = await biblePayload(req)
    res.json({ books, assignment })
  }),
)

bibleRouter.get(
  '/progress',
  asyncHandler(async (req, res) => {
    const { assignment, progress, commentaryProgress, recent } = await biblePayload(req)
    res.json({ progress, commentaryProgress, recent, assignment })
  }),
)

async function resolveBook(name) {
  const canonical = canonicalBook(name)
  if (canonical) return canonical
  const custom = await BibleBook.findOne({ name: String(name || '').trim() }).lean()
  return custom
    ? { id: custom.id, name: custom.name, chapters: custom.chapters, custom: true }
    : null
}

// POST /bible/progress
//   chapter: { book, chapter, status: done|progress|'' }
//   shortcut: { book, completed: true|false } — mark the whole book
//     completed (all chapters done) or unmark it (all chapters cleared)
//   scope: 'bible' (default) | 'commentary' (leaders only, separate)
// Persisted on the user's BibleProgress doc; response carries fresh
// progress + assignment milestones so KPI/dashboard % move at once.
const updateProgress = asyncHandler(async (req, res) => {
  const scope = String(req.body.scope || 'bible').trim().toLowerCase()
  if (!['bible', 'commentary'].includes(scope)) throw badRequest('scope must be bible or commentary')

  const book = await resolveBook(req.body.book)
  if (!book) throw notFound('Bible book not found')

  if (scope === 'commentary') {
    const config = resolveTargets2027(await getConfig('targets-2027'))
    if (!config.commentaryForLeaders || prayerRoleOf(req.user) !== 'leaders') {
      throw forbidden('Commentary progress is for leaders')
    }
  }

  const bookLevel =
    typeof req.body.completed === 'boolean' ||
    ['complete', 'completed', 'unmark', 'incomplete'].includes(
      String(req.body.status ?? '').trim().toLowerCase(),
    )

  const doc =
    (await BibleProgress.findOne({ user: req.user.id })) ??
    new BibleProgress({ user: req.user.id, entries: [], commentaryEntries: [] })
  const field = scope === 'commentary' ? 'commentaryEntries' : 'entries'

  if (bookLevel) {
    const completed =
      typeof req.body.completed === 'boolean'
        ? req.body.completed
        : ['complete', 'completed'].includes(String(req.body.status).trim().toLowerCase())
    doc[field] = applyBookCompletion(doc[field], book, completed)
    if (completed && scope === 'bible') {
      doc.recent = (doc.recent || []).filter((entry) => entry.book !== book.name)
      doc.recent.unshift({ book: book.name, at: new Date() })
      doc.recent = doc.recent.slice(0, 10)
    }
  } else {
    const chapter = Number(req.body.chapter)
    const rawStatus = String(req.body.status ?? '').trim().toLowerCase()
    if (!Number.isInteger(chapter) || chapter < 1) {
      throw badRequest('book and a valid chapter are required')
    }
    if (!['done', 'progress', '', 'none', 'clear'].includes(rawStatus)) {
      throw badRequest('status must be done, progress, or empty to clear')
    }
    if (chapter > book.chapters) throw badRequest('Chapter is out of range for this book')
    const status = ['none', 'clear'].includes(rawStatus) ? '' : rawStatus
    doc[field] = applyChapter(doc[field], book, chapter, status)
    if (status === 'done' && scope === 'bible') {
      doc.recent = (doc.recent || []).filter((entry) => entry.book !== book.name)
      doc.recent.unshift({ book: book.name, at: new Date() })
      doc.recent = doc.recent.slice(0, 10)
    }
  }

  await doc.save()
  const { assignment, progress, commentaryProgress, recent } = await biblePayload(
    req,
    doc.toObject(),
  )
  res.json({ progress, commentaryProgress, recent, assignment })
})

// Idempotency-Key (web offline queue / retries) replays the stored
// response instead of re-applying; the writes themselves are also
// set-state, so a replay can never double-count a chapter.
bibleRouter.post('/progress', idempotent('bible-progress'), updateProgress)
bibleRouter.post('/progress/book', idempotent('bible-progress'), updateProgress)
bibleRouter.post('/log', idempotent('bible-progress'), updateProgress)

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
