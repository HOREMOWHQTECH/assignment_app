import { Router } from 'express'
import { protect } from '../auth/index.js'
import { Book } from '../schema/Book.js'
import { BookPage } from '../schema/BookPage.js'
import { BookProgress } from '../schema/BookProgress.js'
import { asyncHandler, badRequest, notFound } from '../lib/errors.js'
import { streamImage, streamPdf } from '../lib/gridfs.js'
import { getCachedPagesWindow, scheduleBackgroundIndex } from '../lib/pdf-cache.js'
import { integer } from '../lib/validation.js'
import { serializeBook } from '../lib/serialize.js'
import { canAccessAudiences, eligibleAudiences, escapeRegExp, visibleConferenceKeys } from '../lib/guards.js'

export const booksRouter = Router()
booksRouter.use(protect)

async function findBook(id, req) {
  const book = await Book.findOne({ id })
  // Audience enforcement: a book outside the user's audiences is
  // indistinguishable from a missing one.
  if (!book || (req && !canAccessAudiences(req.dbUser, book.audiences))) {
    throw notFound('Book not found')
  }
  return book
}

async function findProgress(req, bookId, create = false) {
  let doc = await BookProgress.findOne({ user: req.user.id, bookId })
  if (!doc && create) {
    doc = new BookProgress({ user: req.user.id, bookId, highlights: [] })
  }
  return doc
}

function progressView(doc) {
  return {
    chapter: doc?.chapter || 0,
    page: doc?.page || 0,
    percent: doc?.percent || 0,
    completed: Boolean(doc?.completed),
    lastRead: doc?.lastRead || null,
  }
}

function highlightView(doc) {
  return (doc?.highlights || []).map(({ chapter, page, quote }) => ({ chapter, page, quote }))
}

const TAB_LABELS = { general: 'General', women: 'Women', ministries: 'Ministers', youth: 'Youth' }

// GET /books?search=<text>&audience=all|general|women|ministries|youth
// Server-side search + tab filter over audience-eligible books only.
// Summary counts the whole eligible library, not the filtered view.
// Tabs list only conferences applicable to the user (Women: female/admin).
booksRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const eligible = {
      $or: [
        { audiences: { $in: eligibleAudiences(req.dbUser) } },
        { audiences: { $exists: false } },
        { audiences: [] },
      ],
    }
    const [allEligible, progressDocs] = await Promise.all([
      Book.find(eligible).select('id').lean(),
      BookProgress.find({ user: req.user.id, completed: true }).select('bookId').lean(),
    ])
    const eligibleIds = new Set(allEligible.map((book) => book.id))
    const summary = {
      total: allEligible.length,
      completed: progressDocs.filter((doc) => eligibleIds.has(doc.bookId)).length,
    }
    const tabs = [
      { key: 'all', label: 'All' },
      ...visibleConferenceKeys(req.dbUser).map((key) => ({ key, label: TAB_LABELS[key] })),
    ]

    const filter = { $and: [eligible] }
    const audience = String(req.query.audience || 'all')
    if (audience !== 'all') {
      if (!tabs.some((tab) => tab.key === audience)) {
        return res.json({ books: [], summary, tabs })
      }
      filter.$and.push(
        audience === 'general'
          ? { $or: [{ audiences: 'general' }, { audiences: { $exists: false } }, { audiences: [] }] }
          : { audiences: audience },
      )
    }
    const search = String(req.query.search || req.query.q || '').trim().slice(0, 100)
    if (search) {
      const safe = escapeRegExp(search)
      filter.$and.push({
        $or: [
          { title: { $regex: safe, $options: 'i' } },
          { author: { $regex: safe, $options: 'i' } },
        ],
      })
    }
    const books = await Book.find(filter).sort({ custom: 1, title: 1 }).lean()
    res.json({ books: books.map(serializeBook), summary, tabs })
  }),
)

booksRouter.get(
  '/progress',
  asyncHandler(async (req, res) => {
    const docs = await BookProgress.find({ user: req.user.id }).lean()
    const progress = {}
    for (const doc of docs) progress[doc.bookId] = progressView(doc)
    res.json({ progress })
  }),
)

