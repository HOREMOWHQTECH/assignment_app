// Pure helpers for opening a protected PDF in the web reader: byte
// validation, error classification (so a failure is explained and the
// right fallback runs), and canvas sizing that stays inside mobile
// Safari/Chrome limits. No DOM or PDF.js access here — unit-testable.

// A real PDF header may sit after a small amount of leading junk (some
// producers prepend a BOM/whitespace); PDF.js tolerates that offset, so
// validation must too instead of rejecting the book as "not a PDF".
export function pdfHeaderOffset(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const limit = Math.min(view.length - 5, 1024)
  for (let i = 0; i <= limit; i += 1) {
    if (
      view[i] === 0x25 && view[i + 1] === 0x50 && view[i + 2] === 0x44 &&
      view[i + 3] === 0x46 && view[i + 4] === 0x2d
    ) return i
  }
  return -1
}

export function hasPdfEof(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  const tail = view.subarray(Math.max(0, view.length - 2048))
  const text = new TextDecoder('latin1').decode(tail)
  return text.includes('%%EOF')
}

// Returns null when the bytes look like a complete PDF, else a plain
// reason. A truncated download (no %%EOF) must be retried, never cached
// and never handed to the parser as if it were the whole book.
export function pdfBytesProblem(bytes) {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || [])
  if (view.length < 5) return 'empty'
  if (pdfHeaderOffset(view) < 0) return 'not-pdf'
  if (!hasPdfEof(view)) return 'truncated'
  return null
}

/**
 * Classify a reader failure.
 * - kind: password | corrupt | worker | auth | range | network | timeout | unknown
 * - message: what the reader shows (never a raw parser/worker string)
 * - fallback: 'full' when a range/stream attempt should retry as one
 *   whole-file download, 'purge-cache' when a poisoned service-worker
 *   asset cache is the likely cause, else null
 */
export function classifyPdfError(error) {
  const name = String(error?.name || '')
  const message = String(error?.message || error || '')
  const status = Number(error?.status) || 0
  const lower = message.toLowerCase()

  if (name === 'PasswordException' || lower.includes('password')) {
    return { kind: 'password', fallback: null, message: 'This book PDF is password-protected and cannot be opened here. Please tell an admin.' }
  }
  if (status === 401 || status === 403 || lower.includes('unauthorized')) {
    return { kind: 'auth', fallback: null, message: 'Your session has expired. Sign in again, then reopen the book.' }
  }
  if (status === 404) {
    return { kind: 'network', fallback: null, message: 'This book file was not found on the server. Please tell an admin.' }
  }
  if (
    lower.includes('worker') ||
    lower.includes('setting up fake worker') ||
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('mime') ||
    lower.includes('text/html')
  ) {
    return { kind: 'worker', fallback: 'purge-cache', message: 'The book reader could not start on this browser. Tap Try again — it will clear the old reader files first.' }
  }
  if (
    name === 'InvalidPDFException' ||
    lower.includes('invalid pdf') ||
    lower.includes('not a valid pdf') ||
    lower.includes('truncated') ||
    lower.includes('empty')
  ) {
    return { kind: 'corrupt', fallback: 'full', message: 'The downloaded book file was incomplete or damaged. Tap Try again to download it afresh.' }
  }
  if (
    name === 'TimeoutError' ||
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('stalled')
  ) {
    return { kind: 'timeout', fallback: 'full', message: 'Opening this book took too long. Check your connection and tap Try again.' }
  }
  if (
    lower.includes('range') ||
    lower.includes('unexpected server response') ||
    lower.includes('bad http status') ||
    status === 416
  ) {
    return { kind: 'range', fallback: 'full', message: 'This book could not be streamed. Tap Try again.' }
  }
  if (
    name === 'TypeError' ||
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('load failed') ||
    status >= 500
  ) {
    return { kind: 'network', fallback: 'full', message: 'The book could not be downloaded. Check your connection and tap Try again.' }
  }
  return { kind: 'unknown', fallback: 'full', message: message || 'Could not open this book. Tap Try again.' }
}

// Canvas limits: mobile Safari refuses very large canvases (toBlob then
// returns null and the page never appears). Cap width AND area.
export const MAX_CANVAS_WIDTH = 2400
export const MAX_CANVAS_AREA = 12_000_000

export function renderScale({ pageWidth, pageHeight, scale, dpr = 1 }) {
  const width = Math.max(1, Number(pageWidth) || 1)
  const height = Math.max(1, Number(pageHeight) || 1)
  let pixelScale = Math.max(0.1, (Number(scale) || 1) * Math.min(Math.max(dpr, 1), 2))
  pixelScale = Math.min(pixelScale, MAX_CANVAS_WIDTH / width)
  const areaScale = Math.sqrt(MAX_CANVAS_AREA / (width * height))
  pixelScale = Math.min(pixelScale, areaScale)
  return Math.max(0.1, pixelScale)
}

// Race a promise against a deadline so "downloaded 100%" can never sit
// forever waiting on a parser/worker that will never answer.
export function withDeadline(promise, ms, label = 'Opening this book') {
  let timer = null
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} timed out.`)
      error.name = 'TimeoutError'
      reject(error)
    }, ms)
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}
