import { EVENT_KEYS } from '../constants/defaults.js'
import { Log } from '../schema/Log.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { Book } from '../schema/Book.js'
import { BookProgress } from '../schema/BookProgress.js'
import { FastingEntry } from '../schema/FastingEntry.js'
import { Message } from '../schema/Message.js'
import { PrayerSession } from '../schema/PrayerSession.js'
import { Soul } from '../schema/Soul.js'
import { User } from '../schema/User.js'
import { getConfig } from './config.js'
import { targetPercent } from './guards.js'
import { overallAssignmentPercent } from './kpi.js'
import { computeTargets2027 } from './targets2027.js'
import { streakFromDates } from './streak.js'
import { randomUUID } from 'node:crypto'
import { env } from './env.js'
import { reportVerificationCode } from './reportVerification.js'

function grade(progress) {
  if (progress >= 90) return 'Excellent'
  if (progress >= 75) return 'Great'
  if (progress >= 50) return 'Good'
  if (progress >= 25) return 'Fair'
  return 'Keep going'
}

export async function computeStreak(userId) {
  // Real activity across every assignment, not only quick-log rows:
  // prayer, messages, fasting, souls, book reading, Bible reading, logs.
  const [logs, sessions, messages, fasts, souls, bookDocs, bibleDoc] = await Promise.all([
    Log.find({ user: userId }).select('loggedAt').lean(),
    PrayerSession.find({ user: userId }).select('date').lean(),
    Message.find({ user: userId }).select('date').lean(),
    FastingEntry.find({ user: userId }).select('date').lean(),
    Soul.find({ user: userId }).select('date').lean(),
    BookProgress.find({ user: userId }).select('lastRead highlights updatedAt percent').lean(),
    BibleProgress.findOne({ user: userId }).select('recent updatedAt entries commentaryEntries').lean(),
  ])
  const dates = [
    ...logs.map((d) => d.loggedAt),
    ...sessions.map((d) => d.date),
    ...messages.map((d) => d.date),
    ...fasts.map((d) => d.date),
    ...souls.map((d) => d.date),
    ...bookDocs.flatMap((d) => [
      d.percent > 0 ? d.lastRead : null,
      ...(d.highlights || []).map((h) => h.createdAt),
    ]),
    ...(bibleDoc?.recent || []).map((r) => r.at),
    ...(bibleDoc?.entries?.length || bibleDoc?.commentaryEntries?.length
      ? [bibleDoc.updatedAt]
      : []),
  ].filter(Boolean)
  return streakFromDates(dates)
}

