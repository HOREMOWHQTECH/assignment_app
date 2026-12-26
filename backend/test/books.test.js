import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BOOK_TABS, bookTabsWithCounts, booksSummary, canUserSeeBook, filterBooks, isWomenBook, nextBookProgress, normalizeAudiences, visibleBooksForUser } from '../lib/books.js'
import { serializeBook } from '../lib/serialize.js'

const BOOKS = [
  { id: 'a', title: 'General Book', author: 'Ann', audiences: ['general'] },
  { id: 'b', title: 'Women Book', author: 'Beth', audiences: ['women'] },
  { id: 'c', title: 'Ministers Book', author: 'Carl', audiences: ['ministries'] },
  { id: 'd', title: 'Youth Book', author: 'Dee', audiences: ['youth'] },
  { id: 'e', title: 'Legacy Book', author: 'Eli' },
  { id: 'f', title: 'Empty Audiences', author: 'Fay', audiences: [] },
  { id: 'g', title: 'Alias Book', author: 'Gus', audiences: ['ministers', 'woman'] },
]

test('tabs are All + General/Women/Ministers/Youth for everyone', () => {
  assert.deepEqual(BOOK_TABS.map((t) => t.key), ['all', 'general', 'women', 'ministries', 'youth'])
  assert.deepEqual(BOOK_TABS.map((t) => t.label), ['All', 'General', 'Women', 'Ministers', 'Youth'])
})

test('filterBooks: all returns the full DB set, tabs filter over it', () => {
  assert.equal(filterBooks(BOOKS, { audience: 'all' }).length, BOOKS.length)
  assert.equal(filterBooks(BOOKS, {}).length, BOOKS.length)
  assert.deepEqual(
    filterBooks(BOOKS, { audience: 'women' }).map((b) => b.id),
    ['b', 'g'],
  )
  assert.deepEqual(
    filterBooks(BOOKS, { audience: 'ministries' }).map((b) => b.id),
    ['c', 'g'],
  )
  assert.deepEqual(filterBooks(BOOKS, { audience: 'youth' }).map((b) => b.id), ['d'])
  assert.deepEqual(filterBooks(BOOKS, { audience: 'nope' }), [])
})

test('filterBooks: general tab includes missing/empty audiences; search title/author', () => {
  assert.deepEqual(
    filterBooks(BOOKS, { audience: 'general' }).map((b) => b.id),
    ['a', 'e', 'f'],
  )
  assert.deepEqual(filterBooks(BOOKS, { search: 'legacy' }).map((b) => b.id), ['e'])
  assert.deepEqual(filterBooks(BOOKS, { search: 'BETH' }).map((b) => b.id), ['b'])
  assert.deepEqual(
    filterBooks(BOOKS, { audience: 'women', search: 'alias' }).map((b) => b.id),
    ['g'],
  )
})

test('booksSummary counts all books and completed among them', () => {
  assert.deepEqual(
    booksSummary(BOOKS, [
      { bookId: 'b', completed: true },
      { bookId: 'd', completed: true },
      { bookId: 'd', completed: true },
      { bookId: 'gone', completed: true },
      { bookId: 'a', completed: false },
    ]),
    { total: 7, completed: 2, remaining: 5, percent: 29 },
  )
})

test('serializeBook: audiences default to general, real author/cover kept', () => {
  const legacy = serializeBook({ id: 'e', title: 'Legacy', author: 'Eli', pdf: true, coverFileId: 'x' })
  assert.deepEqual(legacy.audiences, ['general'])
  assert.equal(legacy.author, 'Eli')
  assert.equal(legacy.coverUrl, '/books/e/cover')
  assert.deepEqual(serializeBook({ id: 'f', audiences: [] }).audiences, ['general'])
  assert.deepEqual(
    serializeBook({ id: 'g', audiences: ['ministers', 'woman'] }).audiences,
    ['ministries', 'women'],
  )
  assert.deepEqual(normalizeAudiences(undefined), ['general'])
})

test('normalizeAudiences: casing, comma lists and all/everyone tags', () => {
  assert.deepEqual(normalizeAudiences(['Women', 'Youths']), ['women', 'youth'])
  assert.deepEqual(normalizeAudiences('general, youth'), ['general', 'youth'])
  assert.deepEqual(normalizeAudiences(['all']), ['general', 'women', 'ministries', 'youth'])
  assert.deepEqual(normalizeAudiences(['ladies']), ['women'])
})

test('bookTabsWithCounts: honest counts per tab, search combined', () => {
  const female = { gender: 'female', role: 'member' }
  assert.deepEqual(
    bookTabsWithCounts(BOOKS, '', female).map((t) => [t.key, t.count]),
    [['all', 7], ['general', 3], ['women', 2], ['ministries', 2], ['youth', 1]],
  )
  assert.deepEqual(
    bookTabsWithCounts(BOOKS, 'alias', female).map((t) => t.count),
    [1, 0, 1, 1, 0],
  )
})

test('a man never sees Women books; female/admin do; everyone books stay', () => {
  const man = { gender: 'male', role: 'member' }
  const unknown = { gender: '', role: 'member' }
  const female = { gender: 'female', role: 'member' }
  const admin = { gender: 'male', role: 'admin' }
  assert.equal(isWomenBook({ audiences: ['women'] }), true)
  assert.equal(isWomenBook({ audiences: ['ministers', 'woman'] }), true)
  assert.equal(isWomenBook({ audiences: ['all'] }), false)
  assert.equal(isWomenBook({ audiences: ['general'] }), false)
  assert.deepEqual(visibleBooksForUser(man, BOOKS).map((b) => b.id), ['a', 'c', 'd', 'e', 'f'])
  assert.deepEqual(visibleBooksForUser(unknown, BOOKS).map((b) => b.id), ['a', 'c', 'd', 'e', 'f'])
  assert.equal(visibleBooksForUser(female, BOOKS).length, BOOKS.length)
  assert.equal(visibleBooksForUser(admin, BOOKS).length, BOOKS.length)
  assert.equal(canUserSeeBook(man, BOOKS[1]), false)
  // No Women tab (and no Women count) is returned to a man.
  assert.deepEqual(
    bookTabsWithCounts(visibleBooksForUser(man, BOOKS), '', man).map((t) => t.key),
    ['all', 'general', 'ministries', 'youth'],
  )
})

test('booksSummary: distinct ids, percent, empty library', () => {
  assert.deepEqual(
    booksSummary([{ id: 'a' }, { id: 'a' }, { id: 'b' }], [{ bookId: 'a', completed: true }]),
    { total: 2, completed: 1, remaining: 1, percent: 50 },
  )
  assert.deepEqual(booksSummary([], []), { total: 0, completed: 0, remaining: 0, percent: 0 })
})

test('nextBookProgress: Done/unmark/read-to-end/read-again stay consistent', () => {
  assert.deepEqual(nextBookProgress({}, { completed: true }), { completed: true, percent: 100 })
  assert.deepEqual(
    nextBookProgress({ completed: true, percent: 100 }, { completed: false }),
    { completed: false, percent: 99 },
  )
  // Finishing via Read counts; re-reading never un-completes.
  assert.deepEqual(nextBookProgress({ percent: 80 }, { percent: 100 }), { completed: true, percent: 100 })
  assert.deepEqual(
    nextBookProgress({ completed: true, percent: 100 }, { percent: 12 }),
    { completed: true, percent: 12 },
  )
  assert.deepEqual(nextBookProgress({}, { percent: 140 }), { completed: true, percent: 100 })
})
