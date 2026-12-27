import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  applyBibleAssignmentDelta,
  applyMessagesSummaryDelta,
  applyReportDelta,
  bibleDelta,
  booksDelta,
  countDelta,
  prayerDelta,
} from '../src/lib/optimistic.js'

const component = (key, logged, target, extra = {}) => ({
  key,
  logged,
  target,
  remaining: Math.max(0, target - logged),
  percent: target > 0 ? Math.min(100, Math.round((logged / target) * 100)) : null,
  ...extra,
})
const conference = (key, label, startDate, messagesTarget) => ({
  key,
  label,
  startDate,
  percent: 0,
  components: [
    component('prayers', 0, 20000, { dailyMinutes: 60, hoursPrayed: 0, rawHoursPrayed: 0, hoursLeft: 333.3 }),
    component('fasting', 0, 23),
    component('books', 0, 9, { completedRequired: 0, requiredTitles: ['Faith in God that Gives Success and Victory to the Righteous'], missingRequired: [] }),
    component('messages', 0, messagesTarget),
    component('bible', 0, 222, {
      books: [{ name: 'Proverbs', chapters: 31, done: 0, remaining: 31, percent: 0, complete: false }],
    }),
    component('souls', 0, 2, { abiding: 0 }),
  ],
})
const report = () => ({
  conferences: [
    conference('ministries', 'Ministers', '2027-07-20', 60),
    conference('youth', 'Youth', '2027-08-31', 60),
    conference('general', 'General', '2027-12-14', 100),
  ],
  heroPercent: 0,
  overall: 0,
  assignments: [
    { key: 'messages', label: 'Messages', logged: 0, target: 100, remaining: 100, percent: 0, statusText: 'Not logged' },
  ],
  categories: [
    { name: 'Messages', done: 0, target: 100, pct: 0, percent: 0, rows: [{ key: 'general', logged: 0, target: 100, p: 0, percent: 0 }] },
  ],
})
const msg = (data, key) =>
  data.conferences.find((c) => c.key === key).components.find((c) => c.key === 'messages')

test('optimistic messages: 2 logged in Dec 2026 => General 2/100 2%, Ministers/Youth 2/60, dashboard moves', () => {
  let data = report()
  data = applyReportDelta(data, 'messages', countDelta(1, '2026-12-20T10:00:00Z'))
  data = applyReportDelta(data, 'messages', countDelta(1, '2026-12-21T10:00:00Z'))
  assert.deepEqual(
    (({ logged, target, percent }) => ({ logged, target, percent }))(msg(data, 'general')),
    { logged: 2, target: 100, percent: 2 },
  )
  assert.equal(msg(data, 'ministries').logged, 2)
  assert.equal(msg(data, 'ministries').target, 60)
  assert.equal(msg(data, 'youth').logged, 2)
  assert.equal(msg(data, 'youth').target, 60)
  // Dashboard hero/conference/assignment/category all move.
  assert.equal(data.heroPercent, 0.3)
  assert.equal(data.conferences.find((c) => c.key === 'general').percent, 0.3)
  assert.equal(data.assignments[0].statusText, '2%')
  assert.equal(data.assignments[0].logged, 2)
  assert.equal(data.categories[0].done, 2)
  // Rollback (inverse delta) restores zero everywhere.
  data = applyReportDelta(data, 'messages', countDelta(-1, '2026-12-21T10:00:00Z'))
  data = applyReportDelta(data, 'messages', countDelta(-1, '2026-12-20T10:00:00Z'))
  assert.equal(msg(data, 'general').logged, 0)
  assert.equal(data.heroPercent, 0)
  assert.equal(data.assignments[0].statusText, 'Not logged')
})

test('optimistic messages summary: counts before conference start, not future', () => {
  const summary = {
    totalLogged: 0,
    conferences: [
      { key: 'ministries', label: 'Ministers', logged: 0, target: 60, remaining: 60, percent: 0, startDate: '2027-07-20' },
      { key: 'general', label: 'General', logged: 0, target: 100, remaining: 100, percent: 0, startDate: '2027-12-14' },
    ],
  }
  const next = applyMessagesSummaryDelta(summary, 2, '2026-12-21T10:00:00Z')
  assert.equal(next.totalLogged, 2)
  assert.equal(next.conferences[1].logged, 2)
  assert.equal(next.conferences[1].percent, 2)
  assert.equal(next.conferences[0].logged, 2)
})

