import { EVENT_KEYS } from '../constants/defaults.js'
import { Log } from '../schema/Log.js'
import { BibleBook } from '../schema/BibleBook.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { Book } from '../schema/Book.js'
import { BookProgress } from '../schema/BookProgress.js'
import { FastingEntry } from '../schema/FastingEntry.js'
import { Message } from '../schema/Message.js'
import { PrayerSession } from '../schema/PrayerSession.js'
import { Soul } from '../schema/Soul.js'
import { User } from '../schema/User.js'
import { getConfig } from './config.js'

const DAYS = 365
const LABELS = { general: 'General', women: 'Women', ministries: 'Ministers', youth: 'Youth' }

const pct = (part, total) => (total > 0 ? Math.min(100, Math.round((part / total) * 100)) : 0)

function grade(progress) {
  if (progress >= 90) return 'Excellent'
  if (progress >= 75) return 'Great'
  if (progress >= 50) return 'Good'
  if (progress >= 25) return 'Fair'
  return 'Keep going'
}

function tagsOf(entry) {
  if (Array.isArray(entry.audiences) && entry.audiences.length) return entry.audiences
  if (Array.isArray(entry.events) && entry.events.length) return entry.events
  return entry.audience ? [entry.audience] : []
}

function matchesKey(list, key, filterKey) {
  return list.includes(key) && (!filterKey || list.includes(filterKey))
}

function secondsOf(entry) {
  if (Number.isFinite(entry.seconds)) return entry.seconds
  return Math.round((entry.minutes || 0) * 60)
}

function countByEvent(entries, key, filterKey, getValue = () => 1) {
  return entries
    .filter((entry) => matchesKey(tagsOf(entry), key, filterKey))
    .reduce((sum, entry) => sum + getValue(entry), 0)
}

export async function computeStreak(userId) {
  const logs = await Log.find({ user: userId }).sort({ loggedAt: -1 }).select('loggedAt').lean()
  if (!logs.length) return 0

  const days = new Set(logs.map((log) => new Date(log.loggedAt).toISOString().slice(0, 10)))
  const cursor = new Date()
  cursor.setUTCHours(0, 0, 0, 0)
  if (!days.has(cursor.toISOString().slice(0, 10))) cursor.setUTCDate(cursor.getUTCDate() - 1)

  let streak = 0
  while (days.has(cursor.toISOString().slice(0, 10))) {
    streak += 1
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }
  return streak
}

export async function computeReport(userId, filterKey = null) {
  const [
    bibleBooks,
    books,
    bibleDoc,
    bookDocs,
    messages,
    souls,
    sessions,
    fasts,
    benchmarks,
    soulTargets,
    prayerTargets,
    fastingTargets,
    user,
  ] = await Promise.all([
    BibleBook.find().lean(),
    Book.find().lean(),
    BibleProgress.findOne({ user: userId }).lean(),
    BookProgress.find({ user: userId }).lean(),
    Message.find({ user: userId }).lean(),
    Soul.find({ user: userId }).lean(),
    PrayerSession.find({ user: userId }).lean(),
    FastingEntry.find({ user: userId }).lean(),
    getConfig('benchmarks'),
    getConfig('soul-targets'),
    getConfig('prayer-targets'),
    getConfig('fasting-targets'),
    User.findById(userId).select('role').lean(),
  ])

  const bibleMap = {}
  for (const entry of bibleDoc?.entries || []) {
    if (!bibleMap[entry.book]) bibleMap[entry.book] = {}
    bibleMap[entry.book][entry.chapter] = entry.status
  }

  let done = 0
  let booksComplete = 0
  for (const book of bibleBooks) {
    const statuses = Object.values(bibleMap[book.name] || {})
    const doneCount = statuses.filter((status) => status === 'done').length
    done += doneCount
    if (doneCount === book.chapters) booksComplete += 1
  }
  const totalChapters = bibleBooks.reduce((sum, book) => sum + book.chapters, 0)

  const realBookIds = new Set(books.map((book) => book.id))
  const completed = bookDocs.filter((doc) => realBookIds.has(doc.bookId) && doc.completed).length

  let msgLogged = 0
  let msgTarget = 0
  const messageRows = EVENT_KEYS.map((key) => {
    const logged = countByEvent(messages, key, filterKey)
    const target = benchmarks?.[key] || 0
    msgLogged += logged
    msgTarget += target
    return { key, label: LABELS[key], logged, target, p: pct(logged, target) }
  })

  let soulLogged = 0
  let soulTarget = 0
  const soulRows = EVENT_KEYS.map((key) => {
    const logged = countByEvent(souls, key, filterKey)
    const target = soulTargets?.[key] || 0
    soulLogged += logged
    soulTarget += target
    return { key, label: LABELS[key], logged, target, p: pct(logged, target) }
  })

  const prayerRole = user?.role === 'leader' || user?.role === 'admin' ? 'leaders' : 'members'
  const dailyPrayTarget = prayerTargets?.[prayerRole] || 0
  const prayTarget = dailyPrayTarget * DAYS
  const prayLogged = sessions
    .filter((session) => !filterKey || tagsOf(session).includes(filterKey))
    .reduce((sum, session) => sum + secondsOf(session) / 60, 0)

  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  const monthFasts = fasts.filter(
    (entry) =>
      new Date(entry.date) >= monthStart && (!filterKey || tagsOf(entry).includes(filterKey)),
  )
  let fastLogged = 0
  let fastTarget = 0
  const fastingRows = EVENT_KEYS.map((key) => {
    const logged = countByEvent(monthFasts, key, null)
    const target = fastingTargets?.[key] || 0
    fastLogged += logged
    fastTarget += target
    return { key, label: LABELS[key], logged, target, p: pct(logged, target) }
  })

  const categories = [
    {
      name: 'Bible Study',
      detail: `${done}/${totalChapters} chapters · ${booksComplete}/${bibleBooks.length} books`,
      pct: pct(done, totalChapters),
    },
    {
      name: 'Books',
      detail: `${completed}/${books.length} books completed`,
      pct: pct(completed, books.length),
    },
    {
      name: 'Messages',
      detail: `${msgLogged}/${msgTarget} logged`,
      pct: pct(msgLogged, msgTarget),
      rows: messageRows,
    },
    {
      name: 'Soul Winning',
      detail: `${soulLogged}/${soulTarget} souls`,
      pct: pct(soulLogged, soulTarget),
      rows: soulRows,
    },
    {
      name: 'Prayer',
      detail: `${Math.round(prayLogged / 60)}h / ${Math.round(prayTarget / 60)}h prayed · ${dailyPrayTarget} min/day ${prayerRole === 'leaders' ? 'leader' : 'member'} target`,
      pct: pct(prayLogged, prayTarget),
    },
    {
      name: 'Fasting',
      detail: `${fastLogged}/${fastTarget} fasts this month`,
      pct: pct(fastLogged, fastTarget),
      rows: fastingRows,
    },
  ]

  const overall = Math.round(categories.reduce((sum, category) => sum + category.pct, 0) / categories.length)

  return {
    categories,
    overall,
    grade: grade(overall),
    date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    generatedAt: new Date().toISOString(),
  }
}
