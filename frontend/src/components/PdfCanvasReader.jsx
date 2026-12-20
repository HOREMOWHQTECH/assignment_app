import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { apiPdf, errorMessage } from '../api/client.js'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc

function clamp(n, min, max) { return Math.max(min, Math.min(max, n)) }

export default function PdfCanvasReader({ fileEndpoint, initialPage = 1, onPageChange, title = 'Book' }) {
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const docRef = useRef(null)
  const renderTaskRef = useRef(null)
  const touchRef = useRef(null)
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [error, setError] = useState('')
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [totalPages, setTotalPages] = useState(0)
  const [scale, setScale] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setStatus('loading')
    setError('')
    ;(async () => {
      try {
        const buffer = await apiPdf(fileEndpoint, { signal: controller.signal })
        const data = buffer instanceof Uint8Array ? buffer.slice() : new Uint8Array(buffer.slice(0))
        const task = pdfjsLib.getDocument({ data })
        const doc = await task.promise
        if (!active) { doc.destroy(); return }
        docRef.current = doc
        setTotalPages(doc.numPages)
        const start = clamp(Number(initialPage) || 1, 1, doc.numPages)
        setPage(start)
        onPageChange?.(start)
        setStatus('ready')
      } catch (err) {
        if (!active || err?.name === 'AbortError') return
        setError(errorMessage(err))
        setStatus('error')
      }
    })()
    return () => {
      active = false
      controller.abort()
      try { renderTaskRef.current?.cancel() } catch {}
      docRef.current?.destroy()
      docRef.current = null
    }
  }, [fileEndpoint, initialPage, onPageChange])

  useEffect(() => {
    const doc = docRef.current
    if (!doc || status !== 'ready') return undefined
    let active = true
    ;(async () => {
      try {
        try { renderTaskRef.current?.cancel() } catch {}
        const pdfPage = await doc.getPage(page)
        if (!active) return
        const base = pdfPage.getViewport({ scale: 1 })
        const available = Math.max(280, (wrapRef.current?.clientWidth || 800) - 16)
        const nextScale = fitWidth ? clamp(available / base.width, 0.4, 3) : scale
        if (fitWidth && Math.abs(nextScale - scale) > 0.01) { setScale(nextScale); return }
        const viewport = pdfPage.getViewport({ scale: nextScale })
        const canvas = canvasRef.current
        if (!canvas) return
        const context = canvas.getContext('2d', { alpha: false })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        context.setTransform(dpr, 0, 0, dpr, 0, 0)
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, viewport.width, viewport.height)
        const task = pdfPage.render({ canvasContext: context, viewport })
        renderTaskRef.current = task
        await task.promise
      } catch (err) {
        if (active && err?.name !== 'RenderingCancelledException') setError(err?.message || 'Could not render this page.')
      }
    })()
    return () => { active = false; try { renderTaskRef.current?.cancel() } catch {} }
  }, [page, scale, fitWidth, status])

  const goTo = useCallback((next) => {
    setPage((p) => {
      const value = clamp(Number(next) || p, 1, totalPages || p)
      onPageChange?.(value)
      return value
    })
  }, [totalPages, onPageChange])

  const onTouchStart = (e) => { const t = e.changedTouches?.[0]; if (t) touchRef.current = { x: t.clientX, y: t.clientY } }
  const onTouchEnd = (e) => {
    const s = touchRef.current; const t = e.changedTouches?.[0]; touchRef.current = null
    if (!s || !t) return
    const dx = t.clientX - s.x; const dy = t.clientY - s.y
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
    goTo(dx < 0 ? page + 1 : page - 1)
  }

  return (
    <section style={{ border: '1px solid var(--line)', borderRadius: 18, overflow: 'hidden', background: '#ece8df', minHeight: 'calc(100dvh - 90px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', top: 0, zIndex: 2, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1}>Prev</button>
          <span className="sub" style={{ margin: 0, minWidth: 90, textAlign: 'center' }}>{totalPages ? `Page ${page} / ${totalPages}` : 'Loading…'}</span>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page + 1)} disabled={totalPages > 0 && page >= totalPages}>Next</button>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn ghost sm" type="button" onClick={() => { setFitWidth(false); setScale((s) => clamp(Number((s - 0.1).toFixed(2)), 0.5, 3)) }}>−</button>
          <button className="btn ghost sm" type="button" onClick={() => setFitWidth(true)}>Fit</button>
          <button className="btn ghost sm" type="button" onClick={() => { setFitWidth(false); setScale((s) => clamp(Number((s + 0.1).toFixed(2)), 0.5, 3)) }}>+</button>
        </div>
      </div>

      <div ref={wrapRef} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} style={{ flex: 1, overflow: 'auto', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: 10, touchAction: 'pan-y' }}>
        {status === 'loading' && <p className="sub" style={{ padding: 32 }}>Opening {title}…</p>}
        {status === 'error' && <p className="form-error" style={{ padding: 24 }}>{error || 'Could not open this book.'}</p>}
        <canvas ref={canvasRef} style={{ display: status === 'ready' ? 'block' : 'none', maxWidth: '100%', height: 'auto', background: '#fff', boxShadow: '0 2px 18px rgba(0,0,0,0.12)' }} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px calc(14px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', bottom: 0, zIndex: 2 }}>
        <button className="btn out sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1} style={{ minWidth: 110 }}>← Previous</button>
        <span className="sub" style={{ margin: 0, fontSize: 12 }}>{totalPages ? `${page} / ${totalPages}` : page}</span>
        <button className="btn pri sm" type="button" onClick={() => goTo(page + 1)} disabled={totalPages > 0 && page >= totalPages} style={{ minWidth: 110 }}>Next →</button>
      </div>
    </section>
  )
}