test('optimistic prayer: credited delta respects the per-day cap', () => {
  const before = [{ id: 'a', seconds: 3600, date: '2026-12-20T06:00:00Z' }]
  const entry = { id: 'b', seconds: 3600, date: '2026-12-20T18:00:00Z' }
  // Already at the 60-min daily cap: extra hour credits 0, raw moves.
  let data = report()
  data.conferences.forEach((c) => {
    const p = c.components.find((x) => x.key === 'prayers')
    p.logged = 60; p.percent = 0; p.hoursPrayed = 1; p.rawHoursPrayed = 1
  })
  data = applyReportDelta(data, 'prayers', prayerDelta(before, entry, 1))
  const general = data.conferences.find((c) => c.key === 'general')
    .components.find((c) => c.key === 'prayers')
  assert.equal(general.logged, 60)
  assert.equal(general.rawHoursPrayed, 2)
  // A fresh day credits the full hour.
  const fresh = { id: 'c', seconds: 3600, date: '2026-12-21T06:00:00Z' }
  data = applyReportDelta(data, 'prayers', prayerDelta(before, fresh, 1))
  const after = data.conferences.find((c) => c.key === 'general')
    .components.find((c) => c.key === 'prayers')
  assert.equal(after.logged, 120)
  assert.equal(after.hoursPrayed, 2)
})

test('optimistic books/bible: required title and chapter deltas move KPI, unmark reverses', () => {
  let data = report()
  data = applyReportDelta(
    data,
    'books',
    booksDelta('Faith in God that Gives Success and Victory to the Righteous', 1),
  )
  const books = data.conferences.find((c) => c.key === 'general')
    .components.find((c) => c.key === 'books')
  assert.equal(books.logged, 1)
  assert.equal(books.percent, 11)
  // Non-required book does not move the 2027 KPI.
  data = applyReportDelta(data, 'books', booksDelta('Some Other Book', 1))
  assert.equal(
    data.conferences.find((c) => c.key === 'general').components.find((c) => c.key === 'books').logged,
    1,
  )
  data = applyReportDelta(data, 'bible', bibleDelta({ book: 'Proverbs', completed: true }))
  const bible = data.conferences.find((c) => c.key === 'general')
    .components.find((c) => c.key === 'bible')
  assert.equal(bible.logged, 31)
  assert.equal(bible.books[0].complete, true)
  data = applyReportDelta(data, 'bible', bibleDelta({ book: 'Proverbs', completed: false }))
  assert.equal(
    data.conferences.find((c) => c.key === 'general').components.find((c) => c.key === 'bible').logged,
    0,
  )
})

test('optimistic bible assignment milestones move with chapter marks', () => {
  const assignment = {
    logged: 0, remaining: 222, percent: 0,
    milestones: [{
      key: 'general', logged: 0, target: 222, remaining: 222, percent: 0,
      books: [{ name: 'Proverbs', chapters: 31, done: 0, remaining: 31, percent: 0, complete: false }],
    }],
  }
  const next = applyBibleAssignmentDelta(assignment, { book: 'Proverbs', chapterDelta: 1 })
  assert.equal(next.milestones[0].logged, 1)
  assert.equal(next.logged, 1)
  assert.equal(next.milestones[0].books[0].done, 1)
})

test('offline queue: dedupe by idempotency key, queueable set-state writes', async () => {
  const store = new Map()
  globalThis.window = {
    localStorage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: (k) => store.delete(k),
    },
    dispatchEvent: () => {},
    CustomEvent: class { constructor(type) { this.type = type } },
  }
  globalThis.CustomEvent = globalThis.window.CustomEvent
  const queue = await import('../src/lib/offlineQueue.js')
  assert.equal(queue.isQueueable('POST', '/messages', {}), true)
  assert.equal(queue.isQueueable('POST', '/bible/progress', {}), true)
  assert.equal(queue.isQueueable('POST', '/books/b1/complete', { completed: true }), true)
  assert.equal(queue.isQueueable('PATCH', '/books/b1/progress', { percent: 100 }), true)
  assert.equal(queue.isQueueable('PATCH', '/books/b1/progress', { page: 3, percent: 40 }), false)
  assert.equal(queue.isQueueable('PUT', '/souls/s1', { tag: 'standing' }), true)
  assert.equal(queue.isQueueable('DELETE', '/messages/m1', undefined), false)

  const item = { id: 'key-1', method: 'POST', path: '/messages', body: { title: 'A' }, userId: 'u1' }
  assert.equal(queue.enqueue(item), true)
  assert.equal(queue.enqueue(item), false) // duplicate key never queues twice
  assert.equal(queue.pendingFor('u1').length, 1)
  assert.equal(queue.isQueued('key-1'), true)
  queue.removeQueued('key-1')
  assert.equal(queue.pendingFor('u1').length, 0)
})

