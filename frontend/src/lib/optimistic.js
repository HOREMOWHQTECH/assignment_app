// Pure optimistic-KPI shaping: apply a logging delta to cached
// report/dashboard/message-summary shapes so KPI cards, conference %,
// dashboard hero/assignments and goal score move in the same frame as
// the tap — before the server answers. The server response (and the
// invalidate/refetch after success) reconciles to truth; on failure
// the caller restores the snapshot taken before applying.
//
// Counting rule mirrored from the backend (lib/targets2027.js): a
// logged entry counts toward every applicable conference it precedes,
// including entries logged before the 2027 periodStart. Only
// future-dated entries and entries on/after a conference start do not
// count toward that conference.

export const percentOf = (logged, target) =>
  target > 0 ? Math.min(100, Math.round((Math.max(0, logged) / target) * 100)) : null

const round1 = (value) => Math.round(value * 10) / 10

// Does an entry dated `date` count toward a conference starting
// `startDate` (YYYY-MM-DD)? No date = logged now, counts everywhere.
export function countsToward(date, startDate, now = Date.now()) {
  const time = date ? new Date(date).getTime() : now
  if (!Number.isFinite(time) || time > now) return false
  if (!startDate) return true
  const start = new Date(`${String(startDate).slice(0, 10)}T00:00:00.000Z`).getTime()
  return !Number.isFinite(start) || time < start
}

// Delta factory for count entries (messages/fasting/souls): ±amount
// on every conference the entry date precedes.
export const countDelta = (amount, date) => (conference) =>
  countsToward(date, conference.startDate) ? amount : 0

function recomputeConference(conference) {
  const components = conference.components || []
  const scored = components.filter((c) => c.percent !== null && c.percent !== undefined)
  return {
    ...conference,
    logged: components.reduce((sum, c) => sum + (c.logged || 0), 0),
    target: components.reduce((sum, c) => sum + (c.target || 0), 0),
    remaining: components.reduce((sum, c) => sum + (c.remaining || 0), 0),
    // One decimal, matching the backend: 2/100 messages alone moves
    // the conference/dashboard to 0.3%, never a rounded-away 0%.
    percent: scored.length
      ? round1(scored.reduce((sum, c) => sum + c.percent, 0) / scored.length)
      : null,
    completed:
      scored.length > 0 &&
      scored.reduce((sum, c) => sum + c.percent, 0) / scored.length >= 100,
  }
}

// Apply deltaFor(conference, component, conferences) -> number |
// { delta, patch } to one component across conferences. `patch` may
// carry component fields that must move with the delta (prayer hours,
// books completedRequired/missingRequired, bible books[], souls
// abiding) so the optimistic card matches the server shape.
export function applyConferencesDelta(conferences, componentKey, deltaFor) {
  if (!Array.isArray(conferences)) return conferences
  return conferences.map((conference) => {
    const entry = conference.components?.find((c) => c.key === componentKey)
    if (!entry) return conference
    const raw = deltaFor(conference, entry, conferences)
    const delta = typeof raw === 'number' ? raw : raw?.delta || 0
    const patch = typeof raw === 'number' ? null : raw?.patch
    if (!delta && !patch) return conference
    const logged = Math.max(0, (entry.logged || 0) + delta)
    const nextEntry = {
      ...entry,
      ...(patch || {}),
      logged,
      remaining: Math.max(0, (entry.target || 0) - logged),
      percent: percentOf(logged, entry.target || 0),
    }
    const next = {
      ...conference,
      components: conference.components.map((c) => (c.key === componentKey ? nextEntry : c)),
    }
    // Conference-level prayer mirror (dashboard/report shape).
    if (componentKey === 'prayers' && conference.prayer) {
      next.prayer = {
        ...conference.prayer,
        hoursPrayed: nextEntry.hoursPrayed ?? conference.prayer.hoursPrayed,
        rawHoursPrayed: nextEntry.rawHoursPrayed ?? conference.prayer.rawHoursPrayed,
        hoursLeft: nextEntry.hoursLeft ?? conference.prayer.hoursLeft,
        percent: nextEntry.percent,
      }
    }
    return recomputeConference(next)
  })
}

