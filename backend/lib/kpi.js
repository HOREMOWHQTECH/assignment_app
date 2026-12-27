// Pure conference-KPI + legacy Admin-config normalization helpers.
// No DB / env access here, so this is unit-testable in isolation.
//
// Admin targets live in Setting docs under four keys:
//   event-targets   prayer minutes per conference (leaders/members + period)
//   benchmarks      message target per conference
//   soul-targets    soul-winning target per conference
//   fasting-targets fasting target per conference
// Older Admin saves may use legacy key/field spellings or numeric strings;
// normalizeLegacyConfig maps those onto the canonical shape without ever
// inventing a target that was not set (unset stays 0).

export const CONFERENCE_KEYS = ['general', 'women', 'ministries', 'youth']
export const CONFERENCE_LABELS = {
  general: 'General',
  women: 'Women',
  ministries: 'Ministers',
  youth: 'Youth',
}

const CONFERENCE_ALIASES = {
  general: 'general',
  december: 'general',
  women: 'women',
  woman: 'women',
  female: 'women',
  ministries: 'ministries',
  ministers: 'ministries',
  minister: 'ministries',
  ministry: 'ministries',
  youth: 'youth',
  youths: 'youth',
}

export function normalizeConferenceKey(value) {
  return CONFERENCE_ALIASES[String(value || '').trim().toLowerCase()] || null
}

// Setting keys older saves may have used, checked only when the exact
// canonical key has no record.
export const SETTING_KEY_ALIASES = {
  benchmarks: ['message-benchmarks', 'message-targets', 'messages', 'benchmark'],
  'soul-targets': ['soulTargets', 'soul_targets', 'soul-target', 'souls', 'soul-winning-targets'],
  'prayer-targets': ['prayerTargets', 'prayer_targets', 'prayer-target', 'daily-prayer-targets'],
  'fasting-targets': ['fastingTargets', 'fasting_targets', 'fasting-target', 'fast-targets'],
  'event-targets': [
    'eventTargets',
    'event_targets',
    'event-target',
    'conference-targets',
    'conferenceTargets',
    'conferences',
    'events',
  ],
  settings: ['app-settings', 'appSettings'],
}

const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value)

// Numbers, numeric strings ("120", "1,200"), or an object carrying the
// number under a known field. Returns null when nothing numeric is present.
export function numericValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim()
    if (!cleaned) return null
    const parsed = Number(cleaned)
    return Number.isFinite(parsed) ? parsed : null
  }
  if (isObject(value)) {
    for (const field of ['target', 'value', 'goal', 'count', 'minutes', 'prayerMinutes']) {
      const parsed = numericValue(value[field])
      if (parsed !== null) return parsed
    }
  }
  return null
}

const targetNumber = (value) => {
  const parsed = numericValue(value)
  return parsed === null ? null : Math.max(0, Math.round(parsed))
}

function normalizeDateValue(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10)
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10)
  }
  const text = String(value ?? '').trim()
  if (!text) return ''
  // ISO datetime -> its date part; plain YYYY-MM-DD stays as-is.
  const datePart = text.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? datePart : text
}

const firstPresent = (entry, fields) => {
  for (const field of fields) {
    if (entry[field] !== undefined && entry[field] !== null && entry[field] !== '') {
      return entry[field]
    }
  }
  return undefined
}

function normalizeEventEntry(entry) {
  // A bare number / numeric string is the prayer-minute target for both roles.
  const bare = targetNumber(entry)
  if (bare !== null && !isObject(entry)) {
    return { startDate: '', endDate: '', leaders: bare, members: bare }
  }
  if (!isObject(entry)) return null
  // A generic target field applies to both roles unless a role-specific
  // field overrides it.
  const generic = targetNumber(
    firstPresent(entry, ['target', 'value', 'goal', 'minutes', 'prayerMinutes']),
  )
  const leaders = targetNumber(
    firstPresent(entry, ['leaders', 'leader', 'leadersTarget', 'leaderTarget']),
  )
  const members = targetNumber(
    firstPresent(entry, ['members', 'member', 'membersTarget', 'memberTarget']),
  )
  return {
    startDate: normalizeDateValue(
      firstPresent(entry, ['startDate', 'start', 'start_date', 'beginDate', 'begins', 'from']),
    ),
    endDate: normalizeDateValue(
      firstPresent(entry, ['endDate', 'end', 'end_date', 'finishDate', 'until', 'to']),
    ),
    leaders: leaders ?? generic ?? 0,
    members: members ?? generic ?? 0,
  }
}

