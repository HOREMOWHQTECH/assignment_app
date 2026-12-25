import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayStreak } from '../src/lib/streak.js'

const now = new Date(2026, 11, 26, 10, 0, 0)
const day = (offset) => new Date(2026, 11, 26 - offset, 8, 0, 0).toISOString()

test('dayStreak counts consecutive logged days ending today', () => {
  assert.equal(dayStreak([day(0), day(1), day(2), day(4)], now), 3)
  assert.equal(dayStreak([day(0), day(0), day(1)], now), 2)
})

test('dayStreak stays alive from yesterday, dies after a missed day', () => {
  assert.equal(dayStreak([day(1), day(2)], now), 2)
  assert.equal(dayStreak([day(2), day(3)], now), 0)
  assert.equal(dayStreak([], now), 0)
  assert.equal(dayStreak(['not-a-date'], now), 0)
})