booksRouter.get(
  '/:id/file',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    if (!book.pdf || !book.fileId) throw notFound('This book has no uploaded PDF')
    const streamed = await streamPdf(book.fileId.toString(), req, res)
    if (!streamed) throw notFound('PDF file not found')
  }),
)

// Web/mobile-safe reading: read-through cached page extraction with windowed batching.
booksRouter.get(
  '/:id/pages',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    if (!book.pdf || !book.fileId) throw notFound('This book has no uploaded PDF')
    const requested = Math.max(1, Number(req.query.page) || 1)
    const count = Math.min(20, Math.max(1, Number(req.query.count) || 1))
    const payload = await getCachedPagesWindow({
      kind: 'book',
      doc: book,
      DocModel: Book,
      PageModel: BookPage,
      fkField: 'bookId',
      requestedPage: requested,
      count,
    })
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.json(payload)
  }),
)

// Structured reader content (cleaned blocks) when available. The frontend
// paginates this stream itself; /:id/pages remains the legacy text window.
booksRouter.get(
  '/:id/content',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    if (!book.content?.chapters?.length) throw notFound('Structured content has not been generated for this book yet')
    res.setHeader('Cache-Control', 'private, max-age=300')
    res.json({
      bookId: book.id,
      title: book.title,
      version: book.content.version || 1,
      cleanedAt: book.content.cleanedAt || null,
      chapters: book.content.chapters,
      toc: book.content.toc || [],
    })
  }),
)

// ---------------------------------------------------------------------------
// Chapter detection for PDF books.
//
// Scans the first few lines of every cached page for heading-shaped lines
// ("Chapter Three", "PART II", ALL-CAPS titles). Running heads that repeat on
// many pages are filtered out so only real section boundaries survive.
// ---------------------------------------------------------------------------

const HEADING_PREFIX_RE = /^(?:chapter|part|prologue|epilogue|book|section|act)\b/i
const NON_HEADING_RE = /^(?:isbn|copyright|all rights|published|printed|first edition|www\.|https?:|@)/i

function isAllCapsHeading(line) {
  if (/[a-z]/.test(line)) return false
  const letters = line.replace(/[^A-Za-z]/g, '')
  const alnum = line.replace(/\s/g, '')
  return letters.length >= 4 && alnum.length > 0 && letters.length / alnum.length >= 0.5
}

function detectChapterHeadings(rows, bookTitle = '') {
  const titleKey = String(bookTitle || '').trim().toLowerCase()
  const hits = []
  const frequency = new Map()

  for (const row of rows) {
    const text = String(row.text || '')
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 10)
    for (const rawLine of lines) {
      // Headings don't end in sentence punctuation — this filters body lines
      // that merely start with a heading word ("CHAPTER 7 was born blind?").
      // Periods and colons are allowed since headings often carry them.
      if (/[!?…]["'”’)\]]?$/.test(rawLine)) continue
      const line = rawLine.replace(/[:.\s]+$/, '').trim()
      if (line.length < 3 || line.length > 64) continue
      if (NON_HEADING_RE.test(line)) continue
      const key = line.toLowerCase()
      if (key === titleKey) continue

      const isHeading = HEADING_PREFIX_RE.test(line) || isAllCapsHeading(line)
      if (!isHeading) continue

      frequency.set(key, (frequency.get(key) || 0) + 1)
      hits.push({ page: row.page, title: line })
      break // one heading candidate per page is enough
    }
  }

  // Drop titles that appear on many pages — those are running heads, not chapters.
  const chapters = hits.filter((h) => (frequency.get(h.title.toLowerCase()) || 0) <= 3)

  // De-duplicate consecutive repeats of the same title.
  const deduped = []
  for (const ch of chapters) {
    const prev = deduped[deduped.length - 1]
    if (prev && prev.title.toLowerCase() === ch.title.toLowerCase() && prev.page === ch.page) continue
    deduped.push(ch)
  }

  return deduped.slice(0, 400)
}

booksRouter.get(
  '/:id/chapters',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    if (!book.pdf || !book.fileId) throw notFound('This book has no uploaded PDF')

    // Kick off (or join) the background indexer so chapter coverage keeps
    // growing as more pages are extracted; the response reflects what is
    // cached right now.
    void scheduleBackgroundIndex({
      kind: 'book',
      doc: book,
      DocModel: Book,
      PageModel: BookPage,
      fkField: 'bookId',
    })

    if (book.content?.chapters?.length) {
      const chapters = book.content.chapters
        .filter((ch) => !/^front matter$/i.test(ch.title || ''))
        .map((ch) => ({
          title: ch.title,
          page: ch.blocks?.find((b) => Array.isArray(b.pages) && b.pages.length)?.pages?.[0] || 1,
        }))
      res.setHeader('Cache-Control', 'private, max-age=60')
      return res.json({
        chapters,
        indexed: true,
        totalPages: Number(book.pages) || 0,
      })
    }

    const rows = await BookPage.find({ bookId: book.id }, { page: 1, text: 1 })
      .sort({ page: 1 })
      .lean()

    const chapters = detectChapterHeadings(rows, book.title)
    res.setHeader('Cache-Control', 'private, max-age=60')
    res.json({
      chapters,
      indexed: Boolean(book.indexed),
      totalPages: Number(book.pages) || 0,
    })
  }),
)

