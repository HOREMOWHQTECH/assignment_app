import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bibleRange,
  computeTargets2027,
  derivedFastingTarget,
  derivedSoulTarget,
  prayerDateProblem,
  prayerDays,
  prayerTargetMinutes,
  resolveTargets2027,
  titleMatches,
} from '../lib/targets2027.js'
import { TARGETS_2027_DEFAULTS } from '../constants/targets2027.js'
import { seedConfigDefaults } from '../scripts/seed.js'

const config = resolveTargets2027(null)
const NOW = new Date('2027-03-01T12:00:00.000Z')
const component = (conference, key) => conference.components.find((c) => c.key === key)

test('prayer days: 1 Jan 2027 through day before conference start, inclusive', () => {
  assert.equal(prayerDays('2027-01-01', '2027-04-06'), 95) // Women: Jan 1–Apr 5
  assert.equal(prayerDays('2027-01-01', '2027-07-20'), 200) // Ministers
  assert.equal(prayerDays('2027-01-01', '2027-08-31'), 242) // Youth
  assert.equal(prayerDays('2027-01-01', '2027-12-14'), 347) // General, not 365
  assert.equal(prayerDays('2027-01-01', '2027-01-01'), 0)
  assert.equal(prayerDays('2027-01-02', '2027-01-01'), 0)
})

test('prayer targets: member 1h/day, leader 1.5h/day', () => {
  assert.equal(prayerTargetMinutes(config, 'women', 'members').targetMinutes, 95 * 60)
  assert.equal(prayerTargetMinutes(config, 'women', 'leaders').targetMinutes, 95 * 90)
  assert.equal(prayerTargetMinutes(config, 'general', 'members').targetMinutes, 347 * 60)
  assert.equal(prayerTargetMinutes(config, 'general', 'leaders').targetMinutes, 347 * 90)
})

test('fasting derives twice a month pro-rated per conference period', () => {
  assert.equal(derivedFastingTarget(config, 'women'), 6) // Jan–Mar full, Apr 1–5 rounds to 0
  assert.equal(derivedFastingTarget(config, 'ministries'), 13) // Jan–Jun + Jul 1–19 → 1
  assert.equal(derivedFastingTarget(config, 'youth'), 16) // Jan–Jul + Aug 1–30 → 2
  assert.equal(derivedFastingTarget(config, 'general'), 23) // Jan–Nov + Dec 1–13 → 1
})

test('souls derive one per six months, capped at two a year', () => {
  assert.equal(derivedSoulTarget(config, 'women'), 0) // none due before April
  assert.equal(derivedSoulTarget(config, 'ministries'), 1)
  assert.equal(derivedSoulTarget(config, 'youth'), 1)
  assert.equal(derivedSoulTarget(config, 'general'), 2)
})

test('bible ranges: Proverbs–Song, Proverbs–Isaiah, Proverbs–Ezekiel', () => {
  assert.equal(bibleRange('Proverbs', 'Song of Solomon').chapters, 31 + 12 + 8)
  assert.equal(bibleRange('Proverbs', 'Isaiah').chapters, 31 + 12 + 8 + 66)
  assert.equal(bibleRange('Proverbs', 'Ezekiel').chapters, 31 + 12 + 8 + 66 + 52 + 5 + 48)
  assert.equal(bibleRange('Ezekiel', 'Proverbs').chapters, 0)
})

test('gender: man has no Women conference, woman does, admin sees all', () => {
  const man = computeTargets2027({ user: { role: 'member', gender: 'male' }, now: NOW })
  assert.deepEqual(man.conferences.map((c) => c.key), ['ministries', 'youth', 'general'])
  const woman = computeTargets2027({ user: { role: 'member', gender: 'female' }, now: NOW })
  assert.deepEqual(woman.conferences.map((c) => c.key), ['women', 'ministries', 'youth', 'general'])
  const admin = computeTargets2027({ user: { role: 'admin', gender: 'male' }, now: NOW })
  assert.equal(admin.conferences.length, 4)
})

