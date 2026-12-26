import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  computeConferenceKpis,
  effectiveTags,
  goalMessage,
  overallAssignmentPercent,
  normalizeLegacyConfig,
} from '../lib/kpi.js'
import { CONFIG_DEFAULTS } from '../constants/defaults.js'

test('legacy config: ministers/minister/woman aliases and numeric strings', () => {
  assert.deepEqual(
    normalizeLegacyConfig('benchmarks', { ministers: '10', woman: 5, general: '2', youth: 0 }),
    { ministries: 10, women: 5, general: 2, youth: 0 },
  )
  assert.deepEqual(
    normalizeLegacyConfig('soul-targets', { minister: '3' }),
    { ministries: 3 },
  )
  // Canonical key wins over an alias in the same doc.
  assert.deepEqual(
    normalizeLegacyConfig('benchmarks', { ministers: 10, ministries: 4 }),
    { ministries: 4 },
  )
  // Nothing numeric -> nothing invented.
  assert.deepEqual(normalizeLegacyConfig('benchmarks', { general: 'soon' }), {})
  assert.deepEqual(normalizeLegacyConfig('benchmarks', null), {})
})

test('legacy event-targets: number, object forms, singular roles, date aliases', () => {
  assert.deepEqual(normalizeLegacyConfig('event-targets', { general: 600 }), {
    general: { startDate: '', endDate: '', leaders: 600, members: 600 },
  })
  assert.deepEqual(normalizeLegacyConfig('event-targets', { woman: { target: '300' } }), {
    women: { startDate: '', endDate: '', leaders: 300, members: 300 },
  })
  for (const field of ['value', 'goal', 'minutes', 'prayerMinutes']) {
    assert.equal(
      normalizeLegacyConfig('event-targets', { youth: { [field]: 120 } }).youth.members,
      120,
    )
  }
  assert.deepEqual(
    normalizeLegacyConfig('event-targets', {
      ministers: { leader: '900', member: 600, start: '2026-12-01', end: '2026-12-31' },
    }),
    { ministries: { startDate: '2026-12-01', endDate: '2026-12-31', leaders: 900, members: 600 } },
  )
  // Role-specific overrides the generic target for that role only.
  assert.deepEqual(
    normalizeLegacyConfig('event-targets', { general: { target: 100, leader: 200 } }).general,
    { startDate: '', endDate: '', leaders: 200, members: 100 },
  )
  assert.deepEqual(
    normalizeLegacyConfig('prayer-targets', { leader: '60', member: 30 }),
    { leaders: 60, members: 30 },
  )
})

test('effectiveTags: untagged counts as general, aliases normalize', () => {
  assert.deepEqual(effectiveTags({}), ['general'])
  assert.deepEqual(effectiveTags({ events: [] }), ['general'])
  assert.deepEqual(effectiveTags({ events: ['ministers', 'woman'] }), ['ministries', 'women'])
  assert.deepEqual(effectiveTags({ audiences: ['youth'] }), ['youth'])
})

const NOW = new Date('2026-12-15T12:00:00.000Z')

test('KPI aggregates all Admin sources per conference, percent averages capped components', () => {
  const [general] = computeConferenceKpis({
    visibleKeys: ['general'],
    prayerRole: 'members',
    eventTargets: { general: { startDate: '2026-12-01', endDate: '2026-12-31', leaders: 0, members: 100 } },
    benchmarks: { general: 4 },
    soulTargets: { general: 2 },
    fastingTargets: { general: 2 },
    sessions: [
      { minutes: 50, date: '2026-12-10' },
      { minutes: 500, date: '2026-11-01' }, // outside period
    ],
    messages: [
      { date: '2026-12-02', audiences: ['youth'] }, // all messages count in period
      { date: '2026-12-03' },
      { date: '2026-11-03' }, // outside period
    ],
    souls: [
      { date: '2026-12-05' }, // untagged = general
      { date: '2026-12-06', events: ['general'] },
      { date: '2026-12-07', events: ['youth'] }, // tagged elsewhere
    ],
    fasts: [
      { date: '2026-12-08', events: ['general'] },
      { date: '2026-11-08', events: ['general'] }, // outside period
    ],
    now: NOW,
  })
  assert.deepEqual(
    general.components.map((c) => [c.key, c.logged, c.target, c.remaining, c.percent]),
    [
      ['prayers', 50, 100, 50, 50],
      ['messages', 2, 4, 2, 50],
      ['souls', 2, 2, 0, 100],
      ['fasting', 1, 2, 1, 50],
    ],
  )
  assert.equal(general.percent, 63) // avg(50,50,100,50)=62.5 -> 63
  assert.equal(general.logged, 55)
  assert.equal(general.target, 108)
  assert.equal(general.remaining, 53)
  assert.equal(general.completed, false)
})