const ASSIGNMENT_KEY = {
  prayers: 'prayers',
  fasting: 'fasting',
  books: 'book-reading',
  messages: 'messages',
  bible: 'bible-reading',
  commentary: 'commentary',
  souls: 'soul-winning',
}
const CATEGORY_NAME = {
  bible: 'Bible Study',
  commentary: 'Bible Commentary',
  books: 'Books',
  messages: 'Messages',
  souls: 'Soul Winning',
  prayers: 'Prayer',
  fasting: 'Fasting',
}

export function overallPercent(conferences) {
  const general =
    conferences?.find((c) => c.key === 'general') || conferences?.[conferences.length - 1]
  const scored = (general?.components || []).filter(
    (c) => c.percent !== null && c.percent !== undefined,
  )
  return scored.length
    ? round1(scored.reduce((sum, c) => sum + Math.min(100, c.percent), 0) / scored.length)
    : null
}

// Report/dashboard-shaped cache: conferences + selected conference +
// assignments + categories + hero/overall/goal all move together.
export function applyReportDelta(data, componentKey, deltaFor) {
  if (!data || typeof data !== 'object') return data
  let next = data
  if (Array.isArray(data.conferences)) {
    const conferences = applyConferencesDelta(data.conferences, componentKey, deltaFor)
    next = { ...next, conferences }
    if (data.conference?.key) {
      next.conference = conferences.find((c) => c.key === data.conference.key) || data.conference
    }
    const hero = overallPercent(conferences)
    if ('heroPercent' in data) next.heroPercent = hero
    if ('overall' in data) next.overall = hero
    if (data.goal && typeof data.goal === 'object') {
      next.goal = {
        ...data.goal,
        percent: hero,
        belowGoal: hero !== null && hero < 50,
        message: hero !== null && hero < 50 ? 'Goal score below 50%' : '',
      }
    }
    // Assignment rows reflect the selected conference (dashboard) —
    // the conference whose key matches the cached selection, else
    // General. Dashboard caches are per-event; assignments in a
    // General cache must not move for a Women-only delta and vice
    // versa, so resolve from data.conference / assignment context:
    // report summary assignments are General-selected.
    const selected =
      conferences.find((c) => c.key === data.conference?.key) ||
      conferences.find((c) => c.key === 'general')
    const selectedEntry = selected?.components?.find((c) => c.key === componentKey)
    if (Array.isArray(data.assignments) && selectedEntry) {
      next.assignments = data.assignments.map((row) => {
        if (row.key !== ASSIGNMENT_KEY[componentKey]) return row
        // Only move the row when this cache's selected conference is
        // the one the row was built from: dashboard caches carry
        // filters.event; report summary has no filters (General).
        const cacheEvent = data.filters?.event || data.filters?.audience || 'general'
        if (selected.key !== cacheEvent) return row
        const percent = percentOf(selectedEntry.logged, selectedEntry.target || 0)
        return {
          ...row,
          logged: selectedEntry.logged,
          remaining: Math.max(0, (selectedEntry.target || 0) - selectedEntry.logged),
          percent,
          statusText: !selectedEntry.logged
            ? 'Not logged'
            : percent === null
              ? 'Logged'
              : `${percent}%`,
          lastLoggedAt: new Date().toISOString(),
        }
      })
    }
    if (Array.isArray(data.categories)) {
      const general = conferences.find((c) => c.key === 'general')
      const generalEntry = general?.components?.find((c) => c.key === componentKey)
      next.categories = data.categories.map((category) => {
        if (category.name !== CATEGORY_NAME[componentKey]) return category
        const rows = Array.isArray(category.rows)
          ? category.rows.map((row) => {
              const conf = conferences.find((c) => c.key === row.key)
              const entry = conf?.components?.find((c) => c.key === componentKey)
              return entry
                ? { ...row, logged: entry.logged, p: entry.percent ?? 0, percent: entry.percent }
                : row
            })
          : category.rows
        return generalEntry
          ? {
              ...category,
              done: generalEntry.logged,
              pct: generalEntry.percent ?? 0,
              percent: generalEntry.percent,
              rows,
            }
          : { ...category, rows }
      })
    }
  }
  if (data.report && typeof data.report === 'object') {
    next = { ...next, report: applyReportDelta(data.report, componentKey, deltaFor) }
  }
  return next
}

