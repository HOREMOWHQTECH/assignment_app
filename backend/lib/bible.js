// Pure Bible-assignment helpers. No DB / env access, unit-testable.
//
// Canonical books live in constants/bible-books.js (real names +
// chapter counts) and are always listable/markable — they are NOT
// seeded into Mongo. (Bug fixed here: the seed deleted non-custom
// BibleBook docs and GET /bible/books returned custom docs only, so
// Proverbs–Ezekiel never listed and POST /bible/progress 404'd for
// every canonical book; no entries persisted, so Bible % could never
// move the dashboard/conference KPI.) Admin-created custom books are
// merged after the canonical 66, never duplicating a canonical name.

import { BIBLE_BOOKS } from '../constants/bible-books.js'
import { visibleConferenceKeys, targetPercent } from './guards.js'
import {
  CONFERENCE_LABELS_2027,
  CONFERENCE_ORDER_2027,
  bibleRange,
  prayerRoleOf,
  resolveTargets2027,
} from './targets2027.js'

const norm = (value) => String(value || '').trim().toLowerCase()

export function canonicalBook(nameOrId) {
  const wanted = norm(nameOrId)
  return (
    BIBLE_BOOKS.find((book) => norm(book.name) === wanted || book.id === wanted) || null
  )
}

export function mergeBibleBooks(customDocs = []) {
  const canonicalNames = new Set(BIBLE_BOOKS.map((book) => norm(book.name)))
  const custom = (customDocs || [])
    .filter((book) => book?.name && !canonicalNames.has(norm(book.name)))
    .map((book) => ({
      id: book.id,
      name: book.name,
      chapters: Math.max(1, Math.round(Number(book.chapters) || 1)),
      testament: book.testament || 'custom',
      custom: true,
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return [...BIBLE_BOOKS.map((book) => ({ ...book })), ...custom]
}

export function groupProgress(entries = []) {
  const progress = {}
  for (const entry of entries || []) {
    if (!progress[entry.book]) progress[entry.book] = {}
    progress[entry.book][entry.chapter] = entry.status
  }
  return progress
}

const plain = (entries) =>
  (entries || []).map((entry) => ({
    book: entry.book,
    chapter: Number(entry.chapter),
    status: entry.status,
  }))

// One chapter: status done|progress sets it, ''/none/clear removes it.
export function applyChapter(entries, book, chapter, status) {
  const next = plain(entries).filter(
    (entry) => !(entry.book === book.name && entry.chapter === chapter),
  )
  if (status === 'done' || status === 'progress') {
    next.push({ book: book.name, chapter, status })
  }
  return next.sort((a, b) => a.book.localeCompare(b.book) || a.chapter - b.chapter)
}

// Shortcut: mark a whole book completed (every chapter done) or
// unmark it (every entry for the book removed). Other books untouched.
export function applyBookCompletion(entries, book, completed) {
  const next = plain(entries).filter((entry) => entry.book !== book.name)
  if (completed) {
    for (let chapter = 1; chapter <= book.chapters; chapter += 1) {
      next.push({ book: book.name, chapter, status: 'done' })
    }
  }
  return next.sort((a, b) => a.book.localeCompare(b.book) || a.chapter - b.chapter)
}

export function doneChapters(entries, book) {
  const done = new Set()
  for (const entry of entries || []) {
    if (entry.book === book.name && entry.status === 'done') {
      const chapter = Number(entry.chapter)
      if (chapter >= 1 && chapter <= book.chapters) done.add(chapter)
    }
  }
  return done.size
}

export function bookSummaries(books, entries) {
  return (books || []).map((book) => {
    const done = doneChapters(entries, book)
    return {
      id: book.id,
      name: book.name,
      chapters: book.chapters,
      testament: book.testament,
      custom: Boolean(book.custom),
      done,
      remaining: Math.max(0, book.chapters - done),
      percent: targetPercent(done, book.chapters) ?? 0,
      complete: done >= book.chapters,
    }
  })
}

// 2027 Bible assignment for one user, from the Admin targets-2027
// config: full range (General milestone, default Proverbs–Ezekiel,
// 222 chapters over 7 books) plus each visible conference milestone
// (Women Proverbs–Song of Solomon 51, Ministers/Youth
// Proverbs–Isaiah 117, General Proverbs–Ezekiel 222 by default).
// Gender rule via visibleConferenceKeys: a man never gets Women.
// Leaders also carry SEPARATE commentary progress over the same
// ranges (commentaryEntries) — never mirrored from Bible progress.
export function bibleAssignment({ config: stored, user, entries = [], commentaryEntries = [] } = {}) {
  const config = resolveTargets2027(stored)
  const isLeader = prayerRoleOf(user) === 'leaders'
  const commentaryForLeaders = Boolean(config.commentaryForLeaders) && isLeader
  const visible = visibleConferenceKeys(user)

  const milestone = (key) => {
    const conference = config.conferences?.[key] || {}
    const range = bibleRange(conference.bibleFrom, conference.bibleTo)
    const logged = range.books.reduce((sum, book) => sum + doneChapters(entries, book), 0)
    const commentaryLogged = range.books.reduce(
      (sum, book) => sum + doneChapters(commentaryEntries, book),
      0,
    )
    return {
      key,
      label: CONFERENCE_LABELS_2027[key] || key,
      from: conference.bibleFrom || '',
      to: conference.bibleTo || '',
      rangeLabel: `${conference.bibleFrom || ''}–${conference.bibleTo || ''}`,
      logged,
      target: range.chapters,
      remaining: Math.max(0, range.chapters - logged),
      percent: targetPercent(logged, range.chapters),
      books: bookSummaries(range.books, entries),
      commentary: commentaryForLeaders
        ? {
            logged: commentaryLogged,
            target: range.chapters,
            remaining: Math.max(0, range.chapters - commentaryLogged),
            percent: targetPercent(commentaryLogged, range.chapters),
            books: bookSummaries(range.books, commentaryEntries),
          }
        : null,
    }
  }

  const milestones = CONFERENCE_ORDER_2027.filter((key) => visible.includes(key)).map(milestone)
  const general = milestones.find((entry) => entry.key === 'general') || milestone('general')

  return {
    from: general.from,
    to: general.to,
    rangeLabel: general.rangeLabel,
    totalChapters: general.target,
    logged: general.logged,
    remaining: general.remaining,
    percent: general.percent,
    books: general.books,
    booksComplete: general.books.filter((book) => book.complete).length,
    milestones,
    commentaryForLeaders,
    commentaryNote: commentaryForLeaders ? config.commentaryNote || '' : '',
    commentary: general.commentary,
    audio: config.audio,
  }
}
