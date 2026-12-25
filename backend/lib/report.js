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
import { aggregatePercent, canAccessAudiences, targetPercent, visibleConferenceKeys } from './guards.js'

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

function dayKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString().slice(0, 10)
}

// Extra prayer on a strong day is recorded but never banked to cover a missed day.
function creditedMinutes(entries, dailyTarget) {
  if (!(dailyTarget > 0)) return 0
  const perDay = new Map()
  for (const entry of entries) {
    const key = dayKey(entry.date)
    if (!key) continue
    perDay.set(key, (perDay.get(key) || 0) + secondsOf(entry) / 60)
  }
  let credited = 0
  for (const minutes of perDay.values()) credited += Math.min(minutes, dailyTarget)
  return credited
}

function parseDateBoundary(value, endOfDay = false) {
  const text = String(value || '').trim()
  if (!text) return null
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text)
  const iso = dateOnly ? `${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : text
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function conferenceProgress({ eventTargets, eventKey, prayerRole, sessions }) {
  const config = eventTargets?.[eventKey] || {}
  const target = Math.max(0, Number(config[prayerRole]) || 0)

  const start = parseDateBoundary(config.startDate)
  const end = parseDateBoundary(config.endDate, true)
  const now = Date.now()
  const inWindow = (entry) => {
    const date = new Date(entry.date)
    if (Number.isNaN(date.getTime())) return false
    if (start && date < start) return false
    if (end && date > end) return false
    return true
  }

  // Every prayer session counts toward each conference target inside its window.
  const minutes = sessions.filter(inWindow).reduce((sum, entry) => sum + secondsOf(entry) / 60, 0)
  const logged = Math.round(minutes)
  const remaining = Math.max(0, target - logged)
  const phase = end && now > end.getTime() ? 'ended' : start && now < start.getTime() ? 'upcoming' : 'active'

  return {
    key: eventKey,
    label: LABELS[eventKey],
    role: prayerRole,
    target,
    logged,
    remaining,
    percent: targetPercent(logged, target), // null when no target configured -> UI dash
    completed: target > 0 && logged >= target,
    startDate: config.startDate || '',
    endDate: config.endDate || '',
    startsInMs: start ? start.getTime() - now : null,
    endsInMs: end ? end.getTime() - now : null,
    phase,
  }
}

function countByEvent(entries, _key, filterKey, getValue = () => 1) {
  // Assignment logs count toward every conference target, regardless of the event tag chosen when logging.
  return entries
    .filter((entry) => !filterKey || tagsOf(entry).includes(filterKey))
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
    eventTargets,
    user,
  ] = await Promise.all([
    BibleBook.find({ custom: true }).lean(),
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
    getConfig('event-targets'),
    User.findById(userId).select('role gender event').lean(),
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

  const eligibleBooks = books.filter((book) => canAccessAudiences(user, book.audiences))
  const realBookIds = new Set(eligibleBooks.map((book) => book.id))
  const completed = bookDocs.filter((doc) => realBookIds.has(doc.bookId) && doc.completed).length

  const visibleEvents = visibleConferenceKeys(user)
  let msgLogged = 0
  let msgTarget = 0
  // A logged message counts toward ALL applicable conferences.
  const messageRows = visibleEvents.map((key) => {
    const logged = messages.length
    const target = benchmarks?.[key] || 0
    msgLogged += logged
    msgTarget += target
    return { key, label: LABELS[key], logged, target, p: pct(logged, target) }
  })

  let soulLogged = 0
  let soulTarget = 0
  const soulRows = visibleEvents.map((key) => {
    const logged = countByEvent(souls, key, filterKey)
    const target = soulTargets?.[key] || 0
    soulLogged += logged
    soulTarget += target
    return { key, label: LABELS[key], logged, target, p: pct(logged, target) }
  })

  const prayerRole = ['leader', 'overseer', 'admin'].includes(user?.role) ? 'leaders' : 'members'
  const dailyPrayTarget = prayerTargets?.[prayerRole] || 0
  const prayTarget = dailyPrayTarget * DAYS
  const filteredSessions = sessions.filter(
    (session) => !filterKey || tagsOf(session).includes(filterKey),
  )
  const prayLogged = filteredSessions.reduce((sum, session) => sum + secondsOf(session) / 60, 0)
  const prayCredited = creditedMinutes(filteredSessions, dailyPrayTarget)
  const conferences = visibleEvents
    .map((key) => conferenceProgress({ eventTargets, eventKey: key, prayerRole, sessions }))
  const conference = conferences.find((entry) => entry.key === user?.event) || conferences[0] || null

  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  const monthFasts = fasts.filter(
    (entry) =>
      new Date(entry.date) >= monthStart && (!filterKey || tagsOf(entry).includes(filterKey)),
  )
  let fastLogged = 0
  let fastTarget = 0
  const fastingRows = visibleEvents.map((key) => {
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
      done,
      target: totalChapters,
    },
    {
      name: 'Books',
      detail: `${completed}/${eligibleBooks.length} books completed`,
      pct: pct(completed, eligibleBooks.length),
      done: completed,
      target: eligibleBooks.length,
    },
    {
      name: 'Messages',
      detail: `${msgLogged}/${msgTarget} logged`,
      pct: pct(msgLogged, msgTarget),
      done: msgLogged,
      target: msgTarget,
      rows: messageRows,
    },
    {
      name: 'Soul Winning',
      detail: `${soulLogged}/${soulTarget} souls`,
      pct: pct(soulLogged, soulTarget),
      done: soulLogged,
      target: soulTarget,
      rows: soulRows,
    },
    {
      name: 'Prayer',
      detail: `${Math.round(prayLogged / 60)}h prayed · ${Math.round(prayCredited / 60)}h counted / ${Math.round(prayTarget / 60)}h · ${dailyPrayTarget} min/day ${prayerRole === 'leaders' ? 'leader' : 'member'} target`,
      pct: pct(prayCredited, prayTarget),
      done: Math.round(prayCredited),
      target: Math.round(prayTarget),
      dailyTarget: dailyPrayTarget,
    },
    {
      name: 'Fasting',
      detail: `${fastLogged}/${fastTarget} fasts this month`,
      pct: pct(fastLogged, fastTarget),
      done: fastLogged,
      target: fastTarget,
      rows: fastingRows,
    },
  ]

  for (const category of categories) {
    category.percent = targetPercent(category.done, category.target)
  }
  const scored = categories.filter((category) => category.percent !== null)
  const overall = scored.length
    ? Math.round(scored.reduce((sum, category) => sum + category.percent, 0) / scored.length)
    : null

  // --- Dashboard assignments for the selected conference/period ---
  const selectedKey = filterKey && EVENT_KEYS.includes(filterKey) ? filterKey : 'general'
  const selectedConference = conferences.find((entry) => entry.key === selectedKey) || null
  const periodStart = parseDateBoundary(selectedConference?.startDate)
  const periodEnd = parseDateBoundary(selectedConference?.endDate, true)
  const inPeriod = (entry) => {
    if (!periodStart && !periodEnd) return true
    const date = new Date(entry.date)
    if (Number.isNaN(date.getTime())) return false
    if (periodStart && date < periodStart) return false
    if (periodEnd && date > periodEnd) return false
    return true
  }
  const taggedInPeriod = (entries) => entries.filter(
    (entry) => tagsOf(entry).includes(selectedKey) && inPeriod(entry),
  )
  const lastAt = (entries) => {
    const times = entries.map((e) => new Date(e.date).getTime()).filter(Number.isFinite)
    return times.length ? new Date(Math.max(...times)).toISOString() : null
  }
  const assignment = ({ key, label, path, logged, target, unit, lastLoggedAt = null }) => ({
    key,
    label,
    path,
    logged,
    target: target || 0,
    unit,
    percent: targetPercent(logged, target),
    statusText: logged > 0
      ? (target > 0 ? `${logged}/${target} ${unit}` : `${logged} ${unit} logged`)
      : 'Not logged',
    lastLoggedAt,
  })
  const isLeader = ['leader', 'overseer', 'admin'].includes(user?.role)
  const commentaryEntries = messages.filter(inPeriod)
  const soulEntries = taggedInPeriod(souls)
  const fastingEntries = periodStart || periodEnd ? taggedInPeriod(fasts) : monthFasts
  const assignments = [
    assignment({
      key: 'prayers', label: 'Prayers', path: '/prayer-fasting',
      logged: selectedConference?.logged || 0,
      target: selectedConference?.target || 0,
      unit: 'minutes',
      lastLoggedAt: lastAt(sessions.filter(inPeriod)),
    }),
    assignment({
      key: 'bible-reading', label: 'Bible Reading', path: '/bible-study',
      logged: done, target: totalChapters, unit: 'chapters',
      lastLoggedAt: bibleDoc?.updatedAt ? new Date(bibleDoc.updatedAt).toISOString() : null,
    }),
    ...(isLeader ? [assignment({
      key: 'commentary', label: 'Commentary (leaders)', path: '/commentaries',
      logged: commentaryEntries.length,
      target: benchmarks?.[selectedKey] || 0,
      unit: 'messages',
      lastLoggedAt: lastAt(commentaryEntries),
    })] : []),
    assignment({
      key: 'soul-winning', label: 'Soul Winning', path: '/soul-winning',
      logged: soulEntries.length,
      target: soulTargets?.[selectedKey] || 0,
      unit: 'souls',
      lastLoggedAt: lastAt(soulEntries),
    }),
    assignment({
      key: 'fasting', label: 'Fasting', path: '/prayer-fasting',
      logged: fastingEntries.length,
      target: fastingTargets?.[selectedKey] || 0,
      unit: 'days',
      lastLoggedAt: lastAt(fastingEntries),
    }),
    assignment({
      key: 'book-reading', label: 'Book Reading', path: '/books',
      logged: completed, target: eligibleBooks.length, unit: 'books',
      lastLoggedAt: bookDocs.length
        ? new Date(Math.max(...bookDocs.map((d) => Number(d.lastRead) || 0))).toISOString()
        : null,
    }),
  ]

  return {
    categories,
    conference,
    conferences,
    // Hero ring: aggregate of visible conferences with a configured target.
    heroPercent: aggregatePercent(conferences),
    assignments,
    selectedConference: selectedKey,
    overall,
    grade: overall === null ? 'No target set' : grade(overall),
    date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    generatedAt: new Date().toISOString(),
  }
}
