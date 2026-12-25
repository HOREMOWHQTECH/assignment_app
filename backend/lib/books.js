// Pure book-library helpers. The library is the whole admin DB: every
// Book document is listed/readable by every signed-in user, whatever its
// audiences. Audiences only drive the tab filter.

import { normalizeConferenceKey } from './kpi.js'

export const BOOK_TABS = [
  { key: 'all', label: 'All' },
  { key: 'general', label: 'General' },
  { key: 'women', label: 'Women' },
  { key: 'ministries', label: 'Ministers' },
  { key: 'youth', label: 'Youth' },
]

// Canonical audiences for a book; missing/empty/unrecognized means General.
export function normalizeAudiences(audiences) {
  const list = Array.isArray(audiences) ? audiences : audiences ? [audiences] : []
  const normalized = [...new Set(list.map(normalizeConferenceKey).filter(Boolean))]
  return normalized.length ? normalized : ['general']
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
export function booksSummary(books, progressDocs) {
  const ids = new Set((books || []).map((book) => book.id))
  const completedIds = new Set(
    (progressDocs || [])
      .filter((doc) => doc.completed && ids.has(doc.bookId))
      .map((doc) => doc.bookId),
  )
  return { total: (books || []).length, completed: completedIds.size }
}
