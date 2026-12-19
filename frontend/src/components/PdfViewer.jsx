import { useCallback, useEffect, useRef, useState } from 'react'
import * as pdfjs from 'pdfjs-dist'

// Render on the main thread to avoid worker-loading failures in some deployments.
// The PDFs are admin documents, so this is a safe reliability tradeoff.
pdfjs.GlobalWorkerOptions.workerSrc = ''

function copyBytes(data) {
  if (data instanceof Uint8Array) return data.slice()
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0))
  throw new Error('No PDF data was provided.')
}

export default function PdfViewer({ data, initialPage = 1, onPageChange, title = 'PDF' }) {
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const docRef = useRef(null)
  const renderRef = useRef(null)
  const [doc, setDoc] = useState(null)
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [pages, setPages] = useState(0)
  const [scale, setScale] = useState(1)
  const [fitWidth, setFitWidth] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')

    const task = pdfjs.getDocument({
      data: copyBytes(data),
      disableWorker: true,
      isEvalSupported: false,
    })

    task.promise.then((loaded) => {
        if (!active) {
          loaded.destroy()
          return
        }
        docRef.current = loaded
        setDoc(loaded)
        setPages(loaded.numPages)
        setPage(Math.min(Math.max(1, Number(initialPage) || 1), loaded.numPages))
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err?.message || 'This PDF could not be opened.')
        setLoading(false)
      })

    return () => {
      active = false
      try {
        renderRef.current?.cancel()
      } catch {
        // Ignore cancellation errors.
      }
      docRef.current?.destroy()
      docRef.current = null
    }
  }, [data, initialPage])

  useEffect(() => {
    if (!doc) return undefined
    let active = true

    try {
      renderRef.current?.cancel()
    } catch {
      // Ignore cancellation errors.
    }

    doc
      .getPage(page)
      .then((pdfPage) => {
        if (!active) return null
        const base = pdfPage.getViewport({ scale: 1 })
        const available = (wrapRef.current?.clientWidth || 800) - 8
        const target = fitWidth ? Math.max(0.4, Math.min(3, available / base.width)) : scale
        if (fitWidth && Math.abs(target - scale) > 0.01) {
          setScale(target)
          return null
        }

        const viewport = pdfPage.getViewport({ scale: target })
        const dpr = Math.min(window.devicePixelRatio || 1, 2)
        const canvas = canvasRef.current
        if (!canvas) return null

        canvas.width = Math.floor(viewport.width * dpr)
        canvas.height = Math.floor(viewport.height * dpr)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`

        const context = canvas.getContext('2d')
        const transform = dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0]
        const task = pdfPage.render({ canvasContext: context, viewport, transform })
        renderRef.current = task
        return task.promise
      })
      .catch((err) => {
        if (active && err?.name !== 'RenderingCancelledException') {
          setError(err?.message || 'This page could not be rendered.')
        }
      })

    return () => {
      active = false
      try {
        renderRef.current?.cancel()
      } catch {
        // Ignore cancellation errors.
      }
    }
  }, [doc, page, scale, fitWidth])

  const goTo = useCallback(
    (next) => {
      const value = Math.min(pages, Math.max(1, Number(next) || 1))
      setPage(value)
      onPageChange?.(value)
    },
    [onPageChange, pages],
  )

  const zoom = useCallback(
    (direction) => {
      setFitWidth(false)
      setScale((current) => Math.max(0.5, Math.min(3, Number((current + direction * 0.15).toFixed(2)))))
    },
    [],
  )

  return (
    <section
      style={{
        border: '1px solid var(--line)',
        borderRadius: 18,
        background: 'var(--soft)',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
          padding: '10px 14px',
          borderBottom: '1px solid var(--line)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1 || !doc}>
            Previous
          </button>
          <span className="sub" style={{ margin: 0 }}>
            {doc ? `Page ${page} of ${pages}` : 'Opening…'}
          </span>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page + 1)} disabled={page >= pages || !doc}>
            Next
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn ghost sm" type="button" onClick={() => zoom(-1)} disabled={!doc}>
            −
          </button>
          <button className="btn ghost sm" type="button" onClick={() => setFitWidth(true)} disabled={!doc}>
            Fit
          </button>
          <button className="btn ghost sm" type="button" onClick={() => zoom(1)} disabled={!doc}>
            +
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        style={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-start',
          minHeight: '70vh',
          maxHeight: '78vh',
          overflow: 'auto',
          padding: 12,
          background: '#fff',
        }}
      >
        {loading && <p className="sub" style={{ padding: 32 }}>Opening {title}…</p>}
        {error && <p className="form-error" style={{ padding: 32 }}>{error}</p>}
        {doc && !error && <canvas ref={canvasRef} style={{ display: 'block', maxWidth: 'none' }} />}
      </div>
    </section>
  )
}
