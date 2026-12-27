import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyBookCompletion,
  applyChapter,
  bibleAssignment,
  canonicalBook,
  mergeBibleBooks,
} from '../lib/bible.js'
import { computeTargets2027 } from '../lib/targets2027.js'
import { overallAssignmentPercent } from '../lib/kpi.js'

const NOW = new Date('2027-03-01T12:00:00.000Z')
const man = { role: 'member', gender: 'male' }
const woman = { role: 'member', gender: 'female' }
const leader = { role: 'leader', gender: 'male' }
const bibleOf = (result, key) =>
  result.conferences.find((c) => c.key === key).components.find((c) => c.key === 'bible')

test('canonical books list with real chapters; custom merged, no duplicates', () => {
  const books = mergeBibleBooks([
    { id: 'x1', name: 'Proverbs', chapters: 99, custom: true },
    { id: 'x2', name: 'My Study Notes', chapters: 4, custom: true },
  ])
  assert.equal(books.length, 67)
  assert.equal(books.find((b) => b.name === 'Proverbs').chapters, 31)
  assert.equal(books.find((b) => b.name === 'Ezekiel').chapters, 48)
  assert.equal(books.at(-1).name, 'My Study Notes')
  assert.equal(canonicalBook('song of solomon').chapters, 8)
  assert.equal(canonicalBook('isaiah').chapters, 66)
})

test('2027 assignment lists Proverbs–Ezekiel books with real chapters (222)', () => {
  const assignment = bibleAssignment({ user: man })
  assert.deepEqual(
    assignment.books.map((b) => [b.name, b.chapters]),
    [
      ['Proverbs', 31],
      ['Ecclesiastes', 12],
      ['Song of Solomon', 8],
      ['Isaiah', 66],
      ['Jeremiah', 52],
      ['Lamentations', 5],
      ['Ezekiel', 48],
    ],
  )
  assert.equal(assignment.totalChapters, 222)
  assert.equal(assignment.rangeLabel, 'Proverbs–Ezekiel')
  assert.equal(assignment.percent, 0)
})

test('milestone ranges %: Women 51, Ministers/Youth 117, General 222; man has no Women', () => {
  const entries = applyBookCompletion([], canonicalBook('Proverbs'), true) // 31 chapters
  const forMan = bibleAssignment({ user: man, entries })
  assert.deepEqual(forMan.milestones.map((m) => m.key), ['ministries', 'youth', 'general'])
  assert.deepEqual(
    forMan.milestones.map((m) => [m.rangeLabel, m.logged, m.target, m.percent]),
    [
      ['Proverbs–Isaiah', 31, 117, 26],
      ['Proverbs–Isaiah', 31, 117, 26],
      ['Proverbs–Ezekiel', 31, 222, 14],
    ],
  )
  const forWoman = bibleAssignment({ user: woman, entries })
  assert.deepEqual(forWoman.milestones.map((m) => m.key), [
    'women',
    'ministries',
    'youth',
    'general',
  ])
  const women = forWoman.milestones[0]
  assert.deepEqual([women.rangeLabel, women.logged, women.target, women.percent], [
    'Proverbs–Song of Solomon',
    31,
    51,
    61,
  ])
})

test('shortcut mark book completed / unmark touches only that book', () => {
  let entries = applyChapter([], canonicalBook('Isaiah'), 1, 'done')
  entries = applyChapter(entries, canonicalBook('Proverbs'), 1, 'progress')
  entries = applyBookCompletion(entries, canonicalBook('Proverbs'), true)
  const proverbs = entries.filter((e) => e.book === 'Proverbs')
  assert.equal(proverbs.length, 31)
  assert.ok(proverbs.every((e) => e.status === 'done'))
  assert.equal(entries.filter((e) => e.book === 'Isaiah').length, 1)

  entries = applyBookCompletion(entries, canonicalBook('Proverbs'), false)
  assert.equal(entries.filter((e) => e.book === 'Proverbs').length, 0)
  assert.equal(entries.filter((e) => e.book === 'Isaiah').length, 1)

  // Chapter cycle primitives: done -> progress -> cleared.
  entries = applyChapter(entries, canonicalBook('Isaiah'), 1, 'progress')
  assert.equal(entries[0].status, 'progress')
  entries = applyChapter(entries, canonicalBook('Isaiah'), 1, '')
  assert.equal(entries.length, 0)
})

