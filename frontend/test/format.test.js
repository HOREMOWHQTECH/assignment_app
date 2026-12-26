import { test } from 'node:test'
import assert from 'node:assert/strict'
import { goalPointsText, pctText, pctTextOneDecimal, withSuffix } from '../src/lib/format.js'

test('missing percent is a dash, real zero stays 0%', () => {
  assert.equal(pctText(null), '—')
  assert.equal(pctText(undefined), '—')
  assert.equal(pctText(0), '0%')
  assert.equal(pctText(42), '42%')
})

test('dashboard percents always carry one decimal', () => {
  assert.equal(pctTextOneDecimal(20.3), '20.3%')
  assert.equal(pctTextOneDecimal(34), '34.0%')
  assert.equal(pctTextOneDecimal(0), '0.0%')
  assert.equal(pctTextOneDecimal(33.84), '33.8%')
  assert.equal(pctTextOneDecimal(null), '—')
  assert.equal(pctTextOneDecimal(undefined), '—')
})

test('goal line counts points to 50%, then reports it reached', () => {
  assert.equal(goalPointsText(20.3), '29.7 points to 50% goal')
  assert.equal(goalPointsText(0), '50.0 points to 50% goal')
  assert.equal(goalPointsText(49.96), '0.1 points to 50% goal')
  assert.equal(goalPointsText(50), '50% goal reached · 50.0 points to 100%')
  assert.equal(goalPointsText(87.5), '50% goal reached · 12.5 points to 100%')
  assert.equal(goalPointsText(100), '100% goal reached')
  assert.equal(goalPointsText(null), '')
})

test('chapter/zone suffixes are not doubled', () => {
  assert.equal(withSuffix('Ado', 'Chapter'), 'Ado Chapter')
  assert.equal(withSuffix('Ado Chapter', 'Chapter'), 'Ado Chapter')
  assert.equal(withSuffix('', 'Zone'), '')
})
