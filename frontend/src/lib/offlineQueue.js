// Offline mutation queue (web parity with mobile): log creates made
// offline are kept on this device, scoped to the account, and replayed
// with a stable Idempotency-Key so the server never duplicates them.
const KEY = 'horemow-offline-queue'
export const QUEUEABLE = ['/messages', '/souls', '/prayer/sessions', '/fasting/entries', '/logs']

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
  list.push(item)
  writeQueue(list)
}
export function removeQueued(id) {
  writeQueue(readQueue().filter((i) => i.id !== id))
}
export function clearQueueFor(userId) {
  writeQueue(readQueue().filter((i) => i.userId !== userId))
}
export function pendingFor(userId) {
  return readQueue().filter((i) => i.userId === userId)
}