test('role rates and hours prayed/left/percent per conference', () => {
  const sessions = [
    { minutes: 60, date: '2027-01-01T06:00:00Z' },
    { minutes: 180, date: '2027-01-02T06:00:00Z' }, // extra not banked over daily rate
    { minutes: 60, date: '2026-12-31T06:00:00Z' }, // before periodStart: logged prayer still counts
    { minutes: 60, date: '2027-04-06T06:00:00Z' }, // conference day: too late for Women
  ]
  const member = computeTargets2027({
    user: { role: 'member', gender: 'female' }, sessions, now: new Date('2027-04-10T00:00:00Z'),
  })
  const women = member.conferences.find((c) => c.key === 'women')
  assert.equal(women.prayer.hoursPrayed, 3) // Dec 31 + Jan 1 + capped Jan 2
  assert.equal(women.prayer.rawHoursPrayed, 5)
  assert.equal(women.prayer.targetHours, 95)
  assert.equal(women.prayer.hoursLeft, 92)
  assert.equal(women.prayer.percent, 3)
  // The April session does count toward General.
  const general = member.conferences.find((c) => c.key === 'general')
  assert.equal(general.prayer.hoursPrayed, 4)

  const leader = computeTargets2027({
    user: { role: 'leader', gender: 'female' }, sessions, now: new Date('2027-04-10T00:00:00Z'),
  })
  const leaderWomen = leader.conferences.find((c) => c.key === 'women')
  assert.equal(leaderWomen.prayer.targetHours, 142.5)
  assert.equal(leaderWomen.prayer.dailyMinutes, 90)
  assert.equal(leaderWomen.prayer.hoursPrayed, 3.5) // 60 + 60 + capped 90
})

test('milestones: books/messages/bible/fasting/souls per conference', () => {
  const result = computeTargets2027({ user: { role: 'member', gender: 'female' }, now: NOW })
  const byKey = Object.fromEntries(result.conferences.map((c) => [c.key, c]))
  assert.equal(component(byKey.women, 'books').target, 3)
  assert.equal(component(byKey.women, 'messages').target, 30)
  assert.equal(component(byKey.women, 'bible').target, 51)
  assert.deepEqual(component(byKey.women, 'books').requiredTitles, [
    'Understanding Witchcrafts and their activities in the Church',
    'Instructions to Women on Godly Living with any kind of Husband',
  ])
  assert.equal(component(byKey.ministries, 'books').target, 6)
  assert.equal(component(byKey.ministries, 'messages').target, 60)
  assert.equal(component(byKey.ministries, 'bible').target, 117)
  assert.equal(component(byKey.youth, 'books').target, 6)
  assert.equal(component(byKey.youth, 'messages').target, 60)
  assert.equal(component(byKey.general, 'books').target, 9) // all adult books
  assert.equal(component(byKey.general, 'messages').target, 100)
  assert.equal(component(byKey.general, 'bible').target, 222)
  assert.equal(component(byKey.general, 'fasting').target, 23)
  assert.equal(component(byKey.general, 'souls').target, 2)
})

test('youth audience follows the 10-book youth list', () => {
  const result = computeTargets2027({
    user: { role: 'member', gender: 'male', event: 'youth' }, now: NOW,
  })
  const general = result.conferences.find((c) => c.key === 'general')
  assert.equal(component(general, 'books').target, 10)
  assert.equal(result.audience, 'youth')
})

test('book completion matches library titles, required-before-Women tracked', () => {
  const books = [
    { id: 'b1', title: 'Understanding Witchcrafts and their activities in the Church' },
    { id: 'b2', title: 'Faith in God that Gives Success and Victory to the Righteous' },
    { id: 'b3', title: 'Some Other Book' },
  ]
  const result = computeTargets2027({
    user: { role: 'member', gender: 'female' },
    books,
    bookProgress: [
      { bookId: 'b1', completed: true },
      { bookId: 'b2', completed: true },
      { bookId: 'b3', completed: true },
    ],
    now: NOW,
  })
  const women = result.conferences.find((c) => c.key === 'women')
  assert.equal(component(women, 'books').logged, 2)
  assert.deepEqual(component(women, 'books').missingRequired, [
    'Instructions to Women on Godly Living with any kind of Husband',
  ])
  assert.equal(titleMatches('Man does not live in the righteousness of God for too long, Except…',
    'Man does not live in the righteousness of God for too long'), true)
})

