import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BOOK_TABS,
  bookStatusLabel,
  bookTabCounts,
  filterBooks,
  isBookCompleted,
  librarySummary,
  normalizeBookAudiences,
  normalizeBookProgressMap,
} from '../src/lib/bookFilter.js'

const BOOKS = [
  { id: 'a', title: 'General Book', author: 'Ann', audiences: ['general'] },
  { id: 'b', title: 'Women Book', author: 'Beth', audiences: ['Women'] },
  { id: 'c', title: 'Ministers Book', author: 'Carl', audiences: ['ministers'] },
  { id: 'd', title: 'Youth Book', author: 'Dee', audiences: ['Youths'] },
  { id: 'e', title: 'Legacy Book', author: 'Eli' },
  { id: 'f', title: 'Empty Audiences', author: 'Fay', audiences: [] },
  { id: 'g', title: 'Alias Book', author: 'Gus', audiences: ['MINISTER', 'woman'] },
  { id: 'h', title: 'Comma Book', author: 'Hal', audiences: 'general, youth' },
  { id: 'i', title: 'Everyone Book', author: 'Ida', audiences: ['all'] },
]

test('tabs are All/General/Women/Ministers/Youth', () => {
  assert.deepEqual(BOOK_TABS.map((t) => t.key), ['all', 'general', 'women', 'ministries', 'youth'])
  assert.deepEqual(BOOK_TABS.map((t) => t.label), ['All', 'General', 'Women', 'Ministers', 'Youth'])
})

test('audience normalization: casing, plural, labels, comma lists, all', () => {
  assert.deepEqual(normalizeBookAudiences(['Women']), ['women'])
  assert.deepEqual(normalizeBookAudiences(['ministers']), ['ministries'])
  assert.deepEqual(normalizeBookAudiences('general, youth'), ['general', 'youth'])
  assert.deepEqual(normalizeBookAudiences(['all']), ['general', 'women', 'ministries', 'youth'])
  assert.deepEqual(normalizeBookAudiences(undefined), ['general'])
  assert.deepEqual(normalizeBookAudiences(['unknown']), ['general'])
})

test('filterBooks: each tab filters over the full set', () => {
  assert.equal(filterBooks(BOOKS, { audience: 'all', showWomen: true }).length, BOOKS.length)
  assert.deepEqual(filterBooks(BOOKS, { audience: 'general', showWomen: true }).map((b) => b.id), ['a', 'e', 'f', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'women', showWomen: true }).map((b) => b.id), ['b', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'ministries', showWomen: true }).map((b) => b.id), ['c', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'youth', showWomen: true }).map((b) => b.id), ['d', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'Ministers', showWomen: true }).map((b) => b.id), ['c', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'nope' }), [])
})

test('filterBooks: search combines with the tab', () => {
  assert.deepEqual(filterBooks(BOOKS, { audience: 'women', search: 'alias', showWomen: true }).map((b) => b.id), ['g'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'youth', search: 'BETH' }), [])
  assert.deepEqual(filterBooks(BOOKS, { search: 'book', showWomen: true }).length, 8)
})

test('bookTabCounts match what each tab shows, search included', () => {
  assert.deepEqual(bookTabCounts(BOOKS, '', { showWomen: true }), { all: 9, general: 5, women: 3, ministries: 3, youth: 3 })
  assert.deepEqual(bookTabCounts(BOOKS, 'alias', { showWomen: true }), { all: 1, general: 0, women: 1, ministries: 1, youth: 0 })
})

test('librarySummary: live Done/unmark over all books, distinct ids', () => {
  const progress = { a: { completed: true }, gone: { completed: true } }
  assert.deepEqual(librarySummary(BOOKS, progress), {
    total: 9, completed: 1, remaining: 8, percent: 11,
  })
  progress.b = { completed: true }
  assert.equal(librarySummary(BOOKS, progress).completed, 2)
  delete progress.a
  assert.deepEqual(librarySummary([...BOOKS, BOOKS[1]], progress), {
    total: 9, completed: 1, remaining: 8, percent: 11,
  })
  assert.deepEqual(librarySummary([], {}), { total: 0, completed: 0, remaining: 0, percent: 0 })
})

// Regression (26 Dec): a book reaching 100% must still list/show,
// count in every tab it belongs to, and display its 100% state —
// whether completion arrived as percent 100, the completed flag,
// or both. Previously a completed row only said "Read again"
// (100% never showed) and percent-100-without-flag counted as
// unfinished in the library summary.
test('completed/100% books still list, filter and count', () => {
  const progress = {
    a: { percent: 100, completed: false }, // read to the end, flag missing
    b: { completed: true }, // Done button, percent missing
    c: { percent: 100, completed: true },
    d: { percent: 40, completed: false },
  }
  // Listing/filtering takes no progress: completed books stay put.
  assert.deepEqual(filterBooks(BOOKS, { audience: 'all', showWomen: true }).map((b) => b.id),
    ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'general', showWomen: true }).map((b) => b.id),
    ['a', 'e', 'f', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { search: 'general book' }).map((b) => b.id), ['a'])
  assert.deepEqual(bookTabCounts(BOOKS, '', { showWomen: true }), { all: 9, general: 5, women: 3, ministries: 3, youth: 3 })
  // Counts: all three completion shapes count as completed.
  assert.equal(isBookCompleted(progress.a), true)
  assert.equal(isBookCompleted(progress.b), true)
  assert.equal(isBookCompleted(progress.c), true)
  assert.equal(isBookCompleted(progress.d), false)
  assert.equal(isBookCompleted(undefined), false)
  assert.deepEqual(librarySummary(BOOKS, progress), {
    total: 9, completed: 3, remaining: 6, percent: 33,
  })
  // Normalisation makes both signals agree for every screen.
  assert.deepEqual(normalizeBookProgressMap(progress), {
    a: { percent: 100, completed: true },
    b: { completed: true, percent: 100 },
    c: { percent: 100, completed: true },
    d: { percent: 40, completed: false },
  })
})

test('bookStatusLabel: 100% state shows for completed books', () => {
  const withPdf = { id: 'a', title: 'A', pdf: true }
  const noPdf = { id: 'b', title: 'B', pdf: false }
  assert.equal(bookStatusLabel(withPdf, { percent: 100, completed: true }),
    '100% completed · Read again')
  assert.equal(bookStatusLabel(withPdf, { percent: 100 }),
    '100% completed · Read again')
  assert.equal(bookStatusLabel(withPdf, { completed: true }),
    '100% completed · Read again')
  // Even a completed book with no file uploaded shows 100% first.
  assert.equal(bookStatusLabel(noPdf, { percent: 100, completed: true }),
    '100% completed · Read again')
  assert.equal(bookStatusLabel(noPdf, {}), 'No file uploaded yet')
  assert.equal(bookStatusLabel(withPdf, { percent: 18.4 }), '18% read')
  assert.equal(bookStatusLabel(withPdf, {}), 'Read')
})

test('a man never sees Women books: All, search, tabs and counts exclude them', () => {
  const all = filterBooks(BOOKS, { audience: 'all' }).map((b) => b.id)
  assert.deepEqual(all, ['a', 'c', 'd', 'e', 'f', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'women' }), [])
  assert.deepEqual(filterBooks(BOOKS, { search: 'women book' }), [])
  assert.deepEqual(filterBooks(BOOKS, { search: 'alias' }), [])
  // The everyone book still shows for men (it is for everybody).
  assert.ok(all.includes('i'))
  assert.deepEqual(bookTabCounts(BOOKS), { all: 7, general: 5, ministries: 2, youth: 3 })
})
