import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, apiPdf, errorMessage, getToken } from '../api/client.js'
import { useSpeechReader } from '../hooks/useSpeechReader.js'
import SpeechBar from './SpeechBar.jsx'
import Icon from './Icon.jsx'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

const MAX_RENDER_WIDTH = 2400

// In-memory only cache of whole-file downloads (never persisted: these are
// protected PDFs). Reopening or retrying a book in the same session reuses
// the bytes instead of downloading again. Capped to the last few books.
const bufferCache = new Map()
function cacheBuffer(endpoint, buffer) {
  bufferCache.delete(endpoint)
  bufferCache.set(endpoint, buffer)
  while (bufferCache.size > 3) bufferCache.delete(bufferCache.keys().next().value)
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

    ;(async () => {
      try {
        let doc = null
        const cached = bufferCache.get(fileEndpoint)
        if (cached) {
          noteProgress(1)
          doc = await pdfjsLib.getDocument({ data: cached.slice() }).promise
        } else {
          // Industry-standard loading (as in Mozilla's viewer / Acrobat web):
          // stream the PDF by byte ranges and render the first page as soon
          // as its bytes arrive instead of downloading the whole file first.
          // Falls back to a full in-memory download if range loading fails.
          try {
            const token = getToken()
            const loadingTask = pdfjsLib.getDocument({
              url: `${API_BASE_URL}${fileEndpoint}`,
              httpHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
              disableAutoFetch: true,
              rangeChunkSize: 1024 * 1024,
            })
            loadingTask.onProgress = ({ loaded, total }) => {
              noteProgress(total > 0 ? Math.min(1, loaded / total) : undefined)
            }
            // Bound the range attempt: if the first chunk doesn't arrive
            // promptly (cold backend, range/CORS hiccup), destroy it and
            // fall through to the whole-file download below.
            let rangeTimer = null
            const rangeTimeout = new Promise((_, reject) => {
              rangeTimer = setTimeout(() => reject(new Error('range timeout')), 45_000)
            })
            try {
              doc = await Promise.race([loadingTask.promise, rangeTimeout])
            } catch (rangeErr) {
              try { loadingTask.destroy() } catch { /* already gone */ }
              throw rangeErr
            } finally {
              clearTimeout(rangeTimer)
            }
            noteProgress(1)
          } catch (rangeError) {
            if (!active) throw rangeError
            lastProgressAt = Date.now()
            const buffer = await apiPdf(fileEndpoint, {
              signal: controller.signal,
              onProgress: (fraction) => noteProgress(fraction),
            })
            const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
            cacheBuffer(fileEndpoint, bytes)
            doc = await pdfjsLib.getDocument({ data: bytes.slice() }).promise
          }
        }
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
        setTotalPages(doc.numPages)
        // Resume where the reader is (retry) or the saved page (first open).
        const start = clamp(Number(pageRef.current) || Number(initialPageRef.current) || 1, 1, doc.numPages)
        const firstPage = await doc.getPage(start)
        if (!active) return
        const viewport = firstPage.getViewport({ scale: 1 })
        setPageSize({ width: viewport.width, height: viewport.height })
        setPage(start)
        setStatus('ready')
        setDocVersion((v) => v + 1)
      } catch (err) {
        if (!active || err?.name === 'AbortError') return
        setStalled(false)
        if (docRef.current) {
          // Reload failed but the open book still works: banner, not a wall.
          setBannerError('Could not reload this book. You can keep reading, or try again.')
          setStatus('ready')
        } else {
          setError(errorMessage(err))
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

        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const pixelScale = Math.min(effectiveScale * dpr, MAX_RENDER_WIDTH / base.width)
        const viewport = pdfPage.getViewport({ scale: pixelScale })

        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        const context = canvas.getContext('2d', { alpha: false })
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)

        const task = pdfPage.render({ canvasContext: context, viewport })
        renderTaskRef.current = task
        await task.promise
        if (!active) return

        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!active || !blob) return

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
      try { renderTaskRef.current?.cancel() } catch { /* already done */ }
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

  const speechQuery = useQuery({
    queryKey: ['pdf-reader-speech-page', speechEndpoint, page],
    queryFn: ({ signal }) => api(`${speechEndpoint}?page=${page}&count=1`, { signal }),
    enabled: Boolean(speechEndpoint),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  })
  const speechPage = speechQuery.data?.pages?.find((item) => Number(item.page) === page)
    || (Number(speechQuery.data?.page) === page ? speechQuery.data : null)
  const speechText = String(speechPage?.text || '').replace(/\s+/g, ' ').trim()
  const speechTotalPages = totalPages || Number(speechQuery.data?.totalPages) || 0
  const [speechActive, setSpeechActive] = useState(false)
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

  useEffect(() => {
    if (!speechActive || speech.paused || !speechQuery.data) return
    if (!speechText) {
      if (page < speechTotalPages) advanceSpeechPage()
      else setSpeechActive(false)
      return
    }
    if (speechText === lastSpeechTextRef.current && page === spokenPageRef.current) return
    lastSpeechTextRef.current = speechText
    spokenPageRef.current = page
    speech.play(speechText)
  }, [advanceSpeechPage, page, speech, speech.paused, speechActive, speechQuery.data, speechText, speechTotalPages])

  const onSpeechToggle = () => {
    if (!speechActive) {
      if (!speechText || status !== 'ready') return
      lastSpeechTextRef.current = ''
      setSpeechActive(true)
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
    lastSpeechTextRef.current = ''
    spokenPageRef.current = page
    speech.play(speechText)
  }

  const onSpeechStop = () => {
    speech.stop()
    setSpeechActive(false)
    lastSpeechTextRef.current = ''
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
          <button className="btn pri sm reader-banner-retry" type="button" onClick={() => setLoadAttempt((n) => n + 1)}>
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
              {downloadProgress > 0
                ? `Downloading ${Math.round(downloadProgress * 100)}%`
                : 'Downloading…'}
            </span>
          </div>
        )}
        {status === 'error' && !imageUrl && (
          <div className="reader-opening">
            <span className="reader-opening-icon"><Icon name="book" /></span>
            <strong>Could not open this book</strong>
            <p className="form-error" role="alert">{error || 'Could not open this document.'}</p>
            <button className="btn pri sm" type="button" onClick={() => setLoadAttempt((n) => n + 1)}>Try again</button>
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

      <div className="reader-meta" aria-live="polite">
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
