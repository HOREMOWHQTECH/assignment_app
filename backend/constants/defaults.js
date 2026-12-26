import { TARGETS_2027_DEFAULTS } from './targets2027.js'

export { TARGETS_2027_DEFAULTS }

export const EVENT_KEYS = ['general', 'women', 'ministries', 'youth']

export const EVENT_FILTERS = [
  { value: 'general', label: 'December (General)' },
  { value: 'women', label: 'Women' },
  { value: 'ministries', label: 'Ministers' },
  { value: 'youth', label: 'Youth' },
]

const ZERO_TARGETS = { general: 0, women: 0, ministries: 0, youth: 0 }

export const BENCHMARKS = { ...ZERO_TARGETS }

export const SOUL_TARGETS = { ...ZERO_TARGETS }

export const PRAYER_TARGETS = { leaders: 0, members: 0 }

// No invented targets: every default is 0 until an Admin sets it.
export const FASTING_TARGETS = { ...ZERO_TARGETS }

export const EVENT_TARGETS = {
  general: { startDate: '', endDate: '', leaders: 0, members: 0 },
  women: { startDate: '', endDate: '', leaders: 0, members: 0 },
  ministries: { startDate: '', endDate: '', leaders: 0, members: 0 },
  youth: { startDate: '', endDate: '', leaders: 0, members: 0 },
}

export const APP_SETTINGS = {
  modules: {
    bibleStudy: true,
    books: true,
    commentaries: true,
    messages: true,
    soulWinning: true,
    prayer: true,
    challenges: true,
    reports: true,
  },
}

export const CONFIG_DEFAULTS = {
  benchmarks: BENCHMARKS,
  'soul-targets': SOUL_TARGETS,
  'prayer-targets': PRAYER_TARGETS,
  'fasting-targets': FASTING_TARGETS,
  'event-targets': EVENT_TARGETS,
  settings: APP_SETTINGS,
  // 2027 assignment targets: seeded insert-only; Admin edits win.
  'targets-2027': TARGETS_2027_DEFAULTS,
}