test('future-dated prayer rejected, arrears allowed', () => {
  const now = new Date('2027-02-01T12:00:00Z')
  assert.match(prayerDateProblem('2027-02-02T00:00:00Z', now), /advance/)
  assert.equal(prayerDateProblem('2027-01-15T00:00:00Z', now), '')
  assert.equal(prayerDateProblem(undefined, now), '')
  assert.match(prayerDateProblem('not-a-date', now), /valid/)
})

test('admin override: custom dates/rates/targets win over defaults', () => {
  const custom = resolveTargets2027({
    prayerDailyMinutes: { members: 30 },
    conferences: { women: { startDate: '2027-05-01', messages: 10, fasting: 4, souls: 1 } },
  })
  assert.equal(custom.prayerDailyMinutes.members, 30)
  assert.equal(custom.prayerDailyMinutes.leaders, 90) // untouched default kept
  assert.equal(prayerDays(custom.periodStart, custom.conferences.women.startDate), 120)
  assert.equal(derivedFastingTarget(custom, 'women'), 4)
  assert.equal(derivedSoulTarget(custom, 'women'), 1)
  assert.equal(custom.conferences.women.messages, 10)
  assert.equal(custom.conferences.general.messages, 100)
})

test('seed is idempotent and never overwrites Admin custom values', async () => {
  const store = new Map()
  const fakeSetting = {
    async updateOne(filter, update, options) {
      assert.equal(options.upsert, true)
      assert.ok(update.$setOnInsert, 'seed must use $setOnInsert only')
      assert.equal(update.$set, undefined)
      if (!store.has(filter.key)) store.set(filter.key, structuredClone(update.$setOnInsert.value))
    },
  }
  await seedConfigDefaults(fakeSetting)
  assert.deepEqual(store.get('targets-2027'), TARGETS_2027_DEFAULTS)
  // Admin customises, then a redeploy re-seeds: custom value survives.
  store.get('targets-2027').conferences.women.startDate = '2027-05-01'
  await seedConfigDefaults(fakeSetting)
  assert.equal(store.get('targets-2027').conferences.women.startDate, '2027-05-01')
})

test('books KPI: short/generic titles never satisfy a required title', () => {
  assert.equal(titleMatches('Faith in God that Gives Success and Victory to the Righteous', 'Faith'), false)
  assert.equal(titleMatches('Evangelism the Second Touch', 'Evangelism'), false)
  assert.equal(titleMatches('Evangelism the Second Touch', 'Evangelism the Second Touch (Revised Edition)'), true)
})

test('books KPI: one completed book counts once, duplicates count once', () => {
  const result = computeTargets2027({
    user: { role: 'member', gender: 'female' },
    books: [
      { id: 'x1', title: 'Understanding Witchcrafts and their activities in the Church' },
      { id: 'x2', title: 'Understanding Witchcrafts and their activities in the Church' },
      { id: 'x3', title: 'Faith' },
    ],
    bookProgress: [
      { bookId: 'x1', completed: true },
      { bookId: 'x2', completed: true },
      { bookId: 'x3', completed: true },
    ],
    now: NOW,
  })
  const general = result.conferences.find((c) => c.key === 'general')
  assert.equal(component(general, 'books').logged, 1)
  assert.equal(component(general, 'books').target, 9)
})

test('books KPI: Women 3 must include the required-before-Women titles', () => {
  const done = (titles) => computeTargets2027({
    user: { role: 'member', gender: 'female' },
    books: titles.map((title, i) => ({ id: `w${i}`, title })),
    bookProgress: titles.map((_, i) => ({ bookId: `w${i}`, completed: true })),
    now: NOW,
  }).conferences.find((c) => c.key === 'women')
  const others = done([
    'Faith in God that Gives Success and Victory to the Righteous',
    'Evangelism the Second Touch',
    'Challenge of Children to Christian families',
  ])
  assert.equal(component(others, 'books').completedRequired, 3)
  assert.equal(component(others, 'books').logged, 1) // 2 specific titles still owed
  assert.equal(component(others, 'books').remaining, 2)
  assert.notEqual(component(others, 'books').percent, 100)
  const proper = done([
    'Understanding Witchcrafts and their activities in the Church',
    'Instructions to Women on Godly Living with any kind of Husband',
    'Evangelism the Second Touch',
  ])
  assert.equal(component(proper, 'books').logged, 3)
  assert.equal(component(proper, 'books').percent, 100)
  assert.deepEqual(component(proper, 'books').missingRequired, [])
})

