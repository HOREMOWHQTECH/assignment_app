/* HOREMOW service worker: versioned app-shell caching + web push.
   Cache version comes from the registration URL (?v=<build id>), so every
   deploy gets a fresh cache and old shells are deleted on activate. */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev'
const CACHE = `horemow-static-${VERSION}`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.add('/index.html')).catch(() => {}),
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'CLEAR_CACHES') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))),
    )
  }
})

// Only cache a response that really is the asset asked for. The SPA
// host answers a missing hashed asset (e.g. last deploy's PDF worker)
// with 200 text/html index.html; caching that under the worker URL
// poisoned the reader — every book downloaded to 100% and never
// opened, and Retry kept hitting the same poisoned cache.
function cacheableAsset(request, response) {
  if (!response || !response.ok) return false
  const type = (response.headers.get('content-type') || '').toLowerCase()
  const path = new URL(request.url).pathname
  if (type.includes('text/html')) return false
  if (/\.(m?js)$/.test(path)) return type.includes('javascript') || type.includes('ecmascript')
  if (path.endsWith('.wasm')) return type.includes('wasm') || type.includes('octet-stream')
  if (path.endsWith('.css')) return type.includes('css')
  return true
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  // Never cache API responses.
  if (url.pathname.startsWith('/api/')) return

  // Hashed build assets + PDF.js data files: cache-first, but only in
  // THIS build's cache. Matching across every cache ever created let a
  // stale worker/main pair from an older deploy answer a new build.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/pdfjs/')) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const cached = await cache.match(request)
        if (cached && cacheableAsset(request, cached)) return cached
        if (cached) await cache.delete(request)
        const response = await fetch(request)
        if (cacheableAsset(request, response)) {
          cache.put(request, response.clone()).catch(() => {})
        }
        return response
      }),
    )
    return
  }

  // Navigations: network-first, fall back to the cached app shell offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() => caches.match('/index.html')),
    )
  }
})

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = { title: 'HOREMOW', body: event.data ? event.data.text() : '' }
  }
  const title = payload.title || 'HOREMOW'
  const options = {
    body: payload.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: payload.data || {},
  }
  event.waitUntil(self.registration.showNotification(title, options))
})

// Only same-origin app paths may be opened from a notification.
function safeNotificationPath(raw) {
  try {
    const url = new URL(raw || '/', self.location.origin)
    if (url.origin !== self.location.origin) return '/'
    if (!url.pathname.startsWith('/') || url.pathname.startsWith('//')) return '/'
    return `${url.pathname}${url.search}`
  } catch {
    return '/'
  }
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = safeNotificationPath(event.notification.data?.url)
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const win of wins) {
        if ('focus' in win) {
          win.focus()
          if ('navigate' in win) win.navigate(url).catch(() => {})
          return undefined
        }
      }
      return clients.openWindow(url)
    }),
  )
})
