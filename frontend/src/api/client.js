// API client. Token lives in sessionStorage (cleared when the tab/browser
// closes), is refreshed by rotation before expiry, and every request has a
// timeout. Caller headers can never override Authorization/Content-Type.

import { enqueue, isQueueable, pendingFor, removeQueued } from '../lib/offlineQueue.js'
import { pdfBytesProblem } from '../lib/pdfOpen.js'

const TOKEN_KEY = 'horemow-token'
const DEFAULT_TIMEOUT_MS = 30_000
const REFRESH_WHEN_MS = 10 * 60 * 1000

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

export function getToken() {
  try {
    // One-time cleanup of the old localStorage token (forces re-login).
    window.localStorage.removeItem(TOKEN_KEY)
    return window.sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setToken(token) {
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token)
    else window.sessionStorage.removeItem(TOKEN_KEY)
    window.localStorage.removeItem(TOKEN_KEY)
  } catch { /* private mode */ }
}

export function clearToken() {
  setToken(null)
}

export const enc = (value) => encodeURIComponent(String(value))

function tokenSubject(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.sub || payload.id || ''
  } catch { return '' }
}

function tokenExpiryMs(token) {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.exp ? payload.exp * 1000 : 0
  } catch {
    return 0
  }
}

function apiBase() {
  const base = String(API_BASE_URL || '').replace(/\/$/, '')
  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)
  if (window.location.protocol === 'https:' && base.startsWith('http://') && !isLocal) {
    throw new ApiError('The API address is not secure (https required).', 0)
  }
  return base
}

async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || ''
  const text = await response.text().catch(() => '')
  if (!text) return {}
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(text)
    } catch {
      return { message: 'The server sent an unreadable response.' }
    }
  }
  return { message: text.slice(0, 300) }
}

function safeMessage(data, fallback) {
  const message = typeof data?.message === 'string' ? data.message.trim() : ''
  if (!message || /<[^>]+>/.test(message)) return fallback
  return message.slice(0, 300)
}

function withTimeout(signal, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    const error = new Error('The request timed out. Check your connection and try again.')
    error.name = 'TimeoutError'
    controller.abort(error)
  }, timeoutMs)
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason)
    else signal.addEventListener('abort', () => controller.abort(signal.reason), { once: true })
  }
  return { signal: controller.signal, done: () => clearTimeout(timer) }
}