// Messages-page summary shape: { totalLogged, conferences[] }.
export function applyMessagesSummaryDelta(summary, amount, date) {
  if (!summary) return summary
  return {
    ...summary,
    totalLogged: Math.max(0, (summary.totalLogged || 0) + amount),
    conferences: (summary.conferences || []).map((row) => {
      if (!countsToward(date, row.startDate)) return row
      const logged = Math.max(0, (row.logged || 0) + amount)
      return {
        ...row,
        logged,
        remaining: Math.max(0, (row.target || 0) - logged),
        percent: percentOf(logged, row.target || 0),
      }
    }),
  }
}

// --- Prayer: credited minutes cap per day at the daily rate. ---
export function creditedMinutes(sessions, dailyMinutes) {
  const perDay = new Map()
  for (const session of sessions || []) {
    const time = new Date(session.date).getTime()
    if (!Number.isFinite(time)) continue
    const minutes = Number.isFinite(session.seconds)
      ? session.seconds / 60
      : Number(session.minutes) || 0
    const day = new Date(time).toISOString().slice(0, 10)
    perDay.set(day, (perDay.get(day) || 0) + minutes)
  }
  let credited = 0
  for (const minutes of perDay.values()) {
    credited += dailyMinutes > 0 ? Math.min(minutes, dailyMinutes) : minutes
  }
  return credited
}

// Delta factory for adding (sign +1) or removing (sign -1) a prayer
// session, given the session list BEFORE the change. Credited delta
// is exact under the per-day cap; raw hours move by the full session.
export function prayerDelta(sessionsBefore, session, sign) {
  const date = session?.date || new Date().toISOString()
  const rawMinutes = Number.isFinite(session?.seconds)
    ? session.seconds / 60
    : Number(session?.minutes) || 0
  return (conference, entry) => {
    if (!countsToward(date, conference.startDate)) return 0
    const daily = Math.max(0, Number(entry.dailyMinutes) || 0)
    const before = creditedMinutes(sessionsBefore, daily)
    const after =
      sign > 0
        ? creditedMinutes([...(sessionsBefore || []), session], daily)
        : creditedMinutes(
            (sessionsBefore || []).filter((s) => String(s.id) !== String(session?.id)),
            daily,
          )
    const delta = Math.round(after - before)
    const logged = Math.max(0, (entry.logged || 0) + delta)
    return {
      delta,
      patch: {
        hoursPrayed: round1(logged / 60),
        rawHoursPrayed: round1(Math.max(0, (entry.rawHoursPrayed || 0) + (sign * rawMinutes) / 60)),
        hoursLeft: round1(Math.max(0, ((entry.target || 0) - logged) / 60)),
      },
    }
  }
}

// --- Books: required-title matching (mirrors backend titleMatches). ---
export function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/…/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/ except$/, '')
}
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

// Delta factory for completing (sign +1) / uncompleting (sign -1) a
// library book. Non-Women conferences credit any completed required
// book; Women credits only progress that can reach "3 including the
// required-before-Women titles" (same rule as the backend).
export function booksDelta(title, sign) {
  return (conference, entry, conferences) => {
    const general = conferences?.find((c) => c.key === 'general')
    const fullList =
      general?.components?.find((c) => c.key === 'books')?.requiredTitles ||
      entry.requiredTitles ||
      []
    const isRequired = fullList.some((required) => titleMatches(required, title))
    if (!isRequired) return 0
    const completedRequired = Math.max(
      0,
      (entry.completedRequired ?? entry.logged ?? 0) + sign,
    )
    if (conference.key !== 'women') {
      return { delta: sign, patch: { completedRequired } }
    }
    const missing = [...(entry.missingRequired || [])]
    const missingIndex = missing.findIndex((required) => titleMatches(required, title))
    if (sign > 0 && missingIndex >= 0) missing.splice(missingIndex, 1)
    if (sign < 0 && missingIndex < 0) {
      const requiredBefore = (entry.requiredTitles || []).find((required) =>
        titleMatches(required, title),
      )
      if (requiredBefore) missing.push(requiredBefore)
    }
    const logged = Math.min(
      completedRequired,
      Math.max(0, (entry.target || 0) - missing.length),
    )
    return {
      delta: logged - (entry.logged || 0),
      patch: { completedRequired, missingRequired: missing },
    }
  }
}

