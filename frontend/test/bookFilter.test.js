import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BOOK_TABS, bookTabCounts, filterBooks, librarySummary, normalizeBookAudiences } from '../src/lib/bookFilter.js'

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
  assert.equal(filterBooks(BOOKS, { audience: 'all' }).length, BOOKS.length)
  assert.deepEqual(filterBooks(BOOKS, { audience: 'general' }).map((b) => b.id), ['a', 'e', 'f', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'women' }).map((b) => b.id), ['b', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'ministries' }).map((b) => b.id), ['c', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'youth' }).map((b) => b.id), ['d', 'h', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'Ministers' }).map((b) => b.id), ['c', 'g', 'i'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'nope' }), [])
})

test('filterBooks: search combines with the tab', () => {
  assert.deepEqual(filterBooks(BOOKS, { audience: 'women', search: 'alias' }).map((b) => b.id), ['g'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'youth', search: 'BETH' }), [])
  assert.deepEqual(filterBooks(BOOKS, { search: 'book' }).length, 8)
})

test('bookTabCounts match what each tab shows, search included', () => {
  assert.deepEqual(bookTabCounts(BOOKS), { all: 9, general: 5, women: 3, ministries: 3, youth: 3 })
  assert.deepEqual(bookTabCounts(BOOKS, 'alias'), { all: 1, general: 0, women: 1, ministries: 1, youth: 0 })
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
