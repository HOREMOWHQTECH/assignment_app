import { Types } from 'mongoose'
import multer from 'multer'
import { Router } from 'express'
import { protect } from '../auth/index.js'
import { env } from '../lib/env.js'
import { ApiError, asyncHandler, badRequest, conflict, notFound } from '../lib/errors.js'
import { computeReport, computeStreak } from '../lib/report.js'
import { sanitizeUser } from '../lib/validation.js'
import { uploadImage, uploadPdf } from '../lib/gridfs.js'
import { User } from '../schema/User.js'
import { Message } from '../schema/Message.js'
import { Soul } from '../schema/Soul.js'
import { PrayerSession } from '../schema/PrayerSession.js'
import { FastingEntry } from '../schema/FastingEntry.js'
import { BibleBook } from '../schema/BibleBook.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { Book } from '../schema/Book.js'
import { BookProgress } from '../schema/BookProgress.js'
import { OfflineSubmission } from '../schema/OfflineSubmission.js'
import { sendPushToUser } from '../lib/push.js'
import { escapeRegExp, memberFilter, sniffFile } from '../lib/guards.js'
import { rateLimit } from '../lib/http-guards.js'

const uploadLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, keyPrefix: 'upload' })

export const overseerRouter = Router()

// Role is read fresh from the DB (JWT claims go stale when an admin
// approves/removes an overseer — privileges change on next request).
const requireOverseer = asyncHandler(async (req, _res, next) => {
  const me = await User.findById(req.user.id)
  if (!me || !['overseer', 'admin'].includes(me.role)) {
    throw new ApiError(403, 'Overseer access required')
  }
  req.overseer = me
  next()
})

overseerRouter.use(protect, requireOverseer)

// Scope (lib/guards.js, unit-tested): admins see everyone; overseers see
// members/leaders in their zone, else country+state, else country. An
// overseer with NO geography matches nobody — the sentinel is $and-wrapped
// so it cannot be overwritten into "everyone".

async function scopedMember(me, id) {
  if (!Types.ObjectId.isValid(id)) throw badRequest('Invalid member id')
  const member = await User.findOne({ $and: [memberFilter(me), { _id: id }] })
  if (!member) throw notFound('Member not found in your scope')
  return member
}

overseerRouter.get(
  '/members',
  asyncHandler(async (req, res) => {
    const filter = memberFilter(req.overseer)
    const q = String(req.query.q || '').trim().slice(0, 100)
    if (q) {
      const safeQ = escapeRegExp(q)
      filter.$and = [...(filter.$and || []), {
        $or: [
          { name: { $regex: safeQ, $options: 'i' } },
          { email: { $regex: safeQ, $options: 'i' } },
          { chapter: { $regex: safeQ, $options: 'i' } },
          { zone: { $regex: safeQ, $options: 'i' } },
        ],
      }]
    }
    const members = await User.find(filter).sort({ name: 1 }).limit(200).lean()
    const detailed = await Promise.all(members.map(async (member) => {
      const [report, streak] = await Promise.all([
        computeReport(member._id),
        computeStreak(member._id),
      ])
      return { ...sanitizeUser(member), streak, report }
    }))
    res.json({
      overseer: sanitizeUser(req.overseer.toObject()),
      scope: req.overseer.role === 'admin'
        ? { country: null, state: null, zone: null }
        : {
            country: req.overseer.country || '',
            state: req.overseer.state || '',
            zone: req.overseer.zone || '',
          },
      members: detailed,
    })
  }),
)

overseerRouter.get(
  '/members/:id/report',
  asyncHandler(async (req, res) => {
    const member = await scopedMember(req.overseer, req.params.id)
    const [report, streak] = await Promise.all([
      computeReport(member._id),
      computeStreak(member._id),
    ])
    res.json({ member: sanitizeUser(member.toObject()), streak, report })
  }),
)

// ---------------------------------------------------------------------------
// Offline paper-form submissions (scanned, OCR'd in browser, confirmed here)
// ---------------------------------------------------------------------------

const scanUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    // Real type is verified by magic bytes in the handler.
    return cb(null, true)
  },
})

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

function intField(value, label, max = 100000) {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n) || n < 0) throw badRequest(`${label} must be a non-negative number`)
  return Math.min(max, Math.floor(n))
}

function parseListField(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean)
  const text = String(value || '').trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean)
  } catch { /* fall through to newline/comma split */ }
  return text.split(/[\n,;]/).map((v) => v.trim()).filter(Boolean)
}