// Canonical-shape partial config from a possibly-legacy stored value.
// Canonical conference keys win over aliases when both are present.
export function normalizeLegacyConfig(key, value) {
  if (!isObject(value)) return {}
  if (key === 'settings') return value
  // 2027 targets are already canonical; mergeConfig fills defaults.
  if (key === 'targets-2027') return value

  if (key === 'prayer-targets') {
    const result = {}
    const leaders = targetNumber(firstPresent(value, ['leaders', 'leader']))
    const members = targetNumber(firstPresent(value, ['members', 'member']))
    if (leaders !== null) result.leaders = leaders
    if (members !== null) result.members = members
    return result
  }

  const entries = Object.entries(value)
    .map(([rawKey, rawValue]) => ({
      rawKey,
      conference: normalizeConferenceKey(rawKey),
      rawValue,
    }))
    .filter((entry) => entry.conference)
    // Aliases first so a canonical key present in the same doc overwrites.
    .sort((a, b) => Number(a.rawKey === a.conference) - Number(b.rawKey === b.conference))

  const result = {}
  for (const { conference, rawValue } of entries) {
    if (key === 'event-targets') {
      const entry = normalizeEventEntry(rawValue)
      if (entry) result[conference] = entry
    } else {
      const target = targetNumber(rawValue)
      if (target !== null) result[conference] = target
    }
  }
  return result
}

// Tags an entry carries (audiences/events/audience), alias-normalized.
// Untagged entries count as General.
export function effectiveTags(entry) {
  let raw = []
  if (Array.isArray(entry?.audiences) && entry.audiences.length) raw = entry.audiences
  else if (Array.isArray(entry?.events) && entry.events.length) raw = entry.events
  else if (entry?.audience) raw = [entry.audience]
  else if (entry?.event) raw = [entry.event]
  const tags = [...new Set(raw.map(normalizeConferenceKey).filter(Boolean))]
  return tags.length ? tags : ['general']
}