// 2027 assignment report. Conference KPI, assignments and categories
// all derive from the Admin-editable `targets-2027` config
// (lib/targets2027.js): prayer daily rate x days to each conference,
// fasting/books/messages/Bible/souls milestones met before each
// conference starts. Gender rule: men never receive Women.
export async function computeReport(userId, filterKey = null) {
  const [books, bibleDoc, bookDocs, messages, souls, sessions, fasts, targets2027, user] =
    await Promise.all([
      Book.find().lean(),
      BibleProgress.findOne({ user: userId }).lean(),
      BookProgress.find({ user: userId }).lean(),
      Message.find({ user: userId }).lean(),
      Soul.find({ user: userId }).lean(),
      PrayerSession.find({ user: userId }).lean(),
      FastingEntry.find({ user: userId }).lean(),
      getConfig('targets-2027'),
      User.findById(userId).select('name zone role gender event').lean(),
    ])

  const result = computeTargets2027({
    config: targets2027,
    user,
    sessions,
    messages,
    souls,
    fasts,
    books,
    bookProgress: bookDocs,
    bibleEntries: bibleDoc?.entries || [],
    commentaryEntries: bibleDoc?.commentaryEntries || [],
  })
  const conferences = result.conferences
  const selectedKey =
    filterKey && conferences.some((entry) => entry.key === filterKey) ? filterKey : 'general'
  const selected = conferences.find((entry) => entry.key === selectedKey) || conferences[0] || null
  const general = conferences.find((entry) => entry.key === 'general') || selected
  const componentOf = (conference, key) =>
    conference?.components?.find((entry) => entry.key === key) || { logged: 0, target: 0, percent: null }

  const rowsFor = (componentKey) =>
    conferences.map((conference) => {
      const entry = componentOf(conference, componentKey)
      return {
        key: conference.key,
        label: conference.label,
        logged: entry.logged,
        target: entry.target,
        p: entry.percent ?? 0,
        percent: entry.percent,
      }
    })

  const category = (name, detail, entry, rows) => ({
    name,
    detail,
    pct: entry.percent ?? 0,
    percent: entry.percent,
    done: entry.logged,
    target: entry.target,
    ...(rows ? { rows } : {}),
  })

  const bible = componentOf(general, 'bible')
  const bookEntry = componentOf(general, 'books')
  const messageEntry = componentOf(general, 'messages')
  const soulEntry = componentOf(general, 'souls')
  const prayerEntry = componentOf(general, 'prayers')
  const fastingEntry = componentOf(general, 'fasting')

  const categories = [
    category(
      'Bible Study',
      `${bible.logged}/${bible.target} chapters · ${bible.rangeLabel || ''}${result.isLeader ? ' + commentary' : ''}`,
      bible,
      rowsFor('bible'),
    ),
    category(
      'Books',
      `${bookEntry.logged}/${bookEntry.target} books completed`,
      bookEntry,
      rowsFor('books'),
    ),
    category('Messages', `${messageEntry.logged}/${messageEntry.target} logged`, messageEntry, rowsFor('messages')),
    category('Soul Winning', `${soulEntry.logged}/${soulEntry.target} souls`, soulEntry, rowsFor('souls')),
    {
      ...category(
        'Prayer',
        `${prayerEntry.hoursPrayed}h prayed · ${prayerEntry.hoursLeft}h left / ${prayerEntry.targetHours}h · ${prayerEntry.dailyMinutes} min/day ${result.prayerRole === 'leaders' ? 'leader' : 'member'} target`,
        prayerEntry,
        rowsFor('prayers'),
      ),
      dailyTarget: prayerEntry.dailyMinutes,
    },
    category(
      'Fasting',
      `${fastingEntry.logged}/${fastingEntry.target} fasts before General`,
      fastingEntry,
      rowsFor('fasting'),
    ),
  ]

  // Hero/overall: equal-weighted mean of the six capped 2027
  // components (prayer/fasting/books/messages/Bible/souls) for the
  // General full-period milestones — see lib/kpi.js. Not an average
  // of conference percents, and independent of the selected filter.
  const overall = overallAssignmentPercent(general?.components)

  const lastAt = (entries) => {
    const times = entries.map((e) => new Date(e.date).getTime()).filter(Number.isFinite)
    return times.length ? new Date(Math.max(...times)).toISOString() : null
  }
  // Dashboard rows are a percentage summary only: "Not logged" until
  // something is logged, then the capped percent. Counts/targets stay
  // in logged/target/remaining for the detail pages, which show them.
  const simpleStatus = (entry) => {
    if (!entry.logged) return 'Not logged'
    const percent = targetPercent(entry.logged, entry.target)
    return percent === null ? 'Logged' : `${percent}%`
  }
  const assignment = ({ key, label, path, entry, unit, lastLoggedAt = null }) => ({
    key,
    label,
    path,
    logged: entry.logged,
    target: entry.target,
    remaining: Math.max(0, entry.target - entry.logged),
    unit,
    percent: targetPercent(entry.logged, entry.target),
    statusText: simpleStatus(entry),
    lastLoggedAt,
  })

  const sel = (key) => componentOf(selected, key)
  const prayer = sel('prayers')
  const assignments = [
    assignment({
      key: 'prayers', label: 'Prayer', path: '/prayer-fasting', entry: prayer, unit: 'minutes',
      lastLoggedAt: lastAt(sessions),
    }),
    assignment({
      key: 'fasting', label: 'Fasting', path: '/prayer-fasting', entry: sel('fasting'), unit: 'days',
      lastLoggedAt: lastAt(fasts),
    }),
    assignment({
      key: 'book-reading', label: 'Books', path: '/books', entry: sel('books'), unit: 'books',
      lastLoggedAt: bookDocs.length
        ? new Date(Math.max(...bookDocs.map((d) => Number(d.lastRead) || 0))).toISOString()
        : null,
    }),
    assignment({
      key: 'messages', label: 'Messages', path: '/messages', entry: sel('messages'), unit: 'messages',
      lastLoggedAt: lastAt(messages),
    }),
    assignment({
      key: 'bible-reading', label: 'Bible Reading', path: '/bible-study', entry: sel('bible'),
      unit: 'chapters',
      lastLoggedAt: bibleDoc?.updatedAt ? new Date(bibleDoc.updatedAt).toISOString() : null,
    }),
    ...(result.isLeader && sel('bible').commentary
      ? [{
          key: 'commentary',
          label: 'Commentary (leaders)',
          path: '/bible-study',
          logged: sel('bible').commentary.logged,
          target: sel('bible').commentary.target,
          remaining: sel('bible').commentary.remaining,
          unit: 'chapters',
          percent: sel('bible').commentary.percent,
          statusText: simpleStatus(sel('bible').commentary),
          lastLoggedAt: bibleDoc?.updatedAt ? new Date(bibleDoc.updatedAt).toISOString() : null,
        }]
      : []),
    assignment({
      key: 'soul-winning', label: 'Soul Winning', path: '/soul-winning', entry: sel('souls'),
      unit: 'souls',
      lastLoggedAt: lastAt(souls),
    }),
  ]

  // Identity + tamper-evident sheet marks: every report payload gets
  // a unique report ID and server-signed verification codes (one per
  // conference sheet, one for the all-conferences sheet) bound to the
  // member's name, zone and the exact numbers printed.
  const generatedAtDate = new Date()
  const generatedAt = generatedAtDate.toISOString()
  const reportId = `HOR-${generatedAt.slice(0, 10).replace(/-/g, '')}-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`
  const identity = { name: user?.name || '', zone: user?.zone || '' }
  const sign = (scope, signedConferences) =>
    reportVerificationCode(
      { reportId, generatedAt, user: identity, scope, conferences: signedConferences },
      env.jwtSecret,
    )
  const verification = {
    all: sign('all', conferences),
    byConference: Object.fromEntries(
      conferences.map((conference) => [conference.key, sign(conference.key, [conference])]),
    ),
  }

  return {
    user: identity,
    reportId,
    verification,
    confidential: true,
    categories,
    conference: selected,
    conferences,
    heroPercent: overall,
    assignments,
    selectedConference: selectedKey,
    // 2027 config summary for clients (daily rate, audio note, lists).
    assignment2027: result.summary,
    overall,
    grade: overall === null ? 'No target set' : grade(overall),
    date: generatedAtDate.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    generatedAt,
  }
}

export { EVENT_KEYS }

