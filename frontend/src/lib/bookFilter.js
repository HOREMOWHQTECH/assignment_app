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

// A Women book for the never-show-men rule. Serialized audiences are
// canonical: a book tagged all/everyone arrives with all four audiences
// and is for everybody, while an explicit Women tag arrives as women
// (alone or with other tabs) and stays hidden from men. The backend
// already removes these; this is defence in depth for cached lists.
export function isWomenBook(book) {
  const audiences = normalizeBookAudiences(book?.audiences)
  return audiences.includes('women') && audiences.length < ALL_AUDIENCES.length
}

export function visibleBooks(books, { showWomen = false } = {}) {
  return (books || []).filter((book) => showWomen || !isWomenBook(book))
}

// Tab + search combined over the full set. Unknown tab matches nothing.
// Without showWomen, Women books are excluded from every tab and from
// search — a man never sees them, including under All.
export function filterBooks(books, { audience = 'all', search = '', showWomen = false } = {}) {
  const tab = normalizeBookTab(audience)
  if (!tab) return []
  if (tab === 'women' && !showWomen) return []
  const query = String(search || '').trim().toLowerCase()
  return visibleBooks(books, { showWomen }).filter((book) => {
    if (tab !== 'all' && !normalizeBookAudiences(book.audiences).includes(tab)) return false
    if (!query) return true
    return (
      String(book.title || '').toLowerCase().includes(query) ||
      String(book.author || '').toLowerCase().includes(query)
    )
  })
}

// A book is completed when EITHER signal says so: the completed
// flag (Done button) or percent reaching 100 (read to the end).
// The two can disagree in stored progress — percent 100 without
// the flag, or the flag without a percent — and treating only
// the flag as done made a 100%-read book show/count as unfinished
// (no 100% state, wrong library count). Completion never removes
// a book from the library: filterBooks/bookTabCounts above take
// no progress at all, so completed books always list and count.
export function isBookCompleted(entry) {
  if (!entry) return false
  return Boolean(entry.completed) || Number(entry.percent) >= 100
}

// Normalise one progress entry so both signals agree (completed
// <=> 100%). Used on fetched/returned progress so every screen
// (Books rows, reader Done button, counts) shows the same state.
export function normalizeBookProgress(entry) {
  if (!entry || typeof entry !== 'object') return entry
  if (!isBookCompleted(entry)) return entry
  return { ...entry, completed: true, percent: 100 }
}

export function normalizeBookProgressMap(progress = {}) {
  return Object.fromEntries(
    Object.entries(progress || {}).map(([id, entry]) => [id, normalizeBookProgress(entry)]),
  )
}

// Row status text. Completed comes FIRST — before the no-file and
// in-progress branches — so reaching 100% always shows as 100%,
// even for a completed book with no PDF uploaded yet. (Previously
// completed books only said "Read again": the 100% never showed.)
export function bookStatusLabel(book, entry) {
  if (isBookCompleted(entry)) return '100% completed · Read again'
  if (!book?.pdf) return 'No file uploaded yet'
  const percent = Number(entry?.percent) || 0
  return percent > 0 ? `${Math.round(percent)}% read` : 'Read'
}

// Library completion over ALL Admin DB books (distinct ids), from
// live progress — separate from the 2027 required-books KPI
// (adults 9 / youth 10). Marking Done/unmarking moves this at once.
export function librarySummary(books, progress = {}) {
  const ids = new Set(
    (books || []).map((book) => book.id).filter(Boolean).map(String),
  )
  let completed = 0
  for (const id of ids) if (isBookCompleted(progress[id])) completed += 1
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
export function bookTabCounts(books, search = '', { showWomen = false } = {}) {
  return Object.fromEntries(
    BOOK_TABS
      .filter((tab) => tab.key !== 'women' || showWomen)
      .map((tab) => [tab.key, filterBooks(books, { audience: tab.key, search, showWomen }).length]),
  )
}
