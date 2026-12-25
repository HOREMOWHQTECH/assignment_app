import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { api, apiPdf, errorMessage, getToken } from '../api/client.js'
import { useSpeechReader } from '../hooks/useSpeechReader.js'
import SpeechBar from './SpeechBar.jsx'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

const MAX_RENDER_WIDTH = 2400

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
    const measure = () => setContainerWidth(Math.max(280, el.clientWidth - (focusMode ? 0 : 24)))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [focusMode, status])

  // Load the protected PDF into memory (no downloadable URL is created).
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setStatus('loading')
    setError('')
    setTotalPages(0)
    setPageSize(null)
    clearImage()

    setDownloadProgress(0)
    let lastProgressAt = Date.now()
    // Watchdog: a stalled download (e.g. cold backend) must surface a
    // retryable error instead of an endless "Opening…" spinner.
    const watchdog = setInterval(() => {
      if (!active) return
      if (Date.now() - lastProgressAt > 90_000) {
        controller.abort()
        setError('The download stalled. Check your connection and try again.')
        setStatus('error')
      }
    }, 5_000)

    ;(async () => {
      try {
        // Industry-standard loading (as in Mozilla's viewer / Acrobat web):
        // stream the PDF by byte ranges and render the first page as soon
        // as its bytes arrive instead of downloading the whole file first.
        // Falls back to a full in-memory download if range loading fails.
        let doc = null
        try {
          const token = getToken()
          const loadingTask = pdfjsLib.getDocument({
            url: `${API_BASE_URL}${fileEndpoint}`,
            httpHeaders: token ? { Authorization: `Bearer ${token}` } : undefined,
            disableAutoFetch: true,
            rangeChunkSize: 1024 * 1024,
          })
          loadingTask.onProgress = ({ loaded, total }) => {
            lastProgressAt = Date.now()
            if (active && total > 0) setDownloadProgress(Math.min(1, loaded / total))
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
          if (active) setDownloadProgress(1)
        } catch (rangeError) {
          if (!active) throw rangeError
          lastProgressAt = Date.now()
          const buffer = await apiPdf(fileEndpoint, {
            signal: controller.signal,
            onProgress: (fraction) => {
              lastProgressAt = Date.now()
              if (active) setDownloadProgress(fraction)
            },
          })
          const data = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer.slice(0))
          doc = await pdfjsLib.getDocument({ data }).promise
        }
        if (!active) {
          doc.destroy()
          return
        }
        docRef.current = doc
        setTotalPages(doc.numPages)
        const start = clamp(Number(initialPageRef.current) || 1, 1, doc.numPages)
        const firstPage = await doc.getPage(start)
        if (!active) return
        const viewport = firstPage.getViewport({ scale: 1 })
        setPageSize({ width: viewport.width, height: viewport.height })
        setPage(start)
        setStatus('ready')
      } catch (err) {
        if (!active || err?.name === 'AbortError') return
        setError(errorMessage(err))
        setStatus('error')
      }
    })()

    return () => {
      active = false
      clearInterval(watchdog)
      controller.abort()
      try { renderTaskRef.current?.cancel() } catch { /* already done */ }
      docRef.current?.destroy()
      docRef.current = null
    }
    // initialPage is intentionally only applied on (re)load of a document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileEndpoint, loadAttempt])

  const fitScale = pageSize && containerWidth
    ? clamp(containerWidth / pageSize.width, 0.4, 3)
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
          setError(err?.message || 'Could not render this page.')
        }
      } finally {
        if (active) setRendering(false)
      }
    })()

    return () => {
      active = false
      try { renderTaskRef.current?.cancel() } catch { /* already done */ }
    }
  }, [effectiveScale, fileEndpoint, page, status])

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
      style={{
        position: focusMode ? 'fixed' : 'relative',
        inset: focusMode ? 0 : undefined,
        zIndex: focusMode ? 100 : undefined,
        height: focusMode ? '100dvh' : undefined,
        border: focusMode ? 0 : '1px solid var(--line)',
        borderRadius: focusMode ? 0 : 18,
        overflow: 'hidden',
        background: '#ece8df',
        minHeight: focusMode ? 0 : 'calc(100dvh - 90px)',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      {focusMode && onToggleFocusMode && (
        <button type="button" onClick={onToggleFocusMode} className="focus-exit" aria-label="Exit focus mode" aria-keyshortcuts="Escape" title="Exit focus mode (Esc)">
          Exit Focus
        </button>
      )}

      <div className="reader-mobile-chrome" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: focusMode ? 'max(52px, calc(10px + env(safe-area-inset-top))) 12px 10px' : '10px 12px', borderBottom: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', top: 0, zIndex: 2, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1 || status !== 'ready'}>Prev</button>
          <span className="sub" style={{ margin: 0, minWidth: 90, textAlign: 'center' }}>
            {totalPages ? `Page ${page} / ${totalPages}` : 'Loading…'}
          </span>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page + 1)} disabled={status !== 'ready' || (totalPages > 0 && page >= totalPages)}>Next</button>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn ghost sm" type="button" onClick={() => zoomBy(-0.25)} disabled={status !== 'ready'} aria-label="Zoom out">−</button>
          <button className="btn ghost sm" type="button" onClick={() => setZoom(null)} disabled={status !== 'ready'}>Fit</button>
          <button className="btn ghost sm" type="button" onClick={() => zoomBy(0.25)} disabled={status !== 'ready'} aria-label="Zoom in">+</button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className={focusMode ? 'reader-focus-mobile-content' : undefined}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onWheel={onWheel}
        style={{ flex: 1, overflow: 'auto', display: 'flex', justifyContent: 'flex-start', alignItems: 'flex-start', padding: focusMode ? 0 : 12, touchAction: 'pan-x pan-y pinch-zoom', background: '#d9d3c3' }}
      >
        {status === 'loading' && (
          <p className="sub" style={{ padding: 32 }}>
            Opening {title}…{downloadProgress > 0 && downloadProgress < 1 ? ` downloading ${Math.round(downloadProgress * 100)}%` : ''}
          </p>
        )}
        {status === 'error' && (
          <div style={{ padding: 24 }}>
            <p className="form-error" role="alert">{error || 'Could not open this document.'}</p>
            <button className="btn pri sm" type="button" onClick={() => setLoadAttempt((n) => n + 1)}>Try again</button>
          </div>
        )}
        {status === 'ready' && !imageUrl && <p className="sub" style={{ padding: 32 }}>Rendering page…</p>}
        {imageUrl && (
          <img
            className={focusMode ? 'reader-focus-mobile-page' : undefined}
            src={imageUrl}
            alt={`${title} — page ${page}`}
            draggable={false}
            onContextMenu={blockSave}
            onDragStart={blockSave}
            style={{
              // Fit mode: page as authored, scaled to the viewport.
              // Zoomed: explicit pixel width (pageSize × scale) so the
              // container scrolls/pans instead of shrinking it back.
              display: 'block',
              marginInline: 'auto',
              width: zoom == null ? 'auto' : `${displayWidth}px`,
              height: 'auto',
              maxWidth: zoom == null ? '100%' : 'none',
              maxHeight: zoom == null ? `calc(100dvh - ${focusMode ? '225px' : '210px'})` : 'none',
              objectFit: 'contain',
              background: '#fff',
              boxShadow: '0 2px 18px rgba(0,0,0,0.18)',
              opacity: rendering ? 0.65 : 1,
              pointerEvents: 'none',
            }}
          />
        )}
      </div>

      <div className="reader-mobile-chrome" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px calc(14px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', bottom: 0, zIndex: 2 }}>
        <button className="btn out sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1 || status !== 'ready'} style={{ minWidth: 110 }}>← Previous</button>
        <span className="sub" style={{ margin: 0, fontSize: 12 }}>{totalPages ? `${page} / ${totalPages}` : page}</span>
        <button className="btn pri sm" type="button" onClick={() => goTo(page + 1)} disabled={status !== 'ready' || (totalPages > 0 && page >= totalPages)} style={{ minWidth: 110 }}>Next →</button>
      </div>

      {speechEndpoint && (
        <div className="reader-mobile-chrome pointer-events-none absolute inset-x-0 bottom-16 z-30 flex justify-center">
          <div className="pointer-events-auto">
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

      <style>{`@media print { .pdf-image-reader { display: none !important; } }`}</style>
    </section>
  )
}