let refreshPromise = null
async function refreshTokenIfNeeded(path) {
  const token = getToken()
  if (!token || path.startsWith('/auth/')) return
  const expiresAt = tokenExpiryMs(token)
  if (!expiresAt || expiresAt - Date.now() > REFRESH_WHEN_MS) return
  if (!refreshPromise) {
    refreshPromise = fetch(`${apiBase()}/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
      .then(async (response) => {
        const data = await parseResponse(response)
        if (response.ok && data.token) setToken(data.token)
        else if (response.status === 401) clearToken()
      })
      .catch(() => {})
      .finally(() => { refreshPromise = null })
  }
  await refreshPromise
}

async function request(path, { method = 'GET', body, formData, signal, headers = {}, timeoutMs = DEFAULT_TIMEOUT_MS, blob = false, noQueue = false } = {}) {
  await refreshTokenIfNeeded(path)
  const token = getToken()
  const safeHeaders = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!['authorization', 'content-type'].includes(key.toLowerCase())) safeHeaders[key] = value
  }
  // Logging writes carry a stable Idempotency-Key (the caller's
  // client mutation id when given, so the optimistic temp entry and
  // the offline-queue item share one id). A network failure queues
  // the write under that same key; replay can never duplicate it.
  const queueable = !noQueue && body !== undefined && isQueueable(method, path, body)
  const idempotencyKey =
    headers['Idempotency-Key'] ||
    (queueable
      ? window.crypto?.randomUUID
        ? window.crypto.randomUUID()
        : `web-${Date.now()}-${Math.random()}`
      : undefined)
  const timed = withTimeout(signal, timeoutMs)
  let response
  try {
    response = await fetch(`${apiBase()}${path}`, {
      method,
      signal: timed.signal,
      headers: {
        ...safeHeaders,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      ...(formData ? { body: formData } : {}),
    })
  } catch (error) {
    if (queueable && token && !signal?.aborted) {
      enqueue({
        id: idempotencyKey,
        method,
        path,
        body,
        userId: tokenSubject(token),
        createdAt: Date.now(),
      })
      return { queued: true, idempotencyKey }
    }
    if (error?.name === 'TimeoutError' && !signal?.aborted) {
      throw new ApiError('The request timed out. Check your connection and try again.', 0)
    }
    throw error
  } finally {
    timed.done()
  }

  if (blob && response.ok) return response
  const data = await parseResponse(response)
  if (!response.ok) {
    if (response.status === 401 && token) clearToken()
    throw new ApiError(safeMessage(data, `Request failed (${response.status})`), response.status, data)
  }
  return data
}

export function api(path, options = {}) {
  return request(path, options)
}

export function apiForm(path, formData, { method = 'POST', signal, headers } = {}) {
  return request(path, { method, formData, signal, headers, timeoutMs: 120_000 })
}

export async function apiBlob(path, { signal } = {}) {
  const response = await request(path, { signal, blob: true, timeoutMs: 60_000 })
  return response.blob()
}

// Protected PDFs are read in memory and validated before they reach the
// viewer. Progress is capped below 100% until the bytes are complete
// and validated, so the reader never sits at "Downloading 100%" while
// a truncated/corrupt file is still being judged. A stalled body read
// times out instead of hanging forever (the fetch timeout only covers
// receiving headers).
export async function apiPdf(path, { signal, onProgress } = {}) {
  const response = await request(path, { signal, blob: true, timeoutMs: 180_000 })
  const contentType = (response.headers.get('content-type') || '').toLowerCase()
  if (contentType.includes('text/html') || contentType.includes('application/json')) {
    throw new ApiError('The server did not send the book file. Please try again.', response.status)
  }

  let buffer
  if (response.body?.getReader) {
    const total = Number(response.headers.get('content-length')) || 0
    const reader = response.body.getReader()
    const chunks = []
    let received = 0
    try {
      for (;;) {
        let stallTimer = null
        const stall = new Promise((_, reject) => {
          stallTimer = setTimeout(() => {
            const error = new Error('The download stalled. Check your connection and try again.')
            error.name = 'TimeoutError'
            reject(error)
          }, 30_000)
        })
        let result
        try {
          result = await Promise.race([reader.read(), stall])
        } finally {
          clearTimeout(stallTimer)
        }
        const { done, value } = result
        if (done) break
        chunks.push(value)
        received += value.byteLength
        if (total > 0) onProgress?.(Math.min(0.99, received / total))
      }
    } catch (error) {
      try { await reader.cancel() } catch { /* already closed */ }
      throw error
    }
    if (total > 0 && received < total) {
      throw new ApiError('The downloaded book file was incomplete. Tap Try again to download it afresh.', response.status)
    }
    buffer = new Uint8Array(received)
    let offset = 0
    for (const chunk of chunks) {
      buffer.set(chunk, offset)
      offset += chunk.byteLength
    }
    buffer = buffer.buffer
  } else {
    buffer = await response.arrayBuffer()
  }

  const problem = pdfBytesProblem(new Uint8Array(buffer))
  if (problem === 'empty') throw new ApiError('The uploaded PDF is empty.', response.status)
  if (problem === 'not-pdf') throw new ApiError('The uploaded file is not a valid PDF.', response.status)
  if (problem === 'truncated') {
    throw new ApiError('The downloaded book file was incomplete. Tap Try again to download it afresh.', response.status)
  }
  onProgress?.(1)
  return buffer
}

export const errorMessage = (error) => error?.message || 'Something went wrong. Please try again.'

export function withEntityId(entity) {
  if (!entity) return entity
  const id = entity.id ?? entity._id
  return id == null ? entity : { ...entity, id: String(id) }
}


// Replay queued offline creates for the signed-in account. Server
// idempotency makes replays safe; 4xx items are dropped as failed so
// they never block the queue forever.
export async function replayOfflineQueue() {
  const token = getToken()
  if (!token) return { sent: 0, remaining: 0 }
  const userId = tokenSubject(token)
  let sent = 0
  for (const item of pendingFor(userId)) {
    try {
      await request(item.path, {
        method: item.method || 'POST',
        body: item.body,
        headers: { 'Idempotency-Key': item.id },
        // A failed replay stays queued (same key), never re-queues
        // as a fresh item and never reports as sent.
        noQueue: true,
      })
      removeQueued(item.id)
      sent += 1
    } catch (error) {
      if (error?.status >= 400 && error?.status < 500 && error.status !== 409) {
        removeQueued(item.id)
      } else {
        break
      }
    }
  }
  return { sent, remaining: pendingFor(userId).length }
}