function parseJsonField(value) {
  if (!value) return {}
  if (typeof value === 'object') return value
  try { return JSON.parse(value) } catch { return {} }
}

function monthDates(month) {
  const [y, m] = month.split('-').map(Number)
  const start = new Date(Date.UTC(y, m - 1, 1))
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { start, daysInMonth }
}

overseerRouter.post(
  '/offline-submissions',
  uploadLimiter,
  scanUpload.single('scan'),
  asyncHandler(async (req, res) => {
    const me = req.overseer
    const month = String(req.body.month || '').trim()
    if (!MONTH_RE.test(month)) throw badRequest('Month must be YYYY-MM')
    const member = await scopedMember(me, String(req.body.memberId || ''))
    const totalsIn = parseJsonField(req.body.totals)
    const totals = {
      bibleChapters: intField(totalsIn.bibleChapters, 'Bible chapters', 2000),
      messages: intField(totalsIn.messages, 'Messages', 500),
      soulsWon: intField(totalsIn.soulsWon, 'Souls won', 500),
      prayerMinutes: intField(totalsIn.prayerMinutes, 'Prayer minutes', 200000),
      fastingDays: intField(totalsIn.fastingDays, 'Fasting days', 31),
    }
    const soulNames = parseListField(req.body.soulNames)
    const bookTitles = parseListField(req.body.bookTitles)
    const bibleBookName = String(req.body.bibleBook || '').trim()
    if (!Object.values(totals).some((n) => n > 0) && !soulNames.length && !bookTitles.length) {
      throw badRequest('Enter at least one total from the form')
    }

    let scanSniffed = null
    if (req.file) {
      scanSniffed = sniffFile(req.file.buffer)
      if (!scanSniffed) throw badRequest('Scan must be a real image or PDF file')
    }
    const idempotencyKey = String(
      req.headers['idempotency-key'] || req.body.idempotencyKey || '',
    ).slice(0, 200)

    // Claim first: the unique (overseer, member, month) row exists before
    // any assignment writes. A completed claim replays its result; a
    // failed/processing claim resumes with dedupe checks below, so a
    // retry after a mid-failure never duplicates entries.
    let submission
    try {
      submission = await OfflineSubmission.create({
        overseer: me._id,
        member: member._id,
        month,
        totals,
        soulNames,
        bookTitles,
        bibleBook: bibleBookName,
        ocrText: String(req.body.ocrText || '').slice(0, 20000),
        note: String(req.body.note || '').trim().slice(0, 500),
        status: 'processing',
        idempotencyKey,
        applied: {},
      })
    } catch (error) {
      if (error.code !== 11000) throw error
      submission = await OfflineSubmission.findOne({ overseer: me._id, member: member._id, month })
      if (!submission) throw error
      if (submission.status === 'completed' || !submission.status) {
        if (idempotencyKey && submission.idempotencyKey === idempotencyKey) {
          return res.json({
            submission: {
              id: submission._id.toString(),
              memberId: member._id.toString(),
              month,
              totals: submission.totals,
              applied: submission.applied,
              scanName: submission.scanName,
              createdAt: submission.createdAt,
            },
            applied: submission.applied,
            replayed: true,
          })
        }
        throw conflict(`This member's ${month} form has already been applied`)
      }
      submission.status = 'processing'
      await submission.save()
    }

    try {

    const { start, daysInMonth } = monthDates(month)
    const applied = { messages: 0, souls: 0, prayerMinutes: 0, fastingDays: 0, bibleChapters: 0, booksCompleted: [] }

    if (totals.messages > 0) {
      const already = await Message.countDocuments({
        user: member._id,
        title: { $regex: `^Offline form ${escapeRegExp(month)} \(` },
      })
      const docs = Array.from({ length: Math.max(0, totals.messages - already) }, (_, i) => ({
        user: member._id,
        title: `Offline form ${month} (${already + i + 1}/${totals.messages})`,
        speaker: 'Offline form',
        audiences: ['general'],
        date: start,
      }))
      if (docs.length) await Message.insertMany(docs)
      applied.messages = already + docs.length
    }

    const soulCount = Math.max(totals.soulsWon, soulNames.length)
    if (soulCount > 0) {
      const alreadySouls = await Soul.countDocuments({
        user: member._id, phone: 'offline-form', date: start,
      })
      const docs = Array.from({ length: Math.max(0, soulCount - alreadySouls) }, (_, i) => ({
        user: member._id,
        name: soulNames[alreadySouls + i] || `Soul won — offline ${month} (${alreadySouls + i + 1})`,
        phone: 'offline-form',
        tag: 'none',
        events: ['general'],
        date: start,
      }))
      if (docs.length) await Soul.insertMany(docs)
      applied.souls = alreadySouls + docs.length
    }

    if (totals.prayerMinutes > 0) {
      const prayerDate = new Date(start.getTime() + (daysInMonth - 1) * 86400000)
      const alreadyPrayer = await PrayerSession.exists({
        user: member._id, date: prayerDate, seconds: totals.prayerMinutes * 60,
      })
      if (!alreadyPrayer) await PrayerSession.create({
        user: member._id,
        seconds: totals.prayerMinutes * 60,
        minutes: totals.prayerMinutes,
        events: ['general'],
        date: new Date(start.getTime() + (daysInMonth - 1) * 86400000),
      })
      applied.prayerMinutes = totals.prayerMinutes
    }

    if (totals.fastingDays > 0) {
      let created = 0
      for (let d = 1; d <= Math.min(totals.fastingDays, daysInMonth); d += 1) {
        const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), d))
        const exists = await FastingEntry.exists({ user: member._id, date })
        if (!exists) {
          await FastingEntry.create({ user: member._id, events: ['general'], date })
          created += 1
        }
      }
      applied.fastingDays = created
    }

    if (bibleBookName && totals.bibleChapters > 0) {
      const bibleBook = await BibleBook.findOne({ name: { $regex: `^${bibleBookName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } })
      if (bibleBook) {
        const progress = await BibleProgress.findOne({ user: member._id })
        const done = new Set((progress?.entries || []).filter((e) => e.status === 'done' && e.book === bibleBook.name).map((e) => e.chapter))
        const entries = [...(progress?.entries || [])]
        let remaining = totals.bibleChapters
        for (let c = 1; c <= bibleBook.chapters && remaining > 0; c += 1) {
          if (done.has(c)) continue
          const existingEntry = entries.find((e) => e.book === bibleBook.name && e.chapter === c)
          if (existingEntry) existingEntry.status = 'done'
          else entries.push({ book: bibleBook.name, chapter: c, status: 'done' })
          remaining -= 1
        }
        await BibleProgress.findOneAndUpdate(
          { user: member._id },
          { $set: { entries } },
          { upsert: true, new: true },
        )
        applied.bibleChapters = totals.bibleChapters - remaining
      }
    }

    for (const title of bookTitles) {
      const book = await Book.findOne({ title: { $regex: `^${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' } })
      if (!book) continue
      await BookProgress.findOneAndUpdate(
        { user: member._id, bookId: book.id },
        { $set: { completed: true, percent: 100, lastRead: new Date() } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      )
      applied.booksCompleted.push(book.title)
    }

    let scanName = submission.scanName || ''
    if (req.file && !submission.scanFileId) {
      scanName = req.file.originalname || 'scan'
      submission.scanFileId = scanSniffed.kind === 'pdf'
        ? await uploadPdf(req.file.buffer, scanName, { kind: 'offline-scan', overseer: String(me._id), member: String(member._id) })
        : await uploadImage(req.file.buffer, scanName, scanSniffed.mime, { kind: 'offline-scan', overseer: String(me._id), member: String(member._id) })
      submission.scanName = scanName
    }

    submission.applied = applied
    submission.status = 'completed'
    await submission.save()

    void sendPushToUser(member._id, {
      title: 'Offline form recorded',
      body: `Your ${month} assignment record was added by your overseer.`,
      data: { type: 'offline-applied', month, url: '/reports' },
    })

    res.status(201).json({
      submission: {
        id: submission._id.toString(),
        memberId: member._id.toString(),
        month,
        totals,
        applied,
        scanName,
        createdAt: submission.createdAt,
      },
      applied,
    })
    } catch (error) {
      submission.status = 'failed'
      submission.applied = applied
      await submission.save().catch(() => {})
      throw error
    }
  }),
)

overseerRouter.get(
  '/offline-submissions',
  asyncHandler(async (req, res) => {
    const submissions = await OfflineSubmission.find({ overseer: req.overseer._id })
      .populate('member', 'name email chapter zone')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean()
    res.json({
      submissions: submissions.map((s) => ({
        id: s._id.toString(),
        member: s.member ? { id: s.member._id.toString(), name: s.member.name, email: s.member.email } : null,
        month: s.month,
        totals: s.totals,
        applied: s.applied,
        scanName: s.scanName,
        createdAt: s.createdAt,
      })),
    })
  }),
)