// --- Bible: chapter/book completion within each conference range. ---
// change: { book, chapterDelta } for a chapter cycle, or
// { book, completed } for mark-complete/unmark (delta from the
// component's own per-book done counts). scope 'commentary' moves the
// leaders' commentary component (and so the conference percentage),
// never the Bible component itself.
export function bibleDelta(change, scope = 'bible') {
  return (conference, entry) => {
    const source = scope === 'commentary' && entry.key !== 'commentary' ? entry.commentary : entry
    if (!source) return 0
    const bookRow = (source.books || entry.books || []).find((b) => b.name === change.book)
    if (!bookRow) return 0
    const delta =
      change.chapterDelta !== undefined
        ? change.chapterDelta
        : change.completed
          ? Math.max(0, bookRow.chapters - bookRow.done)
          : -bookRow.done
    if (!delta) return 0
    const books = (source.books || entry.books || []).map((b) => {
      if (b.name !== change.book) return b
      const done = Math.min(b.chapters, Math.max(0, b.done + delta))
      return {
        ...b,
        done,
        remaining: Math.max(0, b.chapters - done),
        percent: percentOf(done, b.chapters) ?? 0,
        complete: done >= b.chapters,
      }
    })
    if (scope === 'commentary' && entry.key !== 'commentary') {
      // Older cached shape: commentary as Bible sub-progress only.
      const logged = Math.max(0, (source.logged || 0) + delta)
      return {
        delta: 0,
        patch: {
          commentary: {
            ...source,
            logged,
            remaining: Math.max(0, (source.target || 0) - logged),
            percent: percentOf(logged, source.target || 0),
            books,
          },
        },
      }
    }
    return { delta, patch: { books } }
  }
}

// Bible assignment milestones shape (GET /bible/books|progress):
// { milestones: [{ key, logged, target, remaining, percent,
//   commentary? }], ... }
export function applyBibleAssignmentDelta(assignment, change, scope = 'bible') {
  if (!assignment?.milestones) return assignment
  const deltaFor = bibleDelta(change, scope)
  const milestones = assignment.milestones.map((milestone) => {
      // Reuse the component delta logic over a conference-shaped row.
      const entry = {
        logged: milestone.logged,
        target: milestone.target,
        books: milestone.books,
        commentary: milestone.commentary,
      }
      const raw = deltaFor({ key: milestone.key, startDate: milestone.startDate }, entry, [])
      const delta = typeof raw === 'number' ? raw : raw?.delta || 0
      const patch = typeof raw === 'number' ? null : raw?.patch
      if (!delta && !patch) return milestone
      const logged = Math.max(0, (milestone.logged || 0) + delta)
      return {
        ...milestone,
        ...(patch || {}),
        logged,
        remaining: Math.max(0, (milestone.target || 0) - logged),
        percent: percentOf(logged, milestone.target || 0),
      }
  })
  const general = milestones.find((m) => m.key === 'general')
  return {
    ...assignment,
    milestones,
    ...(general && scope === 'bible'
      ? {
          logged: general.logged,
          remaining: general.remaining,
          percent: general.percent,
          books: general.books,
          booksComplete: (general.books || []).filter((b) => b.complete).length,
        }
      : {}),
    ...(general && scope === 'commentary' && general.commentary
      ? { commentary: general.commentary }
      : {}),
  }
}
