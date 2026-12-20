import { Challenge } from '../schema/Challenge.js'
import { BibleProgress } from '../schema/BibleProgress.js'
import { BookProgress } from '../schema/BookProgress.js'
import { Message } from '../schema/Message.js'
import { PrayerSession } from '../schema/PrayerSession.js'
import { FastingEntry } from '../schema/FastingEntry.js'
import { computeReport } from './report.js'
import { badRequest } from './errors.js'

// Soul Winning is intentionally excluded — challenges focus on the other assignments.
const CATEGORY_META = {
  bibleStudy: { label: 'Bible Study', path: '/bible-study', icon: 'book', unit: 'chapter' },
  books: { label: 'HOREMOW Books', path: '/books', icon: 'lib', unit: 'session' },
  messages: { label: 'Messages', path: '/messages', icon: 'phones', unit: 'message' },
  prayer: { label: 'Prayer', path: '/prayer-fasting', icon: 'clock', unit: 'minute' },
  fasting: { label: 'Fasting', path: '/prayer-fasting', icon: 'flame', unit: 'fast' },
}

const REPORT_NAME_TO_KEY = {
  'Bible Study': 'bibleStudy',
  Books: 'books',
  Messages: 'messages',
  Prayer: 'prayer',
  Fasting: 'fasting',
}

const dayKey = (date = new Date()) => date.toISOString().slice(0, 10)

function startOfToday() {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  return date
}

function currentWeek() {
  const now = new Date()
  const day = now.getUTCDay() || 7 // Monday = 1 ... Sunday = 7
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day + 1))
  const sunday = new Date(monday)
  sunday.setUTCDate(sunday.getUTCDate() + 6)
  const fmt = (d) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  return { period: `week-${dayKey(monday)}`, start: monday, end: sunday, label: `${fmt(monday)} – ${fmt(sunday)}` }
}

function dailyDefinition(category) {
  switch (category.key) {
    case 'bibleStudy':
      return {
        title: 'Daily Bible Reading',
        description: 'Read at least 1 chapter of the Bible today.',
        targetValue: 1,
        unit: 'chapter',
      }
    case 'books':
      return {
        title: 'Daily Book Reading',
        description: 'Spend time in your current book today.',
        targetValue: 1,
        unit: 'session',
      }
    case 'messages':
      return {
        title: 'Daily Message',
        description: 'Listen to and log 1 message today.',
        targetValue: 1,
        unit: 'message',
      }
    case 'prayer': {
      const minutes = Math.max(1, Math.round(category.dailyTarget || 15))
      return {
        title: 'Daily Prayer',
        description: `Pray for ${minutes} minutes today.`,
        targetValue: minutes,
        unit: 'minute',
      }
    }
    case 'fasting':
      return {
        title: 'Daily Fasting',
        description: "Keep today's fast and log it under Prayer & Fasting.",
        targetValue: 1,
        unit: 'fast',
      }
    default:
      return { title: 'Daily Challenge', description: '', targetValue: 1, unit: 'session' }
  }
}

function weeklyDefinition(category) {
  const targetPct = Math.min(100, category.pct + 12)
  const description =
    category.pct >= 95
      ? `Keep your ${category.label} momentum going through Sunday.`
      : `Raise your ${category.label} progress from ${category.pct}% to ${targetPct}% by Sunday.`
  return { title: `Weekly ${category.label} Push`, description, startPct: category.pct, targetPct }
}

function toCategory(entry) {
  const key = REPORT_NAME_TO_KEY[entry.name]
  if (!key) return null
  return {
    key,
    ...CATEGORY_META[key],
    pct: entry.pct || 0,
    done: entry.done || 0,
    target: entry.target || 0,
    dailyTarget: entry.dailyTarget || 0,
  }
}

async function rankedCategories(userId, filterKey) {
  const report = await computeReport(userId, filterKey)
  return report.categories.map(toCategory).filter(Boolean).sort((a, b) => a.pct - b.pct)
}

// Measures how much of today's daily challenge the user has already done,
// based on real activity logged since UTC midnight.
async function measureDailyProgress(userId, categoryKey, todayStart, tomorrowStart) {
  switch (categoryKey) {
    case 'bibleStudy': {
      // Chapter entries carry no timestamps; a same-day progress update is the
      // closest signal that the user engaged with Bible study today.
      const doc = await BibleProgress.findOne({ user: userId }).select('updatedAt').lean()
      return doc && doc.updatedAt >= todayStart ? 1 : 0
    }
    case 'books':
      return BookProgress.countDocuments({ user: userId, lastRead: { $gte: todayStart } })
    case 'messages':
      return Message.countDocuments({ user: userId, date: { $gte: todayStart, $lt: tomorrowStart } })
    case 'prayer': {
      const sessions = await PrayerSession.find({ user: userId, date: { $gte: todayStart, $lt: tomorrowStart } })
        .select('seconds minutes')
        .lean()
      const seconds = sessions.reduce((sum, s) => sum + (Number.isFinite(s.seconds) ? s.seconds : (s.minutes || 0) * 60), 0)
      return Math.floor(seconds / 60)
    }
    case 'fasting':
      return FastingEntry.countDocuments({ user: userId, date: { $gte: todayStart, $lt: tomorrowStart } })
    default:
      return 0
  }
}

function serialize(doc, live = {}) {
  return {
    kind: doc.kind,
    period: doc.period,
    category: doc.category,
    label: doc.label,
    icon: doc.icon,
    path: doc.path,
    title: doc.title,
    description: doc.description,
    unit: doc.unit,
    targetValue: doc.targetValue || 0,
    progress: live.progress ?? 0,
    done: Boolean(live.done),
    doneDates: doc.doneDates || [],
    completedAt: doc.completedAt || null,
    startPct: doc.startPct || 0,
    targetPct: doc.targetPct || 0,
    pct: live.pct ?? doc.startPct ?? 0,
  }
}

