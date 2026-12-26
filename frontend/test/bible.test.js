import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bibleStats, isBookComplete, nextChapterStatus } from '../src/lib/bible.js'

const assignmentBooks = [
  { name: 'Proverbs', chapters: 31 },
  { name: 'Ecclesiastes', chapters: 12 },
  { name: 'Song of Solomon', chapters: 8 },
  { name: 'Isaiah', chapters: 66 },
  { name: 'Jeremiah', chapters: 52 },
  { name: 'Lamentations', chapters: 5 },
  { name: 'Ezekiel', chapters: 48 },
]

test('chapter cycle: not started -> done -> progress -> cleared', () => {
  assert.equal(nextChapterStatus(undefined), 'done')
  assert.equal(nextChapterStatus('done'), 'progress')
  assert.equal(nextChapterStatus('progress'), '')
})

test('assignment stats: mark Proverbs complete = 31/222 chapters, 14%, 1/7 books', () => {
  const progress = {
    Proverbs: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [i + 1, 'done'])),
  }
  assert.deepEqual(bibleStats(progress, assignmentBooks), {
    done: 31,
    inProgress: 0,
    booksComplete: 1,
    totalChapters: 222,
    totalBooks: 7,
    percent: 14,
  })
  assert.equal(isBookComplete(assignmentBooks[0], progress.Proverbs), true)
  // Unmarked again.
  assert.equal(bibleStats({}, assignmentBooks).percent, 0)
  assert.equal(isBookComplete(assignmentBooks[0], {}), false)
})
