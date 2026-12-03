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

export const PRAYER_TARGETS = { ...ZERO_TARGETS }

export const APP_SETTINGS = {
  modules: {
    bibleStudy: true,
    books: true,
    messages: true,
    soulWinning: true,
    prayer: true,
    reports: true,
  },
}

export const CONFIG_DEFAULTS = {
  benchmarks: BENCHMARKS,
  'soul-targets': SOUL_TARGETS,
  'prayer-targets': PRAYER_TARGETS,
  settings: APP_SETTINGS,
}
