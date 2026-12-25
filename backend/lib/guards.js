// Pure, unit-tested guards shared by routes. No DB / env access here.

export const EVENT_KEYS_ALL = ['general', 'women', 'ministries', 'youth']

export function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function zoneCore(zone) {
  return String(zone || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\bacting\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Overseer scope. An overseer with no geography matches NOTHING (never
// everyone): the empty-scope sentinel is wrapped in $and by memberFilter so
// later keys cannot overwrite it.
export function scopeFilter(me) {
  if (me.role === 'admin') return {}
  const core = zoneCore(me.zone)
  if (core) return { zone: { $regex: `^\\s*${escapeRegExp(core)}\\b`, $options: 'i' } }
  if (me.country && me.state) return { country: me.country, state: me.state }
  if (me.country) return { country: me.country }
  return { _id: null }
}

export function memberFilter(me) {
  return {
    $and: [
      scopeFilter(me),
      { _id: { $ne: me._id } },
      { role: { $in: ['member', 'leader'] } },
    ],
  }
}

// Conferences a user may see, from their real recorded gender/role.
// Women is shown only to female users (and admins, who manage everyone).
// Unknown gender does not get Women — no invented inverse either.
export function visibleConferenceKeys(user) {
  const showWomen = user?.role === 'admin' || user?.gender === 'female'
  return EVENT_KEYS_ALL.filter((key) => key !== 'women' || showWomen)
}

// Audiences a user belongs to, for books/commentaries enforcement.
export function eligibleAudiences(user) {
  if (user?.role === 'admin') return [...EVENT_KEYS_ALL]
  const list = ['general']
  if (user?.gender === 'female') list.push('women')
  if (['leader', 'overseer'].includes(user?.role)) list.push('ministries')
  if (user?.event === 'youth') list.push('youth')
  return list
}

export function canAccessAudiences(user, audiences) {
  const wanted = Array.isArray(audiences) && audiences.length ? audiences : ['general']
  const eligible = eligibleAudiences(user)
  return wanted.some((key) => eligible.includes(key))
}

// Percent of a required target. Missing/zero target => null (UI shows "—"),
// never an invented 0%.
export function targetPercent(logged, target) {
  const t = Number(target) || 0
  if (t <= 0) return null
  return Math.min(100, Math.round(((Number(logged) || 0) / t) * 100))
}

// Hero aggregate across conferences that have a real target.
export function aggregatePercent(rows) {
  const withTarget = (rows || []).filter((row) => (Number(row?.target) || 0) > 0)
  if (!withTarget.length) return null
  const target = withTarget.reduce((sum, row) => sum + Number(row.target), 0)
  const logged = withTarget.reduce(
    (sum, row) => sum + Math.min(Number(row.logged) || 0, Number(row.target)),
    0,
  )
  return targetPercent(logged, target)
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const isObject = (value) => value && typeof value === 'object' && !Array.isArray(value)

// Merge config overrides onto defaults: only keys that exist in the
// defaults survive, prototype-polluting keys are dropped at every depth.
export function mergeConfig(base, override = {}) {
  const result = structuredClone(base)
  if (!isObject(override)) return result
  for (const [key, value] of Object.entries(override)) {
    if (DANGEROUS_KEYS.has(key)) continue
    if (!(key in result)) continue
    if (isObject(value) && isObject(result[key])) {
      result[key] = mergeConfig(result[key], value)
    } else if (Array.isArray(result[key]) && Array.isArray(value)) {
      result[key] = structuredClone(value)
    } else if (!isObject(value) && !Array.isArray(value)) {
      result[key] = value
    }
  }
  return result
}

// Magic-byte sniffing for uploads. Returns { kind, mime } or null.
export function sniffFile(buffer) {
  if (!buffer || buffer.length < 4) return null
  const head = buffer.subarray(0, 12)
  const ascii = (start, end) => head.subarray(start, end).toString('latin1')
  if (ascii(0, 5) === '%PDF-') return { kind: 'pdf', mime: 'application/pdf' }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: 'image', mime: 'image/jpeg' }
  if (head[0] === 0x89 && ascii(1, 4) === 'PNG') return { kind: 'image', mime: 'image/png' }
  if (ascii(0, 4) === 'GIF8') return { kind: 'image', mime: 'image/gif' }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp' }
  return null
}

export const MIN_PASSWORD_LENGTH = 8
export function passwordProblem(password) {
  return String(password || '').length < MIN_PASSWORD_LENGTH
    ? `Password must be at least ${MIN_PASSWORD_LENGTH} characters`
    : ''
}

const CONFERENCE_LABELS = { general: 'General', women: 'Women', ministries: 'Ministers', youth: 'Youth' }

// Message targets per applicable conference. Every logged message counts
// toward every applicable conference, so logged is the same total on each
// card; targets come from the admin benchmarks config (0 = unset).
export function messageConferenceSummary(user, benchmarks, totalLogged) {
  return visibleConferenceKeys(user).map((key) => {
    const target = Math.max(0, Number(benchmarks?.[key]) || 0)
    return {
      key,
      label: CONFERENCE_LABELS[key],
      logged: totalLogged,
      target,
      remaining: Math.max(0, target - totalLogged),
      percent: targetPercent(totalLogged, target),
    }
  })
}
