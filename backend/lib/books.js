// Pure book-library helpers. The library is the whole admin DB with no
// pagination limit, and audiences drive the tab filter — with one hard
// rule: a man (and any user whose gender is not recorded female) never
// sees a Women book, in the list, in counts, or by direct id. Admins and
// female users see Women. No inverse rule is invented for other tabs.

import { normalizeConferenceKey } from './kpi.js'

export const BOOK_TABS = [
  { key: 'all', label: 'All' },
  { key: 'general', label: 'General' },
  { key: 'women', label: 'Women' },
  { key: 'ministries', label: 'Ministers' },
  { key: 'youth', label: 'Youth' },
]

const ALL_AUDIENCES = ['general', 'women', 'ministries', 'youth']

// Canonical audiences for a book; missing/empty/unrecognized means
// General, an explicit all/everyone tag means every audience. Values
// may be labels, legacy spellings or comma lists ("Women, Youth").
export function normalizeAudiences(audiences) {
  const list = Array.isArray(audiences) ? audiences : audiences ? [audiences] : []
  const normalized = new Set()
  for (const value of list) {
    const tokens = String(value || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
    for (const token of tokens) {
      if (token === 'all' || token === 'everyone' || token === 'any') {
        ALL_AUDIENCES.forEach((key) => normalized.add(key))
      } else {
        const key = normalizeConferenceKey(token === 'ladies' || token === 'lady' ? 'women' : token)
        if (key) normalized.add(key)
      }
    }
  }
  return normalized.size ? [...normalized] : ['general']
}

// True when the raw audience tags explicitly name Women. An explicit
// all/everyone tag is a book for everybody (it still appears under the
// Women tab for women), so it is not a Women-only book for this rule.
export function isWomenBook(book) {
  const list = Array.isArray(book?.audiences) ? book.audiences : book?.audiences ? [book.audiences] : []
  let women = false
  for (const value of list) {
    const tokens = String(value || '').toLowerCase().split(/[^a-z]+/).filter(Boolean)
    for (const token of tokens) {
      if (token === 'all' || token === 'everyone' || token === 'any') return false
      if (['women', 'woman', 'female', 'ladies', 'lady'].includes(token)) women = true
    }
  }
  return women
}

export function canSeeWomen(user) {
  return user?.role === 'admin' || user?.gender === 'female'
}

export function canUserSeeBook(user, book) {
  return canSeeWomen(user) || !isWomenBook(book)
}

export function visibleBooksForUser(user, books) {
  return (books || []).filter((book) => canUserSeeBook(user, book))
}

export function visibleBookTabs(user) {
  return BOOK_TABS.filter((tab) => tab.key !== 'women' || canSeeWomen(user))
}

// Honest per-tab counts for the current search over the full DB set:
// each count is exactly what selecting that tab would return.
export function bookTabsWithCounts(books, search = '', user = null) {
  return visibleBookTabs(user).map((tab) => ({
    ...tab,
    count: filterBooks(books, { audience: tab.key, search }).length,
  }))
}

// Tab + search filter over the full book set. 'all' (or no audience)
// returns everything; an unknown tab returns nothing. Search matches
// title/author, case-insensitive substring.
export function filterBooks(books, { audience = 'all', search = '' } = {}) {
  const tab = String(audience || 'all').trim().toLowerCase()
  const canonicalTab = tab === 'all' ? 'all' : normalizeConferenceKey(tab)
  if (!canonicalTab) return []
  const query = String(search || '').trim().toLowerCase()
  return (books || []).filter((book) => {
    if (canonicalTab !== 'all' && !normalizeAudiences(book.audiences).includes(canonicalTab)) {
      return false
    }
    if (!query) return true
    return (
      String(book.title || '').toLowerCase().includes(query) ||
      String(book.author || '').toLowerCase().includes(query)
    )
  })
}

// Summary over ALL books in the DB, not a filtered/eligible subset.
// Total counts distinct book ids (a duplicated id can never inflate
// the library or make completed exceed total); percent is the
// library completion percent, distinct from the 2027 required-books
// KPI (adults 9 / youth 10).
export function booksSummary(books, progressDocs) {
  const ids = new Set((books || []).map((book) => book.id).filter(Boolean))
  const completedIds = new Set(
    (progressDocs || [])
      .filter((doc) => doc.completed && ids.has(doc.bookId))
      .map((doc) => doc.bookId),
  )
  const total = ids.size
  const completed = completedIds.size
  return {
    total,
    completed,
    remaining: Math.max(0, total - completed),
    percent: total > 0 ? Math.round((completed / total) * 100) : 0,
  }
}

// One consistent completed/percent transition for Done, unmark and
// reading progress, so every count derives from the same state:
// - mark completed            -> completed, percent 100
// - unmark                    -> not completed, percent capped at 99
//   (place/page kept, but "100% read" never sits beside not-done)
// - reading progress to 100%  -> completed (finishing via Read counts)
// - reading progress below    -> percent only; re-reading a completed
//   book ("Read again") never un-completes it
export function nextBookProgress(current = {}, patch = {}) {
  let percent = Math.min(100, Math.max(0, Number(current.percent) || 0))
  let completed = Boolean(current.completed)
  if (patch.percent !== undefined) {
    percent = Math.min(100, Math.max(0, Number(patch.percent) || 0))
    if (percent >= 100) completed = true
  }
  if (patch.completed !== undefined) {
    completed = Boolean(patch.completed)
    percent = completed ? 100 : Math.min(percent, 99)
  }
  return { completed, percent }
}
