const TOKEN_KEY = 'horemow-token'

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.data = data
  }
}

export function getToken() {
  return window.localStorage.getItem(TOKEN_KEY)
}

export function setToken(token) {
  if (token) window.localStorage.setItem(TOKEN_KEY, token)
  else window.localStorage.removeItem(TOKEN_KEY)
}

export function clearToken() {
  setToken(null)
}

async function parseResponse(response) {
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return response.json()
  }
  const text = await response.text()
  return text ? { message: text } : {}
}

export async function api(path, { method = 'GET', body, signal, headers = {} } = {}) {
  const token = getToken()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    signal,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

  const data = await parseResponse(response)
  if (!response.ok) {
    if (response.status === 401 && token) clearToken()
    throw new ApiError(data?.message || `Request failed (${response.status})`, response.status, data)
  }
  return data
}

export async function apiForm(path, formData, { method = 'POST', signal } = {}) {
  const token = getToken()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  })

  const data = await parseResponse(response)
  if (!response.ok) {
    if (response.status === 401 && token) clearToken()
    throw new ApiError(data?.message || `Request failed (${response.status})`, response.status, data)
  }
  return data
}

export async function apiBlob(path, { signal } = {}) {
  const token = getToken()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })

  if (!response.ok) {
    const data = await parseResponse(response)
    throw new ApiError(data?.message || `Download failed (${response.status})`, response.status, data)
  }
  return response.blob()
}

// Protected PDFs are read in memory and validated before they reach the viewer.
// This keeps them inside the app instead of opening a direct download link.
export async function apiPdf(path, { signal, onProgress } = {}) {
  const token = getToken()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })

  if (!response.ok) {
    const data = await parseResponse(response)
    throw new ApiError(data?.message || `Could not open PDF (${response.status})`, response.status, data)
  }

  let buffer
  if (response.body?.getReader) {
    // Streamed read so the reader can show real download progress and a
    // stalled transfer is detectable instead of spinning forever.
    const total = Number(response.headers.get('content-length')) || 0
    const reader = response.body.getReader()
    const chunks = []
    let received = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      received += value.byteLength
      if (total > 0) onProgress?.(Math.min(1, received / total))
    }
    onProgress?.(1)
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

  if (buffer.byteLength < 5) {
    throw new ApiError('The uploaded PDF is empty.', response.status)
  }

  const header = new TextDecoder().decode(new Uint8Array(buffer, 0, 5))
  if (header !== '%PDF-') {
    throw new ApiError('The uploaded file is not a valid PDF.', response.status)
  }

  return buffer
}

export const errorMessage = (error) => error?.message || 'Something went wrong. Please try again.'

export function withEntityId(entity) {
  if (!entity) return entity
  const id = entity.id ?? entity._id
  return id == null ? entity : { ...entity, id: String(id) }
}
