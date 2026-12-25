import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aggregatePercent,
  canAccessAudiences,
  eligibleAudiences,
  escapeRegExp,
  memberFilter,
  mergeConfig,
  messageConferenceSummary,
  passwordProblem,
  scopeFilter,
  sniffFile,
  targetPercent,
  visibleConferenceKeys,
} from '../lib/guards.js'

test('empty-scope overseer matches nobody, sentinel cannot be overwritten', () => {
  const me = { _id: 'me', role: 'overseer', country: '', state: '', zone: '' }
  assert.deepEqual(scopeFilter(me), { _id: null })
  const filter = memberFilter(me)
  assert.ok(Array.isArray(filter.$and))
  assert.deepEqual(filter.$and[0], { _id: null })
  assert.deepEqual(filter.$and[1], { _id: { $ne: 'me' } })
})

test('zone scope is anchored, not substring', () => {
  const me = { _id: 'me', role: 'overseer', zone: 'Nyanya (acting)' }
  const { zone } = scopeFilter(me)
  const re = new RegExp(zone.$regex, 'i')
  assert.ok(re.test('Nyanya Zone'))
  assert.ok(!re.test('New Nyanya Zone'))
  assert.ok(!re.test('Nyanyaville'))
})

test('women conference only for female users and admins', () => {
  assert.ok(!visibleConferenceKeys({ gender: 'male', role: 'leader' }).includes('women'))
  assert.ok(!visibleConferenceKeys({ gender: '', role: 'member' }).includes('women'))
  assert.ok(visibleConferenceKeys({ gender: 'female', role: 'member' }).includes('women'))
  assert.ok(visibleConferenceKeys({ gender: 'male', role: 'admin' }).includes('women'))
})

test('audience eligibility by real gender/role/event', () => {
  assert.deepEqual(eligibleAudiences({ gender: 'male', role: 'member', event: '' }), ['general'])
  assert.ok(canAccessAudiences({ gender: 'female', role: 'member' }, ['women']))
  assert.ok(!canAccessAudiences({ gender: 'male', role: 'member' }, ['women']))
  assert.ok(canAccessAudiences({ gender: 'male', role: 'leader' }, ['ministries']))
  assert.ok(!canAccessAudiences({ gender: 'male', role: 'member' }, ['ministries']))
  assert.ok(canAccessAudiences({ gender: 'male', role: 'member', event: 'youth' }, ['youth']))
  assert.ok(canAccessAudiences({ gender: 'male', role: 'member' }, [])) // legacy = general
})

test('conference percent: logged/target, missing target is null (dash)', () => {
  assert.equal(targetPercent(0, 100), 0)
  assert.equal(targetPercent(50, 100), 50)
  assert.equal(targetPercent(150, 100), 100)
  assert.equal(targetPercent(10, 0), null)
  assert.equal(targetPercent(0, 0), null)
})

test('hero aggregate sums only conferences with targets, capped per row', () => {
  assert.equal(aggregatePercent([{ logged: 10, target: 0 }]), null)
  assert.equal(aggregatePercent([
    { logged: 50, target: 100 },
    { logged: 200, target: 100 },
    { logged: 999, target: 0 },
  ]), 75)
})

test('mergeConfig drops proto keys and unknown keys', () => {
  const merged = mergeConfig(
    { general: 0, nested: { a: 1 } },
    JSON.parse('{"general":5,"evil":1,"__proto__":{"x":1},"nested":{"a":2,"constructor":3}}'),
  )
  assert.deepEqual(merged, { general: 5, nested: { a: 2 } })
  assert.equal({}.x, undefined)
})

test('sniffFile uses magic bytes, not names', () => {
  assert.equal(sniffFile(Buffer.from('%PDF-1.7 rest')).kind, 'pdf')
  assert.equal(sniffFile(Buffer.from([0xff, 0xd8, 0xff, 0xe0])).mime, 'image/jpeg')
  assert.equal(sniffFile(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d])).mime, 'image/png')
  assert.equal(sniffFile(Buffer.from('<html><script>')), null)
  assert.equal(sniffFile(Buffer.alloc(0)), null)
})

test('escapeRegExp and password minimum 8', () => {
  assert.equal(escapeRegExp('a.*b'), 'a\\.\\*b')
  assert.ok(passwordProblem('1234567'))
  assert.equal(passwordProblem('12345678'), '')
})

test('message summary: counts toward all applicable, women only when applicable', () => {
  const benchmarks = { general: 10, women: 5, ministries: 4, youth: 0 }
  const man = messageConferenceSummary({ gender: 'male', role: 'leader' }, benchmarks, 3)
  assert.deepEqual(man.map((c) => c.key), ['general', 'ministries', 'youth'])
  assert.deepEqual(man.map((c) => c.logged), [3, 3, 3])
  assert.deepEqual(man.map((c) => c.remaining), [7, 1, 0])
  assert.equal(man[2].percent, null)
  const woman = messageConferenceSummary({ gender: 'female', role: 'member' }, benchmarks, 0)
  assert.deepEqual(woman.map((c) => c.key), ['general', 'women', 'ministries', 'youth'])
  assert.equal(woman[0].percent, 0)
})