test('books KPI: unmarking drops logged/percent; youth target stays 10', () => {
  const books = [{ id: 'y1', title: 'The key of Your Life is in Your Hand' }]
  const base = { user: { role: 'member', gender: 'male', event: 'youth' }, books, now: NOW }
  const marked = computeTargets2027({ ...base, bookProgress: [{ bookId: 'y1', completed: true }] })
  const unmarked = computeTargets2027({ ...base, bookProgress: [{ bookId: 'y1', completed: false }] })
  const g = (r) => component(r.conferences.find((c) => c.key === 'general'), 'books')
  assert.equal(g(marked).logged, 1)
  assert.equal(g(marked).target, 10)
  assert.equal(g(marked).percent, 10)
  assert.equal(g(unmarked).logged, 0)
  assert.equal(g(unmarked).percent, 0)
})

test('2 messages logged in Dec 2026 count: General 2/100 2%, Ministers/Youth 2/60', () => {
  // Chris screenshot regression: "2 logged" header but KPI cards
  // 0/100 and 0/60 because counting excluded pre-2027 entries.
  const messages = [
    { title: 'A', speaker: 'S', date: '2026-12-25T10:00:00Z' },
    { title: 'B', speaker: 'S', date: '2026-12-26T10:00:00Z' },
  ]
  const now = new Date('2026-12-26T12:00:00Z')
  const man = computeTargets2027({ user: { role: 'member', gender: 'male' }, messages, now })
  const byKey = Object.fromEntries(man.conferences.map((c) => [c.key, c]))
  assert.deepEqual(
    (({ logged, target, remaining, percent }) => ({ logged, target, remaining, percent }))(
      component(byKey.general, 'messages'),
    ),
    { logged: 2, target: 100, remaining: 98, percent: 2 },
  )
  for (const key of ['ministries', 'youth']) {
    assert.equal(component(byKey[key], 'messages').logged, 2, key)
    assert.equal(component(byKey[key], 'messages').target, 60, key)
    assert.equal(component(byKey[key], 'messages').percent, 3, key)
  }
  // Dashboard moves: conference % and the General overall (hero
  // formula) are above the empty baseline.
  const empty = computeTargets2027({ user: { role: 'member', gender: 'male' }, now })
  const emptyGeneral = empty.conferences.find((c) => c.key === 'general')
  assert.ok(byKey.general.percent > emptyGeneral.percent)
  assert.ok(byKey.ministries.percent > 0)
  // A woman also sees Women 2/30.
  const woman = computeTargets2027({
    user: { role: 'member', gender: 'female' }, messages, now,
  })
  const women = woman.conferences.find((c) => c.key === 'women')
  assert.equal(component(women, 'messages').logged, 2)
  assert.equal(component(women, 'messages').target, 30)
})

test('logged counts: fasting/souls before periodStart count; future and on/after start do not', () => {
  const result = computeTargets2027({
    user: { role: 'member', gender: 'female' },
    fasts: [{ date: '2026-12-20T00:00:00Z' }, { date: '2027-04-06T00:00:00Z' }],
    souls: [
      { date: '2026-12-21T00:00:00Z', tag: 'standing' },
      { date: '2027-01-01T00:00:00Z', tag: 'none' },
    ],
    messages: [
      { date: '2027-04-06T00:00:00Z' }, // Women start day: too late for Women
      { date: '2027-12-20T00:00:00Z' }, // future vs now: counts nowhere yet
    ],
    now: new Date('2027-05-01T00:00:00Z'),
  })
  const byKey = Object.fromEntries(result.conferences.map((c) => [c.key, c]))
  assert.equal(component(byKey.women, 'fasting').logged, 1)
  assert.equal(component(byKey.general, 'fasting').logged, 2)
  assert.equal(component(byKey.women, 'souls').logged, 2)
  assert.equal(component(byKey.women, 'souls').abiding, 1)
  assert.equal(component(byKey.women, 'messages').logged, 0)
  assert.equal(component(byKey.general, 'messages').logged, 1)
})