test('Bible % counts in conference % and dashboard overall (hero)', () => {
  const empty = computeTargets2027({ user: man, now: NOW })
  assert.equal(bibleOf(empty, 'general').percent, 0)
  assert.equal(overallAssignmentPercent(empty.conferences.at(-1).components), 0)

  const entries = applyBookCompletion([], canonicalBook('Proverbs'), true)
  const result = computeTargets2027({ user: man, bibleEntries: entries, now: NOW })
  const general = result.conferences.find((c) => c.key === 'general')
  assert.deepEqual(
    [bibleOf(result, 'general').logged, bibleOf(result, 'general').target, bibleOf(result, 'general').percent],
    [31, 222, 14],
  )
  // Six equal-weighted components, only Bible scored above 0: 14/6 -> 2.
  assert.equal(general.percent, 2.3) // 14/6, one decimal
  assert.equal(overallAssignmentPercent(general.components), 2.3)
  const ministers = result.conferences.find((c) => c.key === 'ministries')
  assert.equal(bibleOf(result, 'ministries').percent, 26)
  assert.equal(ministers.percent, 4.3) // 26/6
  assert.ok(!result.conferences.some((c) => c.key === 'women'))

  // Full range complete: Bible 100% lifts overall to 100/6 -> 16.7 alone.
  let full = []
  for (const name of ['Proverbs', 'Ecclesiastes', 'Song of Solomon', 'Isaiah', 'Jeremiah', 'Lamentations', 'Ezekiel']) {
    full = applyBookCompletion(full, canonicalBook(name), true)
  }
  const done = computeTargets2027({ user: man, bibleEntries: full, now: NOW })
  assert.equal(bibleOf(done, 'general').percent, 100)
  assert.equal(done.conferences.find((c) => c.key === 'general').percent, 16.7)
})

test('leaders commentary is separate progress, never mirrored, and adds to conference %', () => {
  const bibleEntries = applyBookCompletion([], canonicalBook('Proverbs'), true)
  const commentaryEntries = applyBookCompletion([], canonicalBook('Ecclesiastes'), true)
  const result = computeTargets2027({
    user: leader,
    bibleEntries,
    commentaryEntries,
    now: NOW,
  })
  const bible = bibleOf(result, 'general')
  assert.equal(bible.logged, 31)
  assert.deepEqual(
    [bible.commentary.logged, bible.commentary.target, bible.commentary.percent],
    [12, 222, 5],
  )
  // Commentary is its own scored component for leaders: ticking a
  // commentary book book-by-book adds to the conference percentage.
  const general = result.conferences.find((c) => c.key === 'general')
  const commentary = general.components.find((c) => c.key === 'commentary')
  assert.deepEqual([commentary.logged, commentary.target, commentary.percent], [12, 222, 5])
  assert.equal(commentary.books.find((b) => b.name === 'Ecclesiastes').complete, true)
  const withoutCommentary = computeTargets2027({ user: leader, bibleEntries, now: NOW })
  assert.ok(
    general.percent > withoutCommentary.conferences.find((c) => c.key === 'general').percent,
    'commentary completion raises conference %',
  )
  // Members never receive the commentary component.
  const member = computeTargets2027({ user: man, bibleEntries, commentaryEntries, now: NOW })
  assert.equal(
    member.conferences[0].components.some((c) => c.key === 'commentary'),
    false,
  )
  assert.equal(bible.books.find((b) => b.name === 'Proverbs').complete, true)
  assert.equal(bible.commentary.books.find((b) => b.name === 'Proverbs').done, 0)

  const assignment = bibleAssignment({ user: leader, entries: bibleEntries, commentaryEntries })
  assert.equal(assignment.commentaryForLeaders, true)
  assert.equal(assignment.commentary.logged, 12)
  assert.equal(bibleAssignment({ user: man, entries: bibleEntries }).commentary, null)
})

test('Admin range override drives assignment list and targets', () => {
  const assignment = bibleAssignment({
    user: man,
    config: { conferences: { general: { bibleFrom: 'Isaiah', bibleTo: 'Ezekiel' } } },
  })
  assert.deepEqual(assignment.books.map((b) => b.name), [
    'Isaiah',
    'Jeremiah',
    'Lamentations',
    'Ezekiel',
  ])
  assert.equal(assignment.totalChapters, 66 + 52 + 5 + 48)
})
