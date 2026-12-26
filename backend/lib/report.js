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
import { heroPercentFromConferences } from './kpi.js'
import { computeTargets2027 } from './targets2027.js'

function grade(progress) {
  if (progress >= 90) return 'Excellent'
  if (progress >= 75) return 'Great'
  if (progress >= 50) return 'Good'
  if (progress >= 25) return 'Fair'
  return 'Keep going'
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
      User.findById(userId).select('role gender event').lean(),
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

  const scored = categories.filter((entry) => entry.percent !== null)
  const overall = scored.length
    ? Math.round(scored.reduce((sum, entry) => sum + entry.percent, 0) / scored.length)
    : null

  const lastAt = (entries) => {
    const times = entries.map((e) => new Date(e.date).getTime()).filter(Number.isFinite)
    return times.length ? new Date(Math.max(...times)).toISOString() : null
  }
  const assignment = ({ key, label, path, entry, unit, statusText, lastLoggedAt = null }) => ({
    key,
    label,
    path,
    logged: entry.logged,
    target: entry.target,
    remaining: Math.max(0, entry.target - entry.logged),
    unit,
    percent: targetPercent(entry.logged, entry.target),
    statusText:
      statusText ||
      (entry.target > 0
        ? `${entry.logged}/${entry.target} ${unit} · ${Math.max(0, entry.target - entry.logged)} left`
        : `${entry.logged} ${unit} logged`),
    lastLoggedAt,
  })

  const sel = (key) => componentOf(selected, key)
  const prayer = sel('prayers')
  const assignments = [
    assignment({
      key: 'prayers', label: 'Prayer', path: '/prayer-fasting', entry: prayer, unit: 'minutes',
      statusText: `${prayer.hoursPrayed}h prayed · ${prayer.hoursLeft}h left (${prayer.percent ?? '—'}%)`,
      lastLoggedAt: lastAt(sessions),
    }),
    assignment({
      key: 'fasting', label: 'Fasting', path: '/prayer-fasting', entry: sel('fasting'), unit: 'days',
      lastLoggedAt: lastAt(fasts),
    }),
    assignment({
      key: 'book-reading', label: 'Books', path: '/books', entry: sel('books'), unit: 'books',
      statusText: sel('books').missingRequired?.length && selectedKey === 'women'
        ? `${sel('books').logged}/${sel('books').target} books · required: ${sel('books').missingRequired.join('; ')}`
        : undefined,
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
      statusText: `${sel('bible').rangeLabel}: ${sel('bible').logged}/${sel('bible').target} chapters`,
      lastLoggedAt: bibleDoc?.updatedAt ? new Date(bibleDoc.updatedAt).toISOString() : null,
    }),
    ...(result.isLeader
      ? [{
          key: 'commentary',
          label: 'Commentary (leaders)',
          path: '/commentaries',
          logged: sel('bible').logged,
          target: sel('bible').target,
          remaining: Math.max(0, sel('bible').target - sel('bible').logged),
          unit: 'chapters',
          percent: sel('bible').percent,
          statusText: result.summary.commentaryNote,
          lastLoggedAt: null,
        }]
      : []),
    assignment({
      key: 'soul-winning', label: 'Soul Winning', path: '/soul-winning', entry: sel('souls'),
      unit: 'souls',
      lastLoggedAt: lastAt(souls),
    }),
  ]

  return {
    categories,
    conference: selected,
    conferences,
    heroPercent: heroPercentFromConferences(conferences),
    assignments,
    selectedConference: selectedKey,
    // 2027 config summary for clients (daily rate, audio note, lists).
    assignment2027: result.summary,
    overall,
    grade: overall === null ? 'No target set' : grade(overall),
    date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
    generatedAt: new Date().toISOString(),
  }
}

export { EVENT_KEYS }