test('KPI: prayer target falls back to other role; fasting uses current month without period', () => {
  const [ministries] = computeConferenceKpis({
    visibleKeys: ['ministries'],
    prayerRole: 'members',
    eventTargets: { ministers: { leader: 200, member: 0 } },
    benchmarks: {},
    soulTargets: {},
    fastingTargets: { ministers: '2' },
    sessions: [{ minutes: 100, date: '2026-06-01' }],
    fasts: [
      { date: '2026-12-03', events: ['ministries'] },
      { date: '2026-11-30', events: ['ministries'] }, // last month
      { date: '2026-12-04', events: ['general'] }, // other conference
    ],
    now: NOW,
  })
  const prayers = ministries.components.find((c) => c.key === 'prayers')
  assert.equal(prayers.target, 200)
  assert.equal(prayers.role, 'leaders')
  assert.equal(prayers.percent, 50)
  const fasting = ministries.components.find((c) => c.key === 'fasting')
  assert.deepEqual([fasting.logged, fasting.target, fasting.percent], [1, 2, 50])
  // Messages/souls have no Admin target: excluded from the average, not 0%.
  assert.equal(ministries.percent, 50)
})

test('KPI percent is null only when no component has a target', () => {
  const conferences = computeConferenceKpis({
    visibleKeys: ['general', 'ministries', 'youth'],
    prayerRole: 'members',
    eventTargets: {},
    benchmarks: { general: 2 },
    soulTargets: {},
    fastingTargets: {},
    messages: [{ date: '2026-12-01' }],
    now: NOW,
  })
  assert.deepEqual(conferences.map((c) => c.key), ['general', 'ministries', 'youth'])
  assert.equal(conferences[0].percent, 50)
  assert.equal(conferences[1].percent, null)
  assert.equal(conferences[1].percent, null)
})

test('overallAssignmentPercent: equal-weighted six components, capped, untargeted excluded', () => {
  const components = [
    { key: 'prayers', percent: 50 },
    { key: 'fasting', percent: 100 },
    { key: 'books', percent: 0 },
    { key: 'messages', percent: 25 },
    { key: 'bible', percent: 75 },
    { key: 'souls', percent: null }, // no target: excluded, not 0
    { key: 'commentary', percent: 100 }, // not an overall component
  ]
  assert.equal(overallAssignmentPercent(components), 50)
  // Over-target components cap at 100 before averaging.
  assert.equal(
    overallAssignmentPercent([
      { key: 'prayers', percent: 250 },
      { key: 'souls', percent: 0 },
    ]),
    50,
  )
  assert.equal(overallAssignmentPercent([{ key: 'souls', percent: null }]), null)
  assert.equal(overallAssignmentPercent([]), null)
  assert.equal(overallAssignmentPercent(null), null)
})

test('goalMessage: below-50 line only under 50%', () => {
  assert.equal(goalMessage(null), '')
  assert.equal(goalMessage(undefined), '')
  assert.equal(goalMessage(0), 'Goal score below 50%')
  assert.equal(goalMessage(49), 'Goal score below 50%')
  assert.equal(goalMessage(50), '')
  assert.equal(goalMessage(100), '')
})

test('config defaults invent no targets', () => {
  assert.deepEqual(Object.values(CONFIG_DEFAULTS['fasting-targets']), [0, 0, 0, 0])
  assert.deepEqual(Object.values(CONFIG_DEFAULTS.benchmarks), [0, 0, 0, 0])
})
