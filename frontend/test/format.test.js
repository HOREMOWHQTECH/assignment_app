import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pctText, withSuffix } from '../src/lib/format.js'

test('missing percent is a dash, real zero stays 0%', () => {
  assert.equal(pctText(null), '—')
  assert.equal(pctText(undefined), '—')
  assert.equal(pctText(0), '0%')
  assert.equal(pctText(42), '42%')
})

test('chapter/zone suffixes are not doubled', () => {
  assert.equal(withSuffix('Ado', 'Chapter'), 'Ado Chapter')
  assert.equal(withSuffix('Ado Chapter', 'Chapter'), 'Ado Chapter')
  assert.equal(withSuffix('', 'Zone'), '')
})