async function ensurePeriodDocs(userId, ranked, today, week) {
  const dailyCat = ranked[0]
  const weeklyCat = ranked[1] && ranked[1].key !== dailyCat?.key ? ranked[1] : dailyCat || ranked[0]
  const dailyDef = dailyDefinition(dailyCat || { key: 'bibleStudy' })
  const weeklyDef = weeklyDefinition(weeklyCat || { label: 'Assignments', pct: 0 })

  const base = {
    user: userId,
    label: '',
    icon: '',
    path: '',
    description: '',
    unit: '',
    targetValue: 0,
    startPct: 0,
    targetPct: 0,
  }

  const [dailyDoc, weeklyDoc] = await Promise.all([
    Challenge.findOneAndUpdate(
      { user: userId, kind: 'daily', period: today },
      {
        $setOnInsert: {
          ...base,
          kind: 'daily',
          period: today,
          category: dailyCat?.key || 'bibleStudy',
          label: dailyCat?.label || 'Bible Study',
          icon: dailyCat?.icon || 'book',
          path: dailyCat?.path || '/bible-study',
          ...dailyDef,
        },
      },
      { upsert: true, new: true },
    ),
    Challenge.findOneAndUpdate(
      { user: userId, kind: 'weekly', period: week.period },
      {
        $setOnInsert: {
          ...base,
          kind: 'weekly',
          period: week.period,
          category: weeklyCat?.key || 'bibleStudy',
          label: weeklyCat?.label || 'Bible Study',
          icon: weeklyCat?.icon || 'book',
          path: weeklyCat?.path || '/bible-study',
          ...weeklyDef,
        },
      },
      { upsert: true, new: true },
    ),
  ])

  return { dailyDoc, weeklyDoc, dailyCat, weeklyCat }
}

async function streakAndRecent(userId, today) {
  const docs = await Challenge.find({ user: userId, kind: 'daily' })
    .select('period doneDates')
    .sort({ period: -1 })
    .limit(120)
    .lean()

  const doneSet = new Set()
  for (const doc of docs) for (const date of doc.doneDates || []) doneSet.add(date)

  let streak = 0
  const cursor = startOfToday()
  while (streak < 400 && doneSet.has(dayKey(cursor))) {
    streak += 1
    cursor.setUTCDate(cursor.getUTCDate() - 1)
  }

  const recentKeys = []
  const recentCursor = startOfToday()
  for (let i = 0; i < 7; i += 1) {
    recentKeys.push(dayKey(recentCursor))
    recentCursor.setUTCDate(recentCursor.getUTCDate() - 1)
  }
  const recentDocs = await Challenge.find({ user: userId, kind: 'daily', period: { $in: recentKeys } })
    .select('period category title doneDates')
    .lean()
  const byPeriod = new Map(recentDocs.map((doc) => [doc.period, doc]))
  const recentDaily = recentKeys.map((period) => {
    const doc = byPeriod.get(period)
    return {
      period,
      done: Boolean(doc?.doneDates?.includes(period)),
      category: doc?.category || null,
      title: doc?.title || null,
    }
  })

  return { streak, recentDaily }
}

export async function getChallengeState(userId, filterKey = null) {
  const today = dayKey()
  const week = currentWeek()
  const ranked = await rankedCategories(userId, filterKey)
  const { dailyDoc, weeklyDoc } = await ensurePeriodDocs(userId, ranked, today, week)

  const todayStart = startOfToday()
  const tomorrowStart = new Date(todayStart)
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1)

  const activity = await measureDailyProgress(userId, dailyDoc.category, todayStart, tomorrowStart)
  const dailyTarget = Math.max(1, dailyDoc.targetValue || 1)
  const dailyDoneByActivity = activity >= dailyTarget
  const dailyDone = dailyDoc.doneDates.includes(today) || dailyDoneByActivity
  if (dailyDone && !dailyDoc.doneDates.includes(today)) {
    dailyDoc.doneDates.push(today)
    if (!dailyDoc.completedAt) dailyDoc.completedAt = new Date()
    await dailyDoc.save()
  }

  const weeklyPct = ranked.find((cat) => cat.key === weeklyDoc.category)?.pct ?? weeklyDoc.startPct
  const weeklyDone = weeklyPct >= (weeklyDoc.targetPct || 100)

  const { streak, recentDaily } = await streakAndRecent(userId, today)

  return {
    daily: serialize(dailyDoc, { progress: Math.min(activity, dailyTarget), done: dailyDone }),
    weekly: serialize(weeklyDoc, { pct: weeklyPct, done: weeklyDone }),
    streak,
    week,
    recentDaily,
    generatedAt: new Date().toISOString(),
  }
}

export async function checkInChallenge(userId, kind, filterKey = null) {
  if (!['daily', 'weekly'].includes(kind)) throw badRequest('kind must be daily or weekly')

  // Ensures today's/this week's docs exist (and auto-completes measurable progress).
  await getChallengeState(userId, filterKey)

  const period = kind === 'daily' ? dayKey() : currentWeek().period
  const doc = await Challenge.findOne({ user: userId, kind, period })
  if (!doc) throw badRequest('Challenge not found')

  const today = dayKey()
  if (!doc.doneDates.includes(today)) {
    doc.doneDates.push(today)
    if (!doc.completedAt) doc.completedAt = new Date()
    await doc.save()
  }

  return getChallengeState(userId, filterKey)
}
