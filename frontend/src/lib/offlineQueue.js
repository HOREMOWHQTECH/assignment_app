// Offline mutation queue (web parity with mobile): log creates made
// offline are kept on this device, scoped to the account, and replayed
// with a stable Idempotency-Key so the server never duplicates them.
// Set-state writes (book complete/progress, Bible chapter/book marks,
// soul edits) queue too: replaying them in order is safe and the
// backend Idempotency-Key record stops a replay re-applying.
const KEY = 'horemow-offline-queue'
export const QUEUEABLE = ['/messages', '/souls', '/prayer/sessions', '/fasting/entries', '/logs', '/bible/progress']

export function isQueueable(method, path, body) {
  if (method === 'POST' && QUEUEABLE.includes(path)) return true
  // Mark a book completed/uncompleted (set-state).
  if (method === 'POST' && /^\/books\/[^/]+\/complete$/.test(path)) return true
  // Book progress only when it changes completion (read-to-100% /
  // explicit completed) — plain page turns are not queued, so the
  // queue never floods with reading positions.
  if (
    method === 'PATCH' &&
    /^\/books\/[^/]+\/progress$/.test(path) &&
    body &&
    (body.completed !== undefined || Number(body.percent) >= 100)
  ) {
    return true
  }
  // Soul edit (set-state patch).
  if (method === 'PUT' && /^\/souls\/[^/]+$/.test(path)) return true
  return false
}

export function readQueue() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch { return [] }
}
function writeQueue(list) {
  try { window.localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* private mode */ }
  window.dispatchEvent(new CustomEvent('horemow-offline-queue'))
}
export function enqueue(item) {
  const list = readQueue()
  // Same Idempotency-Key already queued: never queue a duplicate.
  if (list.some((entry) => entry.id === item.id)) return false
  list.push(item)
  writeQueue(list)
  return true
}
export function removeQueued(id) {
  writeQueue(readQueue().filter((i) => i.id !== id))
}
export function isQueued(id) {
  return readQueue().some((i) => i.id === id)
}
export function clearQueueFor(userId) {
  writeQueue(readQueue().filter((i) => i.userId !== userId))
}
export function pendingFor(userId) {
  return readQueue().filter((i) => i.userId === userId)
}
