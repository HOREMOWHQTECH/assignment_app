// Pure HOREMOW 2027 assignment-target engine. No DB / env access, so
// it is unit-testable in isolation. Config comes from the Admin-edited
// `targets-2027` Setting merged over constants/targets2027.js defaults.
//
// Rules (docs/TARGETS_2027.md):
// - Targets derive from periodStart (2027-01-01): prayer target =
//   daily rate x days from periodStart through the day before each
//   conference start, inclusive; fasting/souls derive over the same
//   span. Counting logged entries is different: what a user has
//   actually logged counts toward every applicable conference it
//   precedes — including entries logged before periodStart (early
//   starters in Dec 2026 must see their 2 messages as 2/100, not
//   0/100). Only future entries and entries on/after a conference
//   start do not count toward that conference.
// - Arrears are allowed (past days may be logged late) but never
//   advance: future-dated prayer is rejected server-side
//   (prayerDateProblem) and future entries never count here.
// - Extra prayer on one day is recorded but not banked over the daily
//   rate (credited minutes cap per day), so missed days stay arrears.
// - Fasting derives from fastingPerMonth: full calendar months in the
//   period x rate + the partial final month pro-rated and rounded.
// - Souls derive from soulsPerYear / soulPeriodMonths: one soul falls
//   due per completed soulPeriodMonths block from periodStart.
// - Books/Bible progress carries no per-item completion date in the
//   schema, so current completed progress counts as-is.

import { BIBLE_BOOKS } from '../constants/bible-books.js'
import { TARGETS_2027_DEFAULTS } from '../constants/targets2027.js'
import { mergeConfig, targetPercent, visibleConferenceKeys } from './guards.js'
import { overallAssignmentPercent } from './kpi.js'

export const CONFERENCE_ORDER_2027 = ['women', 'ministries', 'youth', 'general']
export const CONFERENCE_LABELS_2027 = {
  women: 'Women',
  ministries: 'Ministers',
  youth: 'Youth',
  general: 'General',
}

const DAY_MS = 24 * 60 * 60 * 1000
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