test('optimistic rollback: snapshot restores KPI + list exactly on failure', async () => {
  const { beginOptimistic, rollbackOptimistic, applyKpiDelta, KPI_PREFIXES } =
    await import('../src/api/optimistic.js')
  const store = new Map()
  const keyOf = (k) => JSON.stringify(k)
  const queryClient = {
    cancelQueries: async () => {},
    getQueriesData: ({ queryKey }) =>
      [...store.entries()]
        .filter(([k]) => k.startsWith(keyOf(queryKey).slice(0, -1)))
        .map(([k, v]) => [JSON.parse(k), v]),
    setQueryData: (key, value) => {
      const next = typeof value === 'function' ? value(store.get(keyOf(key))) : value
      store.set(keyOf(key), next)
    },
    setQueriesData: ({ queryKey }, updater) => {
      for (const [key, data] of queryClient.getQueriesData({ queryKey })) {
        store.set(keyOf(key), updater(data))
      }
    },
  }
  store.set(keyOf(['messages']), { entries: [], summary: { totalLogged: 0, conferences: [] } })
  store.set(keyOf(['reports', 'summary']), report())
  const context = await beginOptimistic(
    queryClient,
    [['messages'], ...KPI_PREFIXES],
    () => {
      queryClient.setQueryData(['messages'], (old) => ({
        entries: [{ id: 'temp', title: 'A' }],
        summary: { totalLogged: 1, conferences: [] },
      }))
      applyKpiDelta(queryClient, 'messages', countDelta(1, '2026-12-20T10:00:00Z'))
    },
  )
  assert.equal(msg(store.get(keyOf(['reports', 'summary'])), 'general').logged, 1)
  rollbackOptimistic(queryClient, context, new Error('Server said no'))
  assert.equal(msg(store.get(keyOf(['reports', 'summary'])), 'general').logged, 0)
  assert.deepEqual(store.get(keyOf(['messages'])).entries, [])
})

test('optimistic leaders commentary: ticking a book complete adds to conference %', () => {
  const data = {
    conferences: [{
      key: 'general', label: 'General', startDate: '2027-12-14', percent: 0,
      components: [
        component('bible', 0, 222, { books: [{ name: 'Proverbs', chapters: 31, done: 0, remaining: 31, percent: 0, complete: false }] }),
        component('commentary', 0, 222, { books: [{ name: 'Proverbs', chapters: 31, done: 0, remaining: 31, percent: 0, complete: false }] }),
      ],
    }],
    heroPercent: 0,
    overall: 0,
    assignments: [{ key: 'commentary', label: 'Bible Commentary (leaders)', logged: 0, target: 222, remaining: 222, percent: 0, statusText: 'Not logged' }],
    categories: [{ name: 'Bible Commentary', done: 0, target: 222, pct: 0, percent: 0, rows: [{ key: 'general', logged: 0, target: 222, p: 0, percent: 0 }] }],
  }
  const next = applyReportDelta(data, 'commentary', bibleDelta({ book: 'Proverbs', completed: true }, 'commentary'))
  const general = next.conferences[0]
  const commentary = general.components.find((c) => c.key === 'commentary')
  assert.equal(commentary.logged, 31)
  assert.equal(commentary.percent, 14)
  assert.equal(commentary.books[0].complete, true)
  // Bible component untouched; conference + hero % move optimistically.
  assert.equal(general.components.find((c) => c.key === 'bible').logged, 0)
  assert.equal(general.percent, 7)
  assert.equal(next.heroPercent, 7)
  assert.equal(next.assignments[0].logged, 31)
  // Unticking reverses it.
  const back = applyReportDelta(next, 'commentary', bibleDelta({ book: 'Proverbs', completed: false }, 'commentary'))
  assert.equal(back.conferences[0].components.find((c) => c.key === 'commentary').logged, 0)
  assert.equal(back.conferences[0].percent, 0)
})