booksRouter.get(
  '/:id/cover',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    if (!book.coverFileId) throw notFound('This book has no cover image')
    const streamed = await streamImage(book.coverFileId.toString(), req, res)
    if (!streamed) throw notFound('Cover image not found')
  }),
)

booksRouter.get(
  '/:id/progress',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const doc = await findProgress(req, req.params.id)
    res.json(progressView(doc))
  }),
)

booksRouter.patch(
  '/:id/progress',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const doc = await findProgress(req, req.params.id, true)

    if (req.body.completed !== undefined) {
      doc.completed = Boolean(req.body.completed)
      if (doc.completed) doc.percent = 100
    }
    if (req.body.percent !== undefined) {
      doc.percent = Math.min(100, integer(req.body.percent, 'Percent'))
    }
    if (req.body.page !== undefined) doc.page = integer(req.body.page, 'Page')
    if (req.body.chapter !== undefined) doc.chapter = integer(req.body.chapter, 'Chapter')

    doc.lastRead = Date.now()
    await doc.save()
    res.json(progressView(doc))
  }),
)

booksRouter.post(
  '/:id/complete',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const doc = await findProgress(req, req.params.id, true)
    doc.completed = req.body.completed === undefined ? true : Boolean(req.body.completed)
    if (doc.completed) doc.percent = 100
    doc.lastRead = Date.now()
    await doc.save()
    res.json(progressView(doc))
  }),
)

booksRouter.get(
  '/:id/highlights',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const doc = await findProgress(req, req.params.id)
    res.json({ highlights: highlightView(doc) })
  }),
)

booksRouter.post(
  '/:id/highlights',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const quote = String(req.body.quote || '').trim()
    if (quote.length <= 3) throw badRequest('quote must be longer than 3 characters')

    let doc = await findProgress(req, req.params.id, true)
    doc.highlights.push({
      chapter: Number(req.body.chapter) || 0,
      page: Number(req.body.page) || 0,
      quote,
      createdAt: new Date(),
    })
    await doc.save()
    res.status(201).json({ highlights: highlightView(doc) })
  }),
)

booksRouter.delete(
  '/:id/highlights/:index',
  asyncHandler(async (req, res) => {
    await findBook(req.params.id, req)
    const doc = await findProgress(req, req.params.id)
    const index = Number(req.params.index)
    if (!Number.isInteger(index) || index < 0 || index >= (doc?.highlights.length || 0)) {
      throw badRequest('Invalid highlight index')
    }
    doc.highlights.splice(index, 1)
    await doc.save()
    res.json({ highlights: highlightView(doc) })
  }),
)

booksRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const book = await findBook(req.params.id, req)
    res.json({ book: serializeBook(book) })
  }),
)
