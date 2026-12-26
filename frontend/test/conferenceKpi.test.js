import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assignmentStatusText, componentKpiRows } from '../src/lib/conferenceKpi.js'

const conferences = [
  {
    key: 'ministries',
    label: 'Ministers',
    components: [
      { key: 'bible', logged: 10, target: 117, remaining: 107, percent: 9, rangeLabel: 'Proverbs–Isaiah' },
      { key: 'books', logged: 1, target: 6, remaining: 5, percent: 17 },
    ],
  },
  { key: 'general', label: 'General', components: [] },
]

test('componentKpiRows: completed/target/left/% per conference, missing component skipped', () => {
  assert.deepEqual(componentKpiRows(conferences, 'bible', (e) => e.rangeLabel), [
    {
      key: 'ministries', label: 'Ministers', logged: 10, target: 117,
      remaining: 107, percent: 9, detail: 'Proverbs–Isaiah',
    },
  ])
  assert.deepEqual(componentKpiRows(null, 'books'), [])
  assert.equal(componentKpiRows(conferences, 'books')[0].detail, '')
})

test('assignmentStatusText: Not logged, then capped percent only', () => {
  assert.equal(assignmentStatusText(0, 0), 'Not logged')
  assert.equal(assignmentStatusText(0, null), 'Not logged')
  assert.equal(assignmentStatusText(3, 50), '50%')
  assert.equal(assignmentStatusText(3, 140), '100%')
  assert.equal(assignmentStatusText(3, null), 'Logged')
})
