import { randomUUID } from 'node:crypto'
import { Router } from 'express'
import { protect, requireAdmin } from '../auth/index.js'
import { uploadBookFiles, verifyBookUploads } from '../lib/upload.js'
import { escapeRegExp } from '../lib/guards.js'
import { rateLimit } from '../lib/http-guards.js'

const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, keyPrefix: 'upload' })
import { BIBLE_BOOKS } from '../constants/bible-books.js'
import { CONFIG_DEFAULTS, EVENT_KEYS } from '../constants/defaults.js'
import { BibleBook } from '../schema/BibleBook.js'
import { Book } from '../schema/Book.js'
import { BookPage } from '../schema/BookPage.js'
import { BookProgress } from '../schema/BookProgress.js'
import { Commentary } from '../schema/Commentary.js'
import { CommentaryPage } from '../schema/CommentaryPage.js'
import { extractPdfPages } from '../lib/pdf-text.js'
import { cleanBookText } from '../lib/book-text-cleaner.js'
import { scheduleBackgroundIndex } from '../lib/pdf-cache.js'
import { asyncHandler, badRequest, forbidden, notFound } from '../lib/errors.js'
import { getConfig, setConfig } from '../lib/config.js'
import { deleteFile, uploadImage, uploadPdf } from '../lib/gridfs.js'
import { serializeBibleBook, serializeBook, serializeCommentary } from '../lib/serialize.js'
import { events, integer, requiredText, sanitizeUser } from '../lib/validation.js'
import { User } from '../schema/User.js'
import { sendPushToUser } from '../lib/push.js'

export const adminRouter = Router()
adminRouter.use(protect, requireAdmin)

const CONFIG_KEYS = Object.keys(CONFIG_DEFAULTS)

function parseAudiences(value) {
  if (value === undefined) return ['general']
  if (Array.isArray(value)) return events(value)
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) return events(parsed)
    } catch {
      return events(value.split(','))
    }
  }
  return ['general']
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