export function parseDateBoundary(value, endOfDay = false) {
  const text = String(value || '').trim()
  if (!text) return null
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(text)
  const iso = dateOnly ? `${text}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : text
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function entryDate(entry) {
  const date = new Date(entry?.date ?? entry?.createdAt)
  return Number.isNaN(date.getTime()) ? null : date
}

// No bounds => everything counts. With bounds, an undated entry cannot be
// placed inside the window, so it does not count.
function inWindow(entry, start, end) {
  if (!start && !end) return true
  const date = entryDate(entry)
  if (!date) return false
  if (start && date < start) return false
  if (end && date > end) return false
  return true
}

function sessionMinutes(entry) {
  if (Number.isFinite(entry?.seconds)) return entry.seconds / 60
  return Number(entry?.minutes) || 0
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
    // Capped at 100; null when the Admin set no target for this component.
    percent: safeTarget > 0 ? Math.min(100, Math.round((safeLogged / safeTarget) * 100)) : null,
    unit,
    ...extra,
  }
}

// Per-conference KPI from every Admin target source:
//   prayers  event-targets minutes for the user's role (falls back to the
//            other role's target when theirs is 0 and the other is set),
//            sessions inside the conference period window
//   messages benchmarks target, all messages logged in the period
//   souls    soul-targets, souls tagged to the conference in the period
//            (untagged souls count as General)
//   fasting  fasting-targets, fasts tagged to the conference in the
//            period, or in the current month when no period is set
// Conference percent = average of the capped component percents that have
// a target; null only when no component has a target. logged/target/
// remaining are the component sums.
export function computeConferenceKpis({
  visibleKeys = CONFERENCE_KEYS,
  prayerRole = 'members',
  eventTargets,
  benchmarks,
  soulTargets,
  fastingTargets,
  sessions = [],
  messages = [],
  souls = [],
  fasts = [],
  now = new Date(),
} = {}) {
  const events = normalizeLegacyConfig('event-targets', eventTargets)
  const messageTargets = normalizeLegacyConfig('benchmarks', benchmarks)
  const soulTargetMap = normalizeLegacyConfig('soul-targets', soulTargets)
  const fastingTargetMap = normalizeLegacyConfig('fasting-targets', fastingTargets)
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()

  const monthStart = new Date(nowMs)
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  const nextMonth = new Date(monthStart)
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1)
  const monthEnd = new Date(nextMonth.getTime() - 1)

  return visibleKeys.map((key) => {
    const config = events[key] || { startDate: '', endDate: '', leaders: 0, members: 0 }
    const start = parseDateBoundary(config.startDate)
    const end = parseDateBoundary(config.endDate, true)
    const hasPeriod = Boolean(start || end)

    const otherRole = prayerRole === 'leaders' ? 'members' : 'leaders'
    const roleTarget = Math.max(0, Number(config[prayerRole]) || 0)
    const otherTarget = Math.max(0, Number(config[otherRole]) || 0)
    const prayerTarget = roleTarget > 0 ? roleTarget : otherTarget
    const prayerRoleUsed = roleTarget > 0 ? prayerRole : otherTarget > 0 ? otherRole : prayerRole

    const prayerMinutes = sessions
      .filter((entry) => inWindow(entry, start, end))
      .reduce((sum, entry) => sum + sessionMinutes(entry), 0)
    const messageCount = messages.filter((entry) => inWindow(entry, start, end)).length
    const soulCount = souls.filter(
      (entry) => effectiveTags(entry).includes(key) && inWindow(entry, start, end),
    ).length
    const fastingCount = fasts.filter(
      (entry) =>
        effectiveTags(entry).includes(key) &&
        (hasPeriod ? inWindow(entry, start, end) : inWindow(entry, monthStart, monthEnd)),
    ).length

    const components = [
      component('prayers', 'Prayers', prayerMinutes, prayerTarget, 'minutes', {
        role: prayerRoleUsed,
      }),
      component('messages', 'Messages', messageCount, messageTargets[key] || 0, 'messages'),
      component('souls', 'Soul Winning', soulCount, soulTargetMap[key] || 0, 'souls'),
      component('fasting', 'Fasting', fastingCount, fastingTargetMap[key] || 0, 'days'),
    ]

    const scored = components.filter((entry) => entry.percent !== null)
    const percent = scored.length
      ? Math.round(scored.reduce((sum, entry) => sum + entry.percent, 0) / scored.length)
      : null

    return {
      key,
      label: CONFERENCE_LABELS[key] || key,
      role: prayerRole,
      logged: components.reduce((sum, entry) => sum + entry.logged, 0),
      target: components.reduce((sum, entry) => sum + entry.target, 0),
      remaining: components.reduce((sum, entry) => sum + entry.remaining, 0),
      percent,
      completed: percent !== null && percent >= 100,
      components,
      startDate: config.startDate || '',
      endDate: config.endDate || '',
      startsInMs: start ? start.getTime() - nowMs : null,
      endsInMs: end ? end.getTime() - nowMs : null,
      phase: end && nowMs > end.getTime() ? 'ended' : start && nowMs < start.getTime() ? 'upcoming' : 'active',
    }
  })
}

// Overall assignment performance (dashboard hero + each conference %).
//
// Formula: equal-weighted mean of the 2027 assignment components —
// prayers, fasting, books, messages, bible, souls, plus Bible
// commentary for leaders (members have no commentary component) — where each
// component percent is min(100, logged/target x 100) and components
// with no Admin target (percent null) are excluded, never scored 0.
// Equal weights stop large-unit components (prayer minutes, Bible
// chapters) swamping small-unit ones (souls). The hero uses the
// General (full-period) conference components, so it is one overall
// score and does not move when the dashboard selector changes; each
// conference card uses the same formula on that conference's
// milestones. Null when no component has a target (clients render a
// dash, no message).
export const OVERALL_COMPONENT_WEIGHTS = {
  prayers: 1,
  fasting: 1,
  books: 1,
  messages: 1,
  bible: 1,
  commentary: 1,
  souls: 1,
}

export function overallAssignmentPercent(components) {
  let weighted = 0
  let weights = 0
  for (const entry of components || []) {
    const weight = OVERALL_COMPONENT_WEIGHTS[entry?.key]
    if (!weight || entry.percent === null || entry.percent === undefined) continue
    if (!Number.isFinite(entry.percent)) continue
    weighted += Math.min(100, Math.max(0, entry.percent)) * weight
    weights += weight
  }
  // One decimal: early progress (e.g. 2/100 messages alone = 0.3%)
  // must visibly move the dashboard instead of rounding to 0%.
  return weights ? Math.round((weighted / weights) * 10) / 10 : null
}

// Goal line under the hero: shown only below 50%. Empty at/above 50%
// and when there is no percent — never a "no target set" notice.
export function goalMessage(percent) {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return ''
  return percent < 50 ? 'Goal score below 50%' : ''
}