export function parseDay(value) {
  const text = String(value || '').trim().slice(0, 10)
  if (!DATE_ONLY.test(text)) return null
  const date = new Date(`${text}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text
    ? null
    : date
}

export function resolveTargets2027(stored) {
  return mergeConfig(TARGETS_2027_DEFAULTS, stored && typeof stored === 'object' ? stored : {})
}

// Days from periodStart through the day before conferenceStart,
// inclusive == (conferenceStart - periodStart) in whole days.
export function prayerDays(periodStart, conferenceStart) {
  const from = parseDay(periodStart)
  const to = parseDay(conferenceStart)
  if (!from || !to) return 0
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / DAY_MS))
}

export function prayerTargetMinutes(config, conferenceKey, prayerRole) {
  const conference = config.conferences?.[conferenceKey] || {}
  const daily = Math.max(0, Number(config.prayerDailyMinutes?.[prayerRole]) || 0)
  const days = prayerDays(config.periodStart, conference.startDate)
  return { days, dailyMinutes: daily, targetMinutes: days * daily }
}

// fastingPerMonth over [periodStart, conferenceStart): each full
// calendar month counts the full rate; a trailing partial month is
// pro-rated by days-in-month and rounded to the nearest day.
export function derivedFastingTarget(config, conferenceKey) {
  const conference = config.conferences?.[conferenceKey] || {}
  if (conference.fasting !== null && conference.fasting !== undefined) {
    return Math.max(0, Math.round(Number(conference.fasting) || 0))
  }
  const rate = Math.max(0, Number(config.fastingPerMonth) || 0)
  const from = parseDay(config.periodStart)
  const to = parseDay(conference.startDate)
  if (!from || !to || to <= from || rate === 0) return 0
  let total = 0
  const cursor = new Date(from.getTime())
  while (cursor < to) {
    const monthStart = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), 1))
    const nextMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
    const segmentStart = cursor > monthStart ? cursor : monthStart
    const segmentEnd = to < nextMonth ? to : nextMonth
    const daysInMonth = Math.round((nextMonth - monthStart) / DAY_MS)
    const segmentDays = Math.round((segmentEnd - segmentStart) / DAY_MS)
    total += segmentDays >= daysInMonth ? rate : Math.round((rate * segmentDays) / daysInMonth)
    cursor.setTime(nextMonth.getTime())
  }
  return total
}

// One soul due per completed soulPeriodMonths block from periodStart
// (default: 1 by 30 Jun 2027, 2 by 31 Dec 2027), capped at soulsPerYear.
export function derivedSoulTarget(config, conferenceKey) {
  const conference = config.conferences?.[conferenceKey] || {}
  if (conference.souls !== null && conference.souls !== undefined) {
    return Math.max(0, Math.round(Number(conference.souls) || 0))
  }
  const perYear = Math.max(0, Number(config.soulsPerYear) || 0)
  const blockMonths = Math.max(1, Number(config.soulPeriodMonths) || 6)
  const from = parseDay(config.periodStart)
  const to = parseDay(conference.startDate)
  if (!from || !to || to <= from) return 0
  let blocks = 0
  const cursor = new Date(from.getTime())
  for (;;) {
    const next = new Date(cursor.getTime())
    next.setUTCMonth(next.getUTCMonth() + blockMonths)
    if (next > to) break
    blocks += 1
    cursor.setTime(next.getTime())
  }
  return Math.min(perYear, blocks)
}

export function bibleRange(fromName, toName) {
  const from = BIBLE_BOOKS.findIndex(
    (book) => book.name.toLowerCase() === String(fromName || '').trim().toLowerCase(),
  )
  const to = BIBLE_BOOKS.findIndex(
    (book) => book.name.toLowerCase() === String(toName || '').trim().toLowerCase(),
  )
  if (from < 0 || to < from) return { books: [], chapters: 0 }
  const books = BIBLE_BOOKS.slice(from, to + 1)
  return { books, chapters: books.reduce((sum, book) => sum + book.chapters, 0) }
}

export function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/…/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    // A trailing "Except…" clause is part of the assignment list's
    // shorthand, not of the library title.
    .replace(/ except$/, '')
}

// A required title matches a library book when the normalized titles
// are equal, or one is a substantial word-boundary prefix of the
// other (library titles may carry a subtitle, or drop a trailing
// clause). Loose substring matching is NOT used: a short library
// title like "Faith" or "Evangelism" must never satisfy a long
// required title that merely contains that word.
export function titleMatches(requiredTitle, libraryTitle) {
  const required = normalizeTitle(requiredTitle)
  const library = normalizeTitle(libraryTitle)
  if (!required || !library) return false
  if (required === library) return true
  const [shorter, longer] =
    required.length <= library.length ? [required, library] : [library, required]
  return (
    shorter.length >= 20 &&
    shorter.length / longer.length >= 0.6 &&
    longer.startsWith(`${shorter} `)
  )
}

// Required titles actually completed, matched one-to-one: each
// completed library book satisfies at most one required title and
// each required title counts once, however many duplicate library
// copies or near-identical titles exist. Exact matches win first.
export function matchedRequiredTitles(requiredTitles, completedBooks) {
  const required = [...new Set((requiredTitles || []).filter(Boolean))]
  const candidates = []
  required.forEach((title, requiredIndex) => {
    ;(completedBooks || []).forEach((book, bookIndex) => {
      if (!titleMatches(title, book?.title)) return
      const exact = normalizeTitle(title) === normalizeTitle(book?.title)
      candidates.push({ requiredIndex, bookIndex, exact, length: normalizeTitle(book?.title).length })
    })
  })
  candidates.sort(
    (a, b) => Number(b.exact) - Number(a.exact) || b.length - a.length,
  )
  const usedRequired = new Set()
  const usedBooks = new Set()
  for (const candidate of candidates) {
    if (usedRequired.has(candidate.requiredIndex) || usedBooks.has(candidate.bookIndex)) continue
    usedRequired.add(candidate.requiredIndex)
    usedBooks.add(candidate.bookIndex)
  }
  return required.filter((_, index) => usedRequired.has(index))
}

// Youth audience is the existing user.event === 'youth' marker; every
// other user follows the adults list. Leaders/overseers/admins pray at
// the leaders rate.
export function audienceOf(user) {
  return user?.event === 'youth' ? 'youth' : 'adults'
}

export function prayerRoleOf(user) {
  return ['leader', 'overseer', 'admin'].includes(user?.role) ? 'leaders' : 'members'
}

// Future-dated prayer is never accepted (arrears yes, advance no).
// Returns an error message, or '' when the date is acceptable.
export function prayerDateProblem(value, now = new Date()) {
  if (value === undefined || value === null || value === '') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Enter a valid prayer date'
  if (date.getTime() > now.getTime()) {
    return 'Prayer cannot be logged in advance — log it after you have prayed. Past days (arrears) are welcome.'
  }
  return ''
}

function entryTime(entry) {
  const time = new Date(entry?.date ?? entry?.createdAt).getTime()
  return Number.isFinite(time) ? time : null
}

function sessionMinutes(entry) {
  if (Number.isFinite(entry?.seconds)) return entry.seconds / 60
  return Number(entry?.minutes) || 0
}

// Credited prayer: per-day cap at the daily rate. Logged sessions
// count whenever they were prayed (before periodStart included);
// only future sessions and sessions on/after the conference start
// are excluded for that conference.
function creditedPrayerMinutes(sessions, dailyMinutes, toMs) {
  const perDay = new Map()
  let raw = 0
  for (const entry of sessions || []) {
    const time = entryTime(entry)
    if (time === null || time >= toMs) continue
    const minutes = sessionMinutes(entry)
    raw += minutes
    const day = new Date(time).toISOString().slice(0, 10)
    perDay.set(day, (perDay.get(day) || 0) + minutes)
  }
  let credited = 0
  for (const minutes of perDay.values()) {
    credited += dailyMinutes > 0 ? Math.min(minutes, dailyMinutes) : minutes
  }
  return { rawMinutes: raw, creditedMinutes: credited }
}

// Logged entries count toward a conference when they precede its
// start (and are not future-dated, via toMs). There is deliberately
// no lower bound: logging before periodStart still counts.
function countLoggedBefore(entries, toMs) {
  return (entries || []).filter((entry) => {
    const time = entryTime(entry)
    return time !== null && time < toMs
  }).length
}

function component(key, label, logged, target, unit, extra = {}) {
  const safeTarget = Math.max(0, Math.round(Number(target) || 0))
  const safeLogged = Math.max(0, Math.round(Number(logged) || 0))
  return {
    key,
    label,
    logged: safeLogged,
    target: safeTarget,
    remaining: Math.max(0, safeTarget - safeLogged),
    percent: targetPercent(safeLogged, safeTarget),
    unit,
    ...extra,
  }
}

const round1 = (value) => Math.round(value * 10) / 10

// Full per-conference KPI for one user. Gender rule: a man (and any
// non-female non-admin) never receives the Women conference; a woman
// does. Admins see all four (they manage everyone).
export function computeTargets2027({
  config: storedConfig,
  user,
  sessions = [],
  messages = [],
  souls = [],
  fasts = [],
  books = [],
  bookProgress = [],
  bibleEntries = [],
  commentaryEntries = [],
  now = new Date(),
} = {}) {
  const config = resolveTargets2027(storedConfig)
  const audience = audienceOf(user)
  const prayerRole = prayerRoleOf(user)
  const isLeader = prayerRole === 'leaders'
  const visible = visibleConferenceKeys(user)
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()

  // Distinct required titles (an Admin list with a duplicated title
  // must not raise the adult-9 / youth-10 target).
  const seenRequired = new Set()
  const requiredTitles = (config.books?.[audience] || []).filter((title) => {
    const key = normalizeTitle(title)
    if (!key || seenRequired.has(key)) return false
    seenRequired.add(key)
    return true
  })
  const completedIds = new Set(
    (bookProgress || []).filter((doc) => doc.completed).map((doc) => doc.bookId),
  )
  const completedBooks = (books || []).filter((book) => completedIds.has(book.id))
  const completedRequired = matchedRequiredTitles(requiredTitles, completedBooks)
  const requiredBeforeWomen = (config.books?.requiredBeforeWomen || []).filter((title) =>
    requiredTitles.some((own) => titleMatches(own, title)),
  )

  const doneByBook = (entries) => {
    const map = new Map()
    for (const entry of entries || []) {
      if (entry.status !== 'done') continue
      if (!map.has(entry.book)) map.set(entry.book, new Set())
      map.get(entry.book).add(entry.chapter)
    }
    return map
  }
  const bibleDone = doneByBook(bibleEntries)
  // Leaders' commentary is its OWN progress over the same range,
  // never mirrored from Bible chapters.
  const commentaryDone = doneByBook(commentaryEntries)

  const conferences = CONFERENCE_ORDER_2027.filter((key) => visible.includes(key)).map((key) => {
    const conference = config.conferences?.[key] || {}
    const start = parseDay(conference.startDate)
    const end = parseDay(conference.endDate)
    // Met before the conference starts; future entries never count.
    const toMs = Math.min(start ? start.getTime() : nowMs, nowMs + 1)

    const { days, dailyMinutes, targetMinutes } = prayerTargetMinutes(config, key, prayerRole)
    const prayer = creditedPrayerMinutes(sessions, dailyMinutes, toMs)
    const hoursPrayed = round1(prayer.creditedMinutes / 60)
    const targetHours = round1(targetMinutes / 60)

    const bookTarget =
      conference.books === null || conference.books === undefined
        ? requiredTitles.length
        : Math.max(0, Math.round(Number(conference.books) || 0))
    const missingRequired =
      key === 'women'
        ? requiredBeforeWomen.filter(
            (title) => !completedRequired.some((done) => titleMatches(title, done)),
          )
        : requiredTitles.filter((title) => !completedRequired.includes(title))
    // Women milestone is "3 books INCLUDING the required-before-Women
    // titles": completing any 3 other required books is not 3/3.
    // Credit only progress that can still reach the milestone, so
    // logged/remaining/percent (and the conference + overall %)
    // stay honest until those titles are done. Other conferences
    // credit every completed required book toward their milestone.
    const booksLogged =
      key === 'women'
        ? Math.min(
            completedRequired.length,
            Math.max(0, bookTarget - missingRequired.length),
          )
        : completedRequired.length

    const range = bibleRange(conference.bibleFrom, conference.bibleTo)
    const loggedInRange = (doneMap) =>
      range.books.reduce(
        (sum, book) => sum + Math.min(book.chapters, doneMap.get(book.name)?.size || 0),
        0,
      )
    const bibleLogged = loggedInRange(bibleDone)
    const commentaryLogged = loggedInRange(commentaryDone)
    const rangeBooks = (doneMap) =>
      range.books.map((book) => {
        const done = Math.min(book.chapters, doneMap.get(book.name)?.size || 0)
        return {
          name: book.name,
          chapters: book.chapters,
          done,
          remaining: Math.max(0, book.chapters - done),
          percent: targetPercent(done, book.chapters) ?? 0,
          complete: done >= book.chapters,
        }
      })

    const soulLogged = countLoggedBefore(souls, toMs)
    const abiding = (souls || []).filter((soul) => {
      const time = entryTime(soul)
      return soul.tag === 'standing' && time !== null && time < toMs
    }).length

    const components = [
      component('prayers', 'Prayer', prayer.creditedMinutes, targetMinutes, 'minutes', {
        role: prayerRole,
        dailyMinutes,
        days,
        hoursPrayed,
        rawHoursPrayed: round1(prayer.rawMinutes / 60),
        targetHours,
        hoursLeft: round1(Math.max(0, targetMinutes - prayer.creditedMinutes) / 60),
      }),
      component('fasting', 'Fasting', countLoggedBefore(fasts, toMs),
        derivedFastingTarget(config, key), 'days'),
      component('books', 'Books', booksLogged, bookTarget, 'books', {
        completedRequired: completedRequired.length,
        audience,
        listTotal: requiredTitles.length,
        requiredTitles: key === 'women' ? requiredBeforeWomen : requiredTitles,
        missingRequired,
        audioNote: config.audio?.note || '',
        listenRepeats: config.audio?.listenRepeats ?? 3,
      }),
      component('messages', 'Messages', countLoggedBefore(messages, toMs),
        conference.messages, 'messages'),
      component('bible', 'Bible', bibleLogged, range.chapters, 'chapters', {
        from: conference.bibleFrom || '',
        to: conference.bibleTo || '',
        rangeLabel: `${conference.bibleFrom || ''}–${conference.bibleTo || ''}`,
        commentaryForLeaders: Boolean(config.commentaryForLeaders) && isLeader,
        commentaryNote: isLeader ? config.commentaryNote || '' : '',
        books: rangeBooks(bibleDone),
        commentary:
          Boolean(config.commentaryForLeaders) && isLeader
            ? {
                logged: commentaryLogged,
                target: range.chapters,
                remaining: Math.max(0, range.chapters - commentaryLogged),
                percent: targetPercent(commentaryLogged, range.chapters),
                books: rangeBooks(commentaryDone),
              }
            : null,
        audioNote: config.audio?.note || '',
        listenRepeats: config.audio?.listenRepeats ?? 3,
      }),
      // Leaders' Bible commentary, ticked book-by-book over the same
      // range, is a scored component of its own: completing a
      // commentary book adds to the conference percentage (equal
      // weight, lib/kpi.js). Members never receive this component.
      ...(Boolean(config.commentaryForLeaders) && isLeader
        ? [component('commentary', 'Bible Commentary', commentaryLogged, range.chapters, 'chapters', {
            from: conference.bibleFrom || '',
            to: conference.bibleTo || '',
            rangeLabel: `${conference.bibleFrom || ''}–${conference.bibleTo || ''}`,
            books: rangeBooks(commentaryDone),
          })]
        : []),
      component('souls', 'Soul Winning', soulLogged, derivedSoulTarget(config, key), 'souls', {
        abiding,
      }),
    ]

    // Same equal-weighted formula as the dashboard hero (lib/kpi.js).
    const percent = overallAssignmentPercent(components)
    const prayerComponent = components[0]

    return {
      key,
      label: CONFERENCE_LABELS_2027[key],
      role: prayerRole,
      audience,
      logged: components.reduce((sum, entry) => sum + entry.logged, 0),
      target: components.reduce((sum, entry) => sum + entry.target, 0),
      remaining: components.reduce((sum, entry) => sum + entry.remaining, 0),
      percent,
      completed: percent !== null && percent >= 100,
      components,
      prayer: {
        hoursPrayed: prayerComponent.hoursPrayed,
        rawHoursPrayed: prayerComponent.rawHoursPrayed,
        targetHours: prayerComponent.targetHours,
        hoursLeft: prayerComponent.hoursLeft,
        percent: prayerComponent.percent,
        dailyMinutes,
        days,
      },
      startDate: conference.startDate || '',
      endDate: conference.endDate || '',
      startsInMs: start ? start.getTime() - nowMs : null,
      endsInMs: end ? end.getTime() + DAY_MS - 1 - nowMs : null,
      phase:
        end && nowMs > end.getTime() + DAY_MS - 1
          ? 'ended'
          : start && nowMs < start.getTime()
            ? 'upcoming'
            : 'active',
    }
  })

  return {
    config,
    audience,
    prayerRole,
    isLeader,
    visibleConferences: visible,
    conferences,
    summary: {
      periodStart: config.periodStart,
      dailyMinutes: Math.max(0, Number(config.prayerDailyMinutes?.[prayerRole]) || 0),
      prayerRole,
      audience,
      fastingPerMonth: config.fastingPerMonth,
      soulsPerYear: config.soulsPerYear,
      soulPeriodMonths: config.soulPeriodMonths,
      commentaryForLeaders: Boolean(config.commentaryForLeaders) && isLeader,
      commentaryNote: isLeader ? config.commentaryNote || '' : '',
      audio: config.audio,
      requiredBooks: requiredTitles,
      requiredBeforeWomen,
    },
  }
}