function normalizeDateField(value, label) {
  const text = String(value ?? '').trim()
  if (!text) return ''
  if (!DATE_ONLY.test(text)) throw badRequest(`${label} must use YYYY-MM-DD`)
  const date = new Date(`${text}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) {
    throw badRequest(`${label} is not a valid date`)
  }
  return text
}

function sanitizeEventTargets(value) {
  const result = {}
  for (const key of EVENT_KEYS) {
    const entry = value?.[key] && typeof value[key] === 'object' ? value[key] : {}
    const startDate = normalizeDateField(entry.startDate, `${key} start date`)
    const endDate = normalizeDateField(entry.endDate, `${key} end date`)
    if (startDate && endDate && endDate < startDate) {
      throw badRequest(`${key} end date must be on or after the start date`)
    }
    result[key] = {
      startDate,
      endDate,
      leaders: integer(entry.leaders ?? 0, `${key} leader target`, { min: 0 }),
      members: integer(entry.members ?? 0, `${key} member target`, { min: 0 }),
    }
  }
  return result
}

function runUpload(req, res, next) {
  uploadBookFiles(req, res, (error) => (error ? next(error) : verifyBookUploads(req, res, next)))
}

async function createBook({ pdf, cover, title, author, audiences, userId }) {
  const id = `custom-${randomUUID()}`
  const metadata = { bookId: id, uploadedBy: userId }
  const uploadedIds = []

  try {
    const fileId = await uploadPdf(pdf.buffer, pdf.originalname, metadata)
    uploadedIds.push(fileId)

    const coverFileId = cover
      ? await uploadImage(cover.buffer, cover.originalname, cover.sniffed.mime, { ...metadata, kind: 'cover' })
      : undefined
    if (coverFileId) uploadedIds.push(coverFileId)

    const book = await Book.create({
      id,
      title,
      author,
      audiences,
      custom: true,
      pdf: true,
      fileId,
      coverFileId,
      createdBy: userId,
    })

    // Warm up page cache immediately in background using the uploaded buffer
    void scheduleBackgroundIndex({
      kind: 'book',
      doc: book,
      DocModel: Book,
      PageModel: BookPage,
      fkField: 'bookId',
      buffer: pdf.buffer,
      onIndexed: async (indexedDoc) => {
        const rows = await BookPage.find({ bookId: indexedDoc.id }, { page: 1, text: 1 })
          .sort({ page: 1 })
          .lean()
        if (!rows.length) return
        const { chapters, toc, report } = cleanBookText(rows, { title: indexedDoc.title })
        await Book.updateOne(
          { id: indexedDoc.id },
          {
            $set: {
              content: {
                version: 1,
                cleanedAt: new Date().toISOString(),
                chapters,
                toc,
                report: {
                  blocksPerType: report.blocksPerType,
                  removed: report.removed,
                  unclassifiedCount: report.unclassifiedCount,
                },
              },
            },
          },
        )
      },
    })

    return book
  } catch (error) {
    await Promise.all(uploadedIds.map((fileId) => deleteFile(fileId.toString())))
    throw error
  }
}


const BIBLE_BOOK_NAMES = new Set(BIBLE_BOOKS.map((book) => book.name.toLowerCase()))

function sanitizeTitleList(value, label) {
  if (!Array.isArray(value)) throw badRequest(`${label} must be a list of book titles`)
  const titles = value.map((title) => String(title ?? '').trim()).filter(Boolean)
  if (titles.some((title) => title.length > 300)) throw badRequest(`${label} titles are too long`)
  return [...new Set(titles)]
}

function nullableTarget(value, label) {
  if (value === null || value === undefined || value === '') return null
  return integer(value, label, { min: 0 })
}

// 2027 assignment targets: dates, daily prayer rates, per-conference
// milestones, book lists, Bible ranges, fasting/soul derivation and
// the cannot-read audio note. Null fasting/souls/books = derived /
// whole list (see lib/targets2027.js).
function sanitizeTargets2027(body) {
  const conferences = {}
  for (const key of EVENT_KEYS) {
    const entry = body.conferences?.[key] && typeof body.conferences[key] === 'object'
      ? body.conferences[key]
      : {}
    const startDate = normalizeDateField(entry.startDate, `${key} start date`)
    const endDate = normalizeDateField(entry.endDate, `${key} end date`)
    if (!startDate || !endDate) throw badRequest(`${key} conference needs start and end dates`)
    if (endDate < startDate) throw badRequest(`${key} end date must be on or after the start date`)
    const bibleFrom = String(entry.bibleFrom ?? '').trim()
    const bibleTo = String(entry.bibleTo ?? '').trim()
    if (!BIBLE_BOOK_NAMES.has(bibleFrom.toLowerCase()) || !BIBLE_BOOK_NAMES.has(bibleTo.toLowerCase())) {
      throw badRequest(`${key} Bible range must use Bible book names (e.g. Proverbs to Ezekiel)`)
    }
    const fromIndex = BIBLE_BOOKS.findIndex((book) => book.name.toLowerCase() === bibleFrom.toLowerCase())
    const toIndex = BIBLE_BOOKS.findIndex((book) => book.name.toLowerCase() === bibleTo.toLowerCase())
    if (toIndex < fromIndex) throw badRequest(`${key} Bible range end must come after its start`)
    conferences[key] = {
      startDate,
      endDate,
      messages: integer(entry.messages ?? 0, `${key} message target`, { min: 0 }),
      books: nullableTarget(entry.books, `${key} book target`),
      bibleFrom: BIBLE_BOOKS[fromIndex].name,
      bibleTo: BIBLE_BOOKS[toIndex].name,
      fasting: nullableTarget(entry.fasting, `${key} fasting target`),
      souls: nullableTarget(entry.souls, `${key} soul target`),
    }
  }
  const periodStart = normalizeDateField(body.periodStart, 'Counting period start')
  if (!periodStart) throw badRequest('Counting period start date is required')
  return {
    periodStart,
    prayerDailyMinutes: {
      members: integer(body.prayerDailyMinutes?.members ?? 0, 'Member daily prayer minutes', { min: 0 }),
      leaders: integer(body.prayerDailyMinutes?.leaders ?? 0, 'Leader daily prayer minutes', { min: 0 }),
    },
    fastingPerMonth: integer(body.fastingPerMonth ?? 0, 'Fasting days per month', { min: 0 }),
    soulsPerYear: integer(body.soulsPerYear ?? 0, 'Souls per year', { min: 0 }),
    soulPeriodMonths: integer(body.soulPeriodMonths ?? 6, 'Soul period (months)', { min: 1 }),
    commentaryForLeaders: body.commentaryForLeaders !== false,
    commentaryNote: String(body.commentaryNote ?? '').trim().slice(0, 500),
    audio: {
      listenRepeats: integer(body.audio?.listenRepeats ?? 3, 'Audio listen repeats', { min: 0 }),
      note: String(body.audio?.note ?? '').trim().slice(0, 500),
    },
    books: {
      adults: sanitizeTitleList(body.books?.adults, 'Adults book list'),
      youth: sanitizeTitleList(body.books?.youth, 'Youth book list'),
      requiredBeforeWomen: sanitizeTitleList(
        body.books?.requiredBeforeWomen ?? [],
        'Required-before-Women book list',
      ),
    },
    conferences,
  }
}

// Every config key is shape-checked; unknown keys never reach the store
// (mergeConfig also drops them + prototype-polluting keys).
function sanitizeConfig(key, body) {
  if (key === 'event-targets') return sanitizeEventTargets(body)
  if (key === 'targets-2027') return sanitizeTargets2027(body)
  if (key === 'settings') {
    const modules = {}
    for (const [name, enabled] of Object.entries(body.modules || {})) {
      if (typeof enabled === 'boolean') modules[name] = enabled
    }
    return { modules }
  }
  if (key === 'prayer-targets') {
    return {
      leaders: integer(body.leaders ?? 0, 'Leader prayer target', { min: 0 }),
      members: integer(body.members ?? 0, 'Member prayer target', { min: 0 }),
    }
  }
  const result = {}
  for (const eventKey of EVENT_KEYS) {
    result[eventKey] = integer(body[eventKey] ?? 0, `${eventKey} target`, { min: 0 })
  }
  return result
}

adminRouter.get(
  '/books',
  asyncHandler(async (_req, res) => {
    const books = await Book.find().sort({ custom: 1, title: 1 }).lean()
    res.json({ books: books.map(serializeBook) })
  }),
)

adminRouter.post('/books', uploadLimiter, runUpload, asyncHandler(async (req, res) => {
  const pdf = req.files?.file?.[0]
  if (!pdf) throw badRequest('A PDF file is required')

  const book = await createBook({
    pdf,
    cover: req.files?.cover?.[0],
    title: requiredText(req.body.title, 'Title'),
    author: requiredText(req.body.author, 'Author'),
    audiences: parseAudiences(req.body.audiences ?? req.body['audiences[]']),
    userId: req.user.id,
  })

  res.status(201).json({ book: serializeBook(book) })
}))

adminRouter.delete(
  '/books/:id',
  asyncHandler(async (req, res) => {
    const book = await Book.findOne({ id: req.params.id })
    if (!book) throw notFound('Book not found')

    await Promise.all([
      book.fileId ? deleteFile(book.fileId.toString()) : Promise.resolve(),
      book.coverFileId ? deleteFile(book.coverFileId.toString()) : Promise.resolve(),
    ])
    await Promise.all([
      Book.deleteOne({ _id: book._id }),
      BookPage.deleteMany({ bookId: book.id }),
      BookProgress.deleteMany({ bookId: book.id }),
    ])
    res.json({ ok: true })
  }),
)

async function createCommentary({ pdf, title, author, audiences, userId }) {
  const extracted = await extractPdfPages(pdf.buffer)
  const pages = extracted.pages
    .map((text, index) => ({ page: index + 1, text }))
    .filter((page) => page.text.length > 0)

  if (!pages.length) {
    throw badRequest('This PDF has no searchable text. It may be a scanned document. Upload a text-based PDF.')
  }

  const id = `commentary-${randomUUID()}`
  const fileId = await uploadPdf(pdf.buffer, pdf.originalname, {
    commentaryId: id,
    uploadedBy: userId,
  })

  try {
    const commentary = await Commentary.create({
      id,
      title,
      author,
      audiences,
      custom: true,
      pdf: true,
      fileId,
      pages: extracted.totalPages,
      searchable: true,
      indexed: true,
      createdBy: userId,
    })

    for (let index = 0; index < pages.length; index += 200) {
      await CommentaryPage.insertMany(
        pages.slice(index, index + 200).map((page) => ({ ...page, commentaryId: id })),
        { ordered: false },
      )
    }

    return commentary
  } catch (error) {
    await Promise.all([
      deleteFile(fileId.toString()),
      CommentaryPage.deleteMany({ commentaryId: id }),
      Commentary.deleteOne({ id }),
    ])
    throw error
  }
}

adminRouter.get(
  '/commentaries',
  asyncHandler(async (_req, res) => {
    const commentaries = await Commentary.find().sort({ custom: 1, title: 1 }).lean()
    res.json({ commentaries: commentaries.map(serializeCommentary) })
  }),
)

adminRouter.post(
  '/commentaries',
  uploadLimiter,
  runUpload,
  asyncHandler(async (req, res) => {
    const pdf = req.files?.file?.[0]
    if (!pdf) throw badRequest('A PDF file is required')

    const commentary = await createCommentary({
      pdf,
      title: requiredText(req.body.title, 'Title'),
      author: String(req.body.author || '').trim() || 'Unknown',
      audiences: parseAudiences(req.body.audiences ?? req.body['audiences[]']),
      userId: req.user.id,
    })

    res.status(201).json({ commentary: serializeCommentary(commentary) })
  }),
)

adminRouter.delete(
  '/commentaries/:id',
  asyncHandler(async (req, res) => {
    const commentary = await Commentary.findOne({ id: req.params.id })
    if (!commentary) throw notFound('Commentary not found')

    await Promise.all([
      commentary.fileId ? deleteFile(commentary.fileId.toString()) : Promise.resolve(),
      CommentaryPage.deleteMany({ commentaryId: commentary.id }),
      Commentary.deleteOne({ _id: commentary._id }),
    ])
    res.json({ ok: true })
  }),
)

adminRouter.get(
  '/bible-books',
  asyncHandler(async (_req, res) => {
    const books = await BibleBook.find().sort({ custom: 1, chapters: -1 }).lean()
    res.json({ books: books.map(serializeBibleBook) })
  }),
)

adminRouter.post(
  '/bible-books',
  asyncHandler(async (req, res) => {
    const name = requiredText(req.body.name, 'Book name')
    const known = BIBLE_BOOKS.find((book) => book.name.toLowerCase() === name.toLowerCase())
    // Honour an explicit chapter count (web form); fall back to the
    // canonical count for known books, then 1 (mobile sends name only).
    const requestedChapters = req.body.chapters !== undefined ? integer(req.body.chapters, 'Chapters', { min: 1 }) : null

    const existing = await BibleBook.findOne({ name })
    if (existing) {
      if (existing.custom) throw badRequest('This Bible book already exists')
      existing.custom = true
      existing.chapters = requestedChapters || known?.chapters || existing.chapters || 1
      existing.testament = known?.testament || existing.testament || 'custom'
      await existing.save()
      res.json({ book: serializeBibleBook(existing) })
      return
    }

    const book = await BibleBook.create({
      id: `custom-${randomUUID()}`,
      name,
      chapters: requestedChapters || known?.chapters || 1,
      testament: known?.testament || 'custom',
      custom: true,
    })
    res.status(201).json({ book: serializeBibleBook(book) })
  }),
)

adminRouter.delete(
  '/bible-books/:id',
  asyncHandler(async (req, res) => {
    const book = await BibleBook.findOne({ id: req.params.id })
    if (!book) throw notFound('Bible book not found')
    if (!book.custom) throw forbidden('Built-in Bible books cannot be deleted')
    await BibleBook.deleteOne({ _id: book._id })
    res.json({ ok: true })
  }),
)

// ---------------------------------------------------------------------------
// User management: list users and assign/remove roles (overseer included).
// Registered before the generic /:key config routes below.
// ---------------------------------------------------------------------------

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const filter = {}
    if (req.query.role) filter.role = String(req.query.role)
    if (req.query.requested === '1' || req.query.requested === 'true') filter.overseerRequested = true
    if (req.query.q) {
      const q = String(req.query.q).trim()
      const safeQ = escapeRegExp(q.slice(0, 100))
      filter.$or = [
        { name: { $regex: safeQ, $options: 'i' } },
        { email: { $regex: safeQ, $options: 'i' } },
        { chapter: { $regex: safeQ, $options: 'i' } },
      ]
    }
    const users = await User.find(filter).sort({ overseerRequested: -1, name: 1 }).limit(200).lean()
    res.json({ users: users.map(sanitizeUser) })
  }),
)

adminRouter.patch(
  '/users/:id/role',
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.params.id)
    if (!user) throw notFound('User not found')
    if (user.role === 'admin') throw badRequest('Admin accounts cannot be demoted here')
    const role = String(req.body?.role || '')
    if (!['member', 'leader', 'overseer'].includes(role)) throw badRequest('Invalid role')
    if (role === 'overseer' && (!user.country || !user.state)) {
      throw badRequest('An overseer needs a country and state/region (their monitoring scope)')
    }
    if (user.role !== role) {
      user.role = role
      user.tokenVersion = (user.tokenVersion || 0) + 1 // revoke stale-role tokens
    }
    if (role === 'overseer') user.overseerRequested = false
    if (role === 'leader') user.leaderRequested = false
    if (role === 'member') { user.overseerRequested = false; user.leaderRequested = false }
    await user.save()
    if (role === 'overseer') {
      void sendPushToUser(user._id, {
        title: 'Overseer access approved',
        body: `You can now monitor members in ${user.country} · ${user.state}.`,
        data: { type: 'overseer-approved', url: '/overseer' },
      })
    }
    res.json({ user: sanitizeUser(user) })
  }),
)

adminRouter.get(
  '/:key',
  asyncHandler(async (req, res) => {
    if (!CONFIG_KEYS.includes(req.params.key)) throw notFound('Configuration key not found')
    res.json({ value: await getConfig(req.params.key) })
  }),
)

adminRouter.put(
  '/:key',
  asyncHandler(async (req, res) => {
    if (!CONFIG_KEYS.includes(req.params.key)) throw notFound('Configuration key not found')
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw badRequest('A configuration object is required')
    }
    const value = sanitizeConfig(req.params.key, req.body)
    res.json({ value: await setConfig(req.params.key, value) })
  }),
)
