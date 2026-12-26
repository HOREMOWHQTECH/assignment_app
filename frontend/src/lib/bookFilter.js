// Pure Books-library filtering over the full DB book set.
// Audience values in the DB may be labels or legacy spellings
// ("Women", "ministers", "woman", "Youths", "all", comma lists), so
// normalize before comparing with the canonical tab keys.

export const BOOK_TABS = [
  { key: 'all', label: 'All' },
  { key: 'general', label: 'General' },
  { key: 'women', label: 'Women' },
  { key: 'ministries', label: 'Ministers' },
  { key: 'youth', label: 'Youth' },
]

const AUDIENCE_ALIASES = {
  general: 'general',
  december: 'general',
  women: 'women',
  woman: 'women',
  female: 'women',
  ladies: 'women',
  lady: 'women',
  ministries: 'ministries',
  ministers: 'ministries',
  minister: 'ministries',
  ministry: 'ministries',
  youth: 'youth',
  youths: 'youth',
}

const ALL_AUDIENCES = ['general', 'women', 'ministries', 'youth']

// Canonical audiences for a book; missing/empty/unrecognized means
// General, an explicit all/everyone tag means every audience.
export function normalizeBookAudiences(audiences) {
  const list = Array.isArray(audiences) ? audiences : audiences ? [audiences] : []
  const normalized = new Set()
  for (const value of list) {
    const tokens = String(value || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
    for (const token of tokens) {
      if (token === 'all' || token === 'everyone' || token === 'any') {
        ALL_AUDIENCES.forEach((key) => normalized.add(key))
      } else if (AUDIENCE_ALIASES[token]) {
        normalized.add(AUDIENCE_ALIASES[token])
      }
    }
  }
  return normalized.size ? [...normalized] : ['general']
}

export function normalizeBookTab(audience) {
  const tab = String(audience || 'all').trim().toLowerCase()
  if (tab === 'all') return 'all'
  return AUDIENCE_ALIASES[tab] || null
}

// Tab + search combined over the full set. Unknown tab matches nothing.
export function filterBooks(books, { audience = 'all', search = '' } = {}) {
  const tab = normalizeBookTab(audience)
  if (!tab) return []
  const query = String(search || '').trim().toLowerCase()
  return (books || []).filter((book) => {
    if (tab !== 'all' && !normalizeBookAudiences(book.audiences).includes(tab)) return false
    if (!query) return true
    return (
      String(book.title || '').toLowerCase().includes(query) ||
      String(book.author || '').toLowerCase().includes(query)
    )
  })
}

// Library completion over ALL Admin DB books (distinct ids), from
// live progress — separate from the 2027 required-books KPI
// (adults 9 / youth 10). Marking Done/unmarking moves this at once.
export function librarySummary(books, progress = {}) {
  const ids = new Set((books || []).map((book) => book.id).filter(Boolean))
  let completed = 0
  for (const id of ids) if (progress[id]?.completed) completed += 1
  const total = ids.size
  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
  }
}

// Honest per-tab counts for the current search over the full set:
// each count is exactly what selecting that tab would show.
export function bookTabCounts(books, search = '') {
  return Object.fromEntries(
    BOOK_TABS.map((tab) => [tab.key, filterBooks(books, { audience: tab.key, search }).length]),
  )
}
