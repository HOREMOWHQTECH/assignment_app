// What signing out must remove from this device: the session token, the
// account's offline queue, saved reading positions/highlights and any
// other account-scoped horemow-* keys. Device preferences that carry no
// account data (theme, reader font/theme, speech voice) stay,
// so the next sign-in on this device keeps its look and feel.
const KEEP_KEYS = new Set([
  'horemow-theme',
  'horemow-reader-theme',
  'horemow-reader-font-size',
  'horemow-reader-dropcap',
])

export function isAccountStorageKey(key) {
  if (!key || KEEP_KEYS.has(key)) return false
  return key.startsWith('horemow-') || key === 'hl-mode'
}

// Remove every account key from a Storage-like object. Returns the keys
// removed (for tests / diagnostics). Never throws: private-mode storage
// must not block signing out.
export function clearAccountStorage(storage) {
  const removed = []
  try {
    const keys = []
    for (let i = 0; i < storage.length; i += 1) keys.push(storage.key(i))
    for (const key of keys) {
      if (isAccountStorageKey(key)) {
        storage.removeItem(key)
        removed.push(key)
      }
    }
  } catch { /* storage unavailable */ }
  return removed
}
