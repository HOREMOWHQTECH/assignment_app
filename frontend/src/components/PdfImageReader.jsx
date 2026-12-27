import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
// Legacy build + matching legacy worker: the modern build needs newer
// browser APIs than older Safari/Firefox ESR/mobile browsers have, and
// a library/worker version mismatch stops every book opening. Both
// files come from the same installed pdfjs-dist, always in step.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.min.mjs'
import workerSrc from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { api, apiPdf, getToken } from '../api/client.js'
import { classifyPdfError, renderScale, withDeadline } from '../lib/pdfOpen.js'
import { cleanSpeechText, orderTextItems } from '../lib/speechText.js'
import { useSpeechReader } from '../hooks/useSpeechReader.js'
import SpeechBar from './SpeechBar.jsx'
import Icon from './Icon.jsx'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

// Runtime data files PDF.js 6 fetches while parsing/rendering: CMaps,
// standard-font data, WASM decoders for scanned (JPEG2000/JBIG2) pages
// and ICC profiles. Copied into dist/pdfjs/ by vite.config.js from the
// same pdfjs-dist version; without them books download to 100% and
// then render blank or fail to open.
const ASSET_BASE = `${import.meta.env.BASE_URL || '/'}pdfjs/`.replace(/\/{2,}/g, '/')
const PDFJS_OPTIONS = {
  cMapUrl: `${ASSET_BASE}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
  wasmUrl: `${ASSET_BASE}wasm/`,
  iccUrl: `${ASSET_BASE}iccs/`,
  useSystemFonts: true,
  stopAtErrors: false,
  canvasMaxAreaInBytes: 12_000_000,
}

// In-memory only cache of whole-file downloads (never persisted: these are
// protected PDFs). Reopening or retrying a book in the same session reuses
// the bytes instead of downloading again. Capped to the last few books.
const bufferCache = new Map()
function cacheBuffer(endpoint, buffer) {
  bufferCache.delete(endpoint)
  bufferCache.set(endpoint, buffer)
  while (bufferCache.size > 3) bufferCache.delete(bufferCache.keys().next().value)
}

// Bytes are cached only AFTER a successful open (see load effect): a
// truncated/corrupt download cached before parsing made every Retry
// fail identically until a full page reload.
function evictBuffer(endpoint) {
  bufferCache.delete(endpoint)
}

// Drop service-worker asset caches. A poisoned cache (SPA index.html
// stored under the PDF worker URL) survives ordinary retries; purging
// forces the real worker/assets to be fetched afresh.
async function purgeAssetCaches() {
  try {
    if (typeof caches === 'undefined') return
    const keys = await caches.keys()
    await Promise.all(keys.map((key) => caches.delete(key)))
  } catch { /* cache purge is best-effort */ }
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n))
}

/**
 * Renders each PDF page as an image (canvas -> blob -> <img>) so the page
 * keeps its original layout, fonts, tables and illustrations.
 *
 * The protected PDF is fetched into memory with the auth header and is
 * never exposed as a direct link, object URL, <iframe> embed or download
 * anchor. Only the currently rendered page image exists in the DOM, and
 * right-click / drag / save shortcuts are blocked on the reader surface.
 */
export default function PdfImageReader({
  fileEndpoint,
  initialPage = 1,
  onPageChange,
  title = 'Document',
  speechEndpoint,
  focusMode = false,
  onToggleFocusMode,
}) {
  const wrapRef = useRef(null)
  const docRef = useRef(null)
  const renderTaskRef = useRef(null)
  const renderSeqRef = useRef(0)
  const imageUrlRef = useRef(null)
  const touchRef = useRef(null)
  const notifiedRef = useRef(null)
  const lastSpeechTextRef = useRef('')
  const spokenPageRef = useRef(null)

  const [status, setStatus] = useState('loading') // loading | ready | error
  const [error, setError] = useState('')
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [totalPages, setTotalPages] = useState(0)
  const [pageSize, setPageSize] = useState(null) // { width, height } at scale 1
  const [containerWidth, setContainerWidth] = useState(0)
  const [zoom, setZoom] = useState(null) // null = fit width
  const [imageUrl, setImageUrl] = useState(null)
  const [rendering, setRendering] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState(0)
  const [phase, setPhase] = useState('downloading') // downloading | opening
  const [errorKind, setErrorKind] = useState('')
  const purgedForRef = useRef('')
  const [loadAttempt, setLoadAttempt] = useState(0)
  // Non-blocking problems (stalled download, a page that failed to render,
  // a failed reload) show as a banner above the page — they must never
  // replace or squeeze the page being read.
  const [stalled, setStalled] = useState(false)
  const [bannerError, setBannerError] = useState('')
  const [docVersion, setDocVersion] = useState(0)
  const pageRef = useRef(page)
  pageRef.current = page

  const onPageChangeRef = useRef(onPageChange)
  onPageChangeRef.current = onPageChange

  // Saved page may arrive (from progress sync) after mount but before the
  // PDF buffer finishes downloading — always open at the latest value.
  const initialPageRef = useRef(initialPage)
  initialPageRef.current = initialPage

  const clearImage = useCallback(() => {
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current)
      imageUrlRef.current = null
    }
    setImageUrl(null)
  }, [])

  // Measure the scroll container so "fit width" tracks resizes/orientation.
  useEffect(() => {
    const el = wrapRef.current
    if (!el || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => setContainerWidth(Math.max(0, el.clientWidth - (focusMode ? 0 : 20)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [focusMode, status])

  // Load the protected PDF into memory (no downloadable URL is created).
  // A retry keeps the current document/page on screen until the new one
  // is ready, and resumes at the page being read — never back at page 1.
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    const hadDoc = Boolean(docRef.current)
    if (!hadDoc) {
      setStatus('loading')
      setError('')
      setTotalPages(0)
      setPageSize(null)
      clearImage()
    }
    setBannerError('')
    setStalled(false)
    setDownloadProgress(0)
    setPhase('downloading')
    let lastProgressAt = Date.now()
    let lastFraction = -1
    const noteProgress = (fraction) => {
      // Only real forward progress resets the stall clock — a progress
      // callback repeating the same byte count is still a stall.
      if (fraction !== undefined && fraction > lastFraction) {
        lastFraction = fraction
        lastProgressAt = Date.now()
        if (active) setStalled(false)
      }
      if (active && fraction !== undefined) setDownloadProgress(fraction)
    }
    // Watchdog: only while NO document is open yet. It must never fire
    // over a page already being read (the old version did, 90s after a
    // successful open, covering the page with a "download stalled" box).
    // 20s without progress = stalled banner with Retry (download keeps
    // trying); 90s = give up into the retryable error state.
    const watchdog = setInterval(() => {
      if (!active || docRef.current) return
      const idleMs = Date.now() - lastProgressAt
      if (idleMs > 90_000) {
        clearInterval(watchdog)
        controller.abort()
        setStalled(false)
        setError('The download stalled. Check your connection and try again.')
        setStatus('error')
      } else if (idleMs > 20_000) {
        setStalled(true)
      }
    }, 5_000)

    // Open = parse + first page ready, under a deadline. Downloading to
    // 100% is not opening: a dead worker, a broken range stream or a
    // corrupt file must fall back or fail visibly, never sit at 100%.
    const openDocument = async (loadingTask) => {
      const doc = await withDeadline(loadingTask.promise, 60_000, 'Opening this book')
      lastProgressAt = Date.now()
      if (active) { setPhase('opening'); setDownloadProgress(1) }
      try {
        const startPage = clamp(Number(pageRef.current) || Number(initialPageRef.current) || 1, 1, doc.numPages)
        const firstPage = await withDeadline(doc.getPage(startPage), 30_000, 'Opening this book')
        return { doc, startPage, firstPage }
      } catch (error) {
        try { doc.destroy() } catch { /* already gone */ }
        throw error
      }
    }

    const tryRange = async () => {
      const token = getToken()
      const loadingTask = pdfjsLib.getDocument({
        ...PDFJS_OPTIONS,
        url: `${API_BASE_URL}${fileEndpoint}`,
        httpHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
        withCredentials: false,
        disableAutoFetch: true,
        rangeChunkSize: 512 * 1024,
      })
      loadingTask.onProgress = ({ loaded, total }) => {
        noteProgress(total > 0 ? Math.min(0.99, loaded / total) : undefined)
      }
      try {
        // Bound the range attempt: if the first chunk doesn't arrive
        // promptly (cold backend, range/CORS hiccup), destroy it and
        // fall through to the whole-file download below.
        return await withDeadline(openDocument(loadingTask), 45_000, 'Opening this book')
      } catch (error) {
        try { loadingTask.destroy() } catch { /* already gone */ }
        throw error
      }
    }

    const tryFullDownload = async () => {
      lastProgressAt = Date.now()
      const buffer = await apiPdf(fileEndpoint, {
        signal: controller.signal,
        onProgress: (fraction) => noteProgress(fraction),
      })
      const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
      if (active) setPhase('opening')
      const opened = await openDocument(pdfjsLib.getDocument({ ...PDFJS_OPTIONS, data: bytes.slice() }))
      // Cache only now that these exact bytes have opened successfully.
      cacheBuffer(fileEndpoint, bytes)
      return opened
    }

    ;(async () => {
      try {
        let opened = null
        const cached = bufferCache.get(fileEndpoint)
        if (cached) {
          noteProgress(1)
          if (active) setPhase('opening')
          try {
            opened = await openDocument(pdfjsLib.getDocument({ ...PDFJS_OPTIONS, data: cached.slice() }))
          } catch {
            // Cached bytes no longer open (file replaced/corrupt):
            // evict and fetch afresh instead of failing every retry.
            evictBuffer(fileEndpoint)
            opened = null
          }
        }
        if (!opened) {
          try {
            opened = await tryRange()
          } catch (rangeError) {
            if (!active) throw rangeError
            const classified = classifyPdfError(rangeError)
            // Auth/password/not-found will fail identically as a full
            // download; everything else (range, worker, corrupt,
            // timeout, network) gets the whole-file attempt.
            if (classified.kind === 'auth' || classified.kind === 'password') throw rangeError
            if (classified.fallback === 'purge-cache') await purgeAssetCaches()
            opened = await tryFullDownload()
          }
        }
        const { doc, startPage, firstPage } = opened
        if (!active) {
          doc.destroy()
          return
        }
        const previousDoc = docRef.current
        docRef.current = doc
        if (previousDoc && previousDoc !== doc) {
          try { previousDoc.destroy() } catch { /* already gone */ }
        }
        clearInterval(watchdog)
        setStalled(false)
        setBannerError('')
        setErrorKind('')
        setTotalPages(doc.numPages)
        const viewport = firstPage.getViewport({ scale: 1 })
        setPageSize({ width: viewport.width, height: viewport.height })
        setPage(startPage)
        setStatus('ready')
        setDocVersion((v) => v + 1)
      } catch (err) {
        if (!active || err?.name === 'AbortError') return
        const classified = classifyPdfError(err)
        setStalled(false)
        // One automatic recovery for a poisoned reader-asset cache:
        // purge and retry once per book instead of asking the reader
        // to know about service workers.
        if (classified.fallback === 'purge-cache' && purgedForRef.current !== fileEndpoint && !docRef.current) {
          purgedForRef.current = fileEndpoint
          await purgeAssetCaches()
          evictBuffer(fileEndpoint)
          if (active) setLoadAttempt((n) => n + 1)
          return
        }
        if (docRef.current) {
          setBannerError('Could not reload this book. You can keep reading, or try again.')
          setStatus('ready')
        } else {
          setError(classified.message)
          setErrorKind(classified.kind)
          setStatus('error')
        }
      }
    })()

    return () => {
      active = false
      clearInterval(watchdog)
      controller.abort()
      // The open document is deliberately NOT destroyed here: a retry
      // keeps reading it until its replacement is ready. Unmount cleanup
      // below destroys it.
    }
    // initialPage is intentionally only applied on (re)load of a document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileEndpoint, loadAttempt])

  // Destroy the document only when the reader unmounts.
  useEffect(() => () => {
    try { renderTaskRef.current?.cancel() } catch { /* already done */ }
    docRef.current?.destroy()
    docRef.current = null
  }, [])

  const fitScale = pageSize && containerWidth
    ? clamp(containerWidth / pageSize.width, 0.2, 3)
    : 1
  const effectiveScale = zoom == null ? fitScale : zoom

  // Render the current page to an off-screen canvas, then show it as an image.
  useEffect(() => {
    const doc = docRef.current
    if (!doc || status !== 'ready') return undefined
    let active = true
    const seq = (renderSeqRef.current += 1)
    setRendering(true)

    ;(async () => {
      try {
        try { renderTaskRef.current?.cancel() } catch { /* already done */ }
        const pdfPage = await doc.getPage(page)
        if (!active) return
        const base = pdfPage.getViewport({ scale: 1 })
        setPageSize((prev) => (
          prev && prev.width === base.width && prev.height === base.height
            ? prev
            : { width: base.width, height: base.height }
        ))

        const renderAt = async (scale) => {
          const viewport = pdfPage.getViewport({ scale })
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.floor(viewport.width))
          canvas.height = Math.max(1, Math.floor(viewport.height))
          const context = canvas.getContext('2d', { alpha: false })
          if (!context) throw new Error('Canvas is not available in this browser.')
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          const task = pdfPage.render({ canvasContext: context, viewport })
          renderTaskRef.current = task
          await task.promise
          return canvas
        }
        const canvasToBlob = (canvas) => new Promise((resolve) => {
          if (typeof canvas.toBlob === 'function') canvas.toBlob(resolve, 'image/png')
          else resolve(null)
        })

        // Width AND area caps: mobile Safari silently returns a null
        // blob for oversized canvases, which used to leave the reader
        // on "Rendering page..." forever with no error and no retry.
        let pixelScale = renderScale({
          pageWidth: base.width,
          pageHeight: base.height,
          scale: effectiveScale,
          dpr: window.devicePixelRatio || 1,
        })
        let canvas = await renderAt(pixelScale)
        if (!active) return
        let blob = await canvasToBlob(canvas)
        if (!blob) {
          pixelScale *= 0.6
          canvas = await renderAt(pixelScale)
          if (!active) return
          blob = await canvasToBlob(canvas)
        }
        if (!active) return
        if (!blob) {
          // Last resort for browsers without a working toBlob.
          const dataUrl = canvas.toDataURL('image/png')
          if (dataUrl && dataUrl.length > 32) {
            setImageUrl(dataUrl)
            imageUrlRef.current = null
            const notifyKey = `${fileEndpoint}:${page}`
            if (notifiedRef.current !== notifyKey) {
              notifiedRef.current = notifyKey
              onPageChangeRef.current?.(page, doc.numPages)
            }
            return
          }
          throw new Error('This page could not be shown on this browser.')
        }

        if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current)
        const url = URL.createObjectURL(blob)
        imageUrlRef.current = url
        setImageUrl(url)

        const notifyKey = `${fileEndpoint}:${page}`
        if (notifiedRef.current !== notifyKey) {
          notifiedRef.current = notifyKey
          onPageChangeRef.current?.(page, doc.numPages)
        }
      } catch (err) {
        if (active && err?.name !== 'RenderingCancelledException') {
          setBannerError('This page could not be shown. Try again, or turn to another page.')
        }
      } finally {
        if (active) setRendering(false)
      }
    })()

    return () => {
      active = false
      // Only cancel if no newer page render has taken over — cancelling
      // the newest task on rapid Prev/Next left a blank page.
      if (renderSeqRef.current === seq) {
        try { renderTaskRef.current?.cancel() } catch { /* already done */ }
      }
    }
  }, [docVersion, effectiveScale, fileEndpoint, page, status])

  // Revoke the last page image on unmount.
  useEffect(() => () => {
    if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current)
    imageUrlRef.current = null
  }, [])

  const goTo = useCallback((next) => {
    setPage((current) => clamp(Number(next) || current, 1, totalPages || current))
  }, [totalPages])

  const queryClient = useQueryClient()
  const speechQuery = useQuery({
    queryKey: ['pdf-reader-speech-page', speechEndpoint, page],
    queryFn: ({ signal }) => api(`${speechEndpoint}?page=${page}&count=2`, { signal }),
    enabled: Boolean(speechEndpoint),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  })
  const speechPage = speechQuery.data?.pages?.find((item) => Number(item.page) === page)
    || (Number(speechQuery.data?.page) === page ? speechQuery.data : null)
  const backendSpeechText = cleanSpeechText(speechPage?.text || '', { title, page })
  const speechTotalPages = totalPages || Number(speechQuery.data?.totalPages) || 0

  // Fallback: extract this page's text layer locally when the backend
  // text is missing/empty/failed, ordered column-aware. Scanned pages
  // with no text layer stay honestly empty (no invented words).
  const [localSpeech, setLocalSpeech] = useState({ page: 0, text: '' })
  useEffect(() => {
    if (status !== 'ready' || backendSpeechText || speechQuery.isLoading) return undefined
    const doc = docRef.current
    if (!doc) return undefined
    let active = true
    doc.getPage(page)
      .then((pdfPage) => pdfPage.getTextContent())
      .then((content) => {
        if (!active) return
        setLocalSpeech({ page, text: cleanSpeechText(orderTextItems(content.items || []), { title, page }) })
      })
      .catch(() => { if (active) setLocalSpeech({ page, text: '' }) })
    return () => { active = false }
  }, [backendSpeechText, page, speechQuery.isLoading, status, title])
  const speechText = backendSpeechText || (localSpeech.page === page ? localSpeech.text : '')
  const speechTextReady = Boolean(speechText) || (!speechQuery.isLoading && localSpeech.page === page)

  // Prefetch the next page's text while this one is being read so
  // auto-advance does not stall on a network round trip.
  const [speechActive, setSpeechActive] = useState(false)
  useEffect(() => {
    if (!speechActive || !speechEndpoint || !speechTotalPages || page >= speechTotalPages) return
    queryClient.prefetchQuery({
      queryKey: ['pdf-reader-speech-page', speechEndpoint, page + 1],
      queryFn: ({ signal }) => api(`${speechEndpoint}?page=${page + 1}&count=2`, { signal }),
      staleTime: 30 * 60_000,
    }).catch(() => {})
  }, [page, queryClient, speechActive, speechEndpoint, speechTotalPages])

  const advanceSpeechPage = useCallback(() => {
    setPage((current) => clamp(current + 1, 1, speechTotalPages || current))
  }, [speechTotalPages])
  const speech = useSpeechReader({
    onQueueEnd: () => {
      if (page !== spokenPageRef.current) return
      if (page < speechTotalPages) advanceSpeechPage()
      else setSpeechActive(false)
    },
  })

  // Auto-advance only: the first page is started synchronously inside
  // the tap handler below (iOS gesture rule), later pages start here
  // once their text is ready.
  useEffect(() => {
    if (!speechActive || speech.paused || page === spokenPageRef.current) return
    if (!speechTextReady) return
    if (!speechText) {
      spokenPageRef.current = page
      if (page < speechTotalPages) advanceSpeechPage()
      else setSpeechActive(false)
      return
    }
    lastSpeechTextRef.current = speechText
    spokenPageRef.current = page
    speech.play(speechText)
    // speech object identity changes per render; its callbacks are stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advanceSpeechPage, page, speech.paused, speech.play, speechActive, speechText, speechTextReady, speechTotalPages])

  const onSpeechToggle = () => {
    if (!speechActive) {
      if (!speechText || status !== 'ready') return
      // Start inside this tap: iOS Safari only allows speechSynthesis
      // begun in a user gesture. The old flow set state and played
      // from an effect, so iPhone/iPad stayed silent.
      lastSpeechTextRef.current = speechText
      spokenPageRef.current = page
      setSpeechActive(true)
      speech.play(speechText)
      return
    }
    if (speech.paused) {
      speech.resume()
      return
    }
    if (speech.speaking) {
      speech.pause()
      return
    }
    lastSpeechTextRef.current = speechText
    spokenPageRef.current = page
    speech.play(speechText)
  }

  const onSpeechStop = () => {
    speech.stop()
    setSpeechActive(false)
    lastSpeechTextRef.current = ''
    spokenPageRef.current = null
  }

  useEffect(() => () => speech.stop(), [speech.stop])

  useEffect(() => {
    speech.stop()
    setSpeechActive(false)
    lastSpeechTextRef.current = ''
    spokenPageRef.current = null
  }, [fileEndpoint, speechEndpoint, speech.stop])

  // Keyboard turning (ignored while typing in an input).
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const tag = e.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return
      if (e.key === 'ArrowRight') goTo(page + 1)
      else if (e.key === 'ArrowLeft') goTo(page - 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [goTo, page])

  // Pinch-to-zoom (mobile + trackpad ctrl-wheel): two-finger distance
  // drives the same zoom state as the +/− buttons. A pinch must never be
  // misread as a swipe page-turn when the fingers lift.
  const pinchRef = useRef(null)
  const pinchAnimRef = useRef(null)
  const pinchSuppressRef = useRef(false)

  const touchDist = (touches) => {
    const a = touches[0]
    const b = touches[1]
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  const onTouchStart = (e) => {
    if (e.touches?.length === 2) {
      pinchRef.current = { dist: touchDist(e.touches), zoom: effectiveScale }
      pinchSuppressRef.current = true
      touchRef.current = null
      return
    }
    const t = e.changedTouches?.[0]
    if (t) touchRef.current = { x: t.clientX, y: t.clientY }
  }

  const onTouchMove = (e) => {
    if (e.touches?.length !== 2 || !pinchRef.current) return
    const ratio = touchDist(e.touches) / Math.max(1, pinchRef.current.dist)
    const nextZoom = clamp(Number((pinchRef.current.zoom * ratio).toFixed(2)), 0.5, 4)
    if (pinchAnimRef.current) cancelAnimationFrame(pinchAnimRef.current)
    pinchAnimRef.current = requestAnimationFrame(() => setZoom(nextZoom))
  }

  const onTouchEnd = (e) => {
    if (pinchRef.current) {
      pinchRef.current = null
      touchRef.current = null
      // Suppress the swipe that some browsers synthesize on finger lift.
      setTimeout(() => { pinchSuppressRef.current = false }, 350)
      return
    }
    if (pinchSuppressRef.current) return
    const start = touchRef.current
    touchRef.current = null
    const t = e.changedTouches?.[0]
    if (!start || !t || e.touches?.length > 0) return
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
    // At zoom > fit, horizontal swipes pan the page instead of turning.
    if (zoom != null && effectiveScale > fitScale * 1.05 && dx < 0) return
    goTo(dx < 0 ? page + 1 : page - 1)
  }

  // Block the native save/copy affordances on the rendered page surface.
  const blockSave = (e) => e.preventDefault()
  const onKeyDownCapture = (e) => {
    const mod = e.metaKey || e.ctrlKey
    if (mod && ['s', 'p'].includes(e.key.toLowerCase())) e.preventDefault()
  }

  const zoomBy = (delta) => setZoom((current) => clamp(Number(((current ?? fitScale) + delta).toFixed(2)), 0.5, 4))

  // Desktop/trackpad pinch arrives as ctrl+wheel.
  const onWheel = (e) => {
    if (!e.ctrlKey || status !== 'ready') return
    zoomBy(e.deltaY < 0 ? 0.2 : -0.2)
  }

  // Manual retry always starts clean: drop cached bytes and any
  // poisoned service-worker asset cache before reloading the book.
  const onRetry = async () => {
    evictBuffer(fileEndpoint)
    purgedForRef.current = ''
    await purgeAssetCaches()
    setLoadAttempt((n) => n + 1)
  }

  const displayWidth = pageSize ? Math.round(pageSize.width * effectiveScale) : undefined

  return (
    <section
      className={`pdf-image-reader${focusMode ? ' reader-focus-mobile' : ''}`}
      onContextMenu={blockSave}
      onDragStart={blockSave}
      onCopy={blockSave}
      onKeyDownCapture={onKeyDownCapture}
      aria-label={`Reading ${title}`}
      style={focusMode ? {
        position: 'fixed', inset: 0, zIndex: 100, height: '100dvh',
      } : undefined}
    >
      {focusMode && onToggleFocusMode && (
        <button type="button" onClick={onToggleFocusMode} className="focus-exit" aria-label="Exit focus mode" aria-keyshortcuts="Escape" title="Exit focus mode (Esc)">
          Exit Focus
        </button>
      )}

      {/* Stalled/failed download: a slim banner above the card with Retry.
          The page underneath stays readable and full-width. */}
      {(stalled || bannerError) && (
        <div className="reader-banner" role={bannerError ? 'alert' : 'status'}>
          <span>
            {bannerError || `The download stalled${downloadProgress > 0 && downloadProgress < 1 ? ` at ${Math.round(downloadProgress * 100)}%` : ''}. Check your connection — it is still trying.`}
          </span>
          <button className="btn pri sm reader-banner-retry" type="button" onClick={onRetry}>
            Try again
          </button>
          {bannerError && (
            <button className="btn ghost sm reader-banner-retry" type="button" onClick={() => setBannerError('')} aria-label="Dismiss">
              Dismiss
            </button>
          )}
        </div>
      )}

      {/* Large rounded page card (reference). */}
      <div
        ref={wrapRef}
        className={`reader-page-area${focusMode ? ' reader-focus-mobile-content' : ''}`}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onWheel={onWheel}
      >
        {status === 'loading' && !imageUrl && (
          <div className="reader-opening" role="status" aria-live="polite">
            <span className="reader-opening-icon"><Icon name="book" /></span>
            <strong>Opening your book</strong>
            <span
              className="reader-opening-bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(downloadProgress * 100)}
              aria-label="Downloading book"
            >
              <i style={{ width: `${Math.max(4, Math.round(downloadProgress * 100))}%` }} />
            </span>
            <span className="reader-opening-pct">
              {phase === 'opening' || downloadProgress >= 1
                ? 'Downloaded. Opening your book…'
                : downloadProgress > 0
                  ? `Downloading ${Math.round(downloadProgress * 100)}%`
                  : 'Downloading…'}
            </span>
          </div>
        )}
        {status === 'error' && !imageUrl && (
          <div className="reader-opening">
            <span className="reader-opening-icon"><Icon name="book" /></span>
            <strong>Could not open this book</strong>
            <p className="form-error" role="alert" data-error-kind={errorKind || undefined}>{error || 'Could not open this document.'}</p>
            <button className="btn pri sm" type="button" onClick={onRetry}>Try again</button>
          </div>
        )}
        {status === 'ready' && !imageUrl && (
          <div className="reader-opening" role="status">
            <span className="reader-opening-icon"><Icon name="book" /></span>
            <strong>Opening your book</strong>
            <span className="reader-opening-pct">Rendering page…</span>
          </div>
        )}
        {imageUrl && (
          <img
            className={`reader-page-img${zoom == null ? ' is-fit' : ' is-zoomed'}${focusMode ? ' reader-focus-mobile-page' : ''}`}
            src={imageUrl}
            alt={`${title} — page ${page}`}
            draggable={false}
            onContextMenu={blockSave}
            onDragStart={blockSave}
            style={{
              // Fit: exactly the card width (capped on desktop), full page
              // height below it — no clipped text at the edges.
              // Zoomed: explicit pixel width so the card scrolls/pans.
              ...(zoom == null ? {} : { width: `${displayWidth}px` }),
              opacity: rendering ? 0.65 : 1,
            }}
          />
        )}
      </div>

      <div className="reader-mobile-chrome reader-meta" aria-live="polite">
        <span>{totalPages ? `Page ${page} / ${totalPages}` : ' '}</span>
        {totalPages > 0 && <span>{Math.round((page / totalPages) * 100)}%</span>}
      </div>

      {speechEndpoint && (
        <div className="reader-mobile-chrome reader-speech-row">
          <div>
            <SpeechBar
              speech={speech}
              active={speechActive}
              onToggle={onSpeechToggle}
              onStop={onSpeechStop}
              playDisabled={!speechText || status !== 'ready'}
              playDisabledMessage={status === 'ready' ? 'No readable text on this page' : 'Wait for the page to finish loading'}
            />
          </div>
        </div>
      )}

      {/* Bottom controls card (reference): prev / − / Fit / + / next. */}
      <div className="reader-mobile-chrome reader-controls">
        <button className="reader-ctl-btn" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1 || status !== 'ready'} aria-label="Previous page">
          <Icon name="chevL" />
        </button>
        <button className="reader-ctl-btn" type="button" onClick={() => zoomBy(-0.25)} disabled={status !== 'ready'} aria-label="Zoom out">−</button>
        <button className="reader-fit-btn" type="button" onClick={() => setZoom(null)} disabled={status !== 'ready'} aria-pressed={zoom == null}>Fit</button>
        <button className="reader-ctl-btn" type="button" onClick={() => zoomBy(0.25)} disabled={status !== 'ready'} aria-label="Zoom in">+</button>
        <button className="reader-ctl-btn" type="button" onClick={() => goTo(page + 1)} disabled={status !== 'ready' || (totalPages > 0 && page >= totalPages)} aria-label="Next page">
          <Icon name="chevR" />
        </button>
      </div>

      <style>{`@media print { .pdf-image-reader { display: none !important; } }`}</style>
    </section>
  )
}
