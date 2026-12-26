import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearAccountStorage, isAccountStorageKey } from '../src/lib/sessionCleanup.js'

function fakeStorage(entries) {
  const map = new Map(Object.entries(entries))
  return {
    get length() { return map.size },
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => map.delete(k),
    has: (k) => map.has(k),
  }
}

test('sign-out cleanup removes session/account keys, keeps device prefs', () => {
  const storage = fakeStorage({
    'horemow-token': 'secret',
    'horemow-offline-queue': '[]',
    'horemow-reader-pos:book1': '{}',
    'horemow-reader-hl:book1': '[]',
    'hl-mode': '1',
    'horemow-theme': 'dark',
    'horemow-reader-font-size': '19',
    'horemow-book-view': 'text',
    unrelated: 'keep',
  })
  const removed = clearAccountStorage(storage)
  assert.deepEqual(removed.sort(), [
    'hl-mode',
    'horemow-book-view',
    'horemow-offline-queue',
    'horemow-reader-hl:book1',
    'horemow-reader-pos:book1',
    'horemow-token',
  ])
  assert.equal(storage.has('horemow-theme'), true)
  assert.equal(storage.has('horemow-reader-font-size'), true)
  assert.equal(storage.has('unrelated'), true)
})

test('account key matcher is exact about what stays', () => {
  assert.equal(isAccountStorageKey('horemow-token'), true)
  assert.equal(isAccountStorageKey('horemow-theme'), false)
  assert.equal(isAccountStorageKey('other-app'), false)
  assert.equal(isAccountStorageKey(null), false)
})
