import { useCallback, useEffect, useRef, useState } from 'react'
import { api, errorMessage } from '../api/client.js'

/**
 * Reads a protected PDF as server-converted page text.
 * Keeps the current page visible while the next one loads (no flash).
 */
export default function PdfTextReader({ endpoint, initialPage = 1, onPageChange, title = 'Book' }) {
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [pageInput, setPageInput] = useState(String(Math.max(1, Number(initialPage) || 1)))
  const [totalPages, setTotalPages] = useState(0)
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [switching, setSwitching] = useState(false)
  const [error, setError] = useState('')
  const cacheRef = useRef(new Map())
  const requestRef = useRef(0)
  const touchRef = useRef(null)

  const fetchPage = useCallback(async (nextPage, signal) => {
    const key = String(nextPage)
    const cached = cacheRef.current.get(key)
    if (cached) return cached
    const data = await api(`${endpoint}?page=${nextPage}`, { signal })
    const normalized = {
      page: Math.max(1, Number(data.page) || nextPage),
      totalPages: Number(data.totalPages) || 0,
      text: data.text || '',
    }
    cacheRef.current.set(String(normalized.page), normalized)
    return normalized
  }, [endpoint])

  const showPage = useCallback((data) => {
    setText(data.text || '')
    setTotalPages(Number(data.totalPages) || 0)
    setPage(data.page)
    setPageInput(String(data.page))
    onPageChange?.(data.page)
  }, [onPageChange])

  const load = useCallback(async (nextPage) => {
    const id = ++requestRef.current
    const cached = cacheRef.current.get(String(nextPage))
    if (cached) {
      showPage(cached)
      setError('')
      setLoading(false)
      setSwitching(false)
    } else if (text) {
      setSwitching(true)
      setError('')
    } else {
      setLoading(true)
      setError('')
    }
    try {
      const data = await fetchPage(nextPage)
      if (id !== requestRef.current) return
      showPage(data)
      setError('')
      if (data.totalPages && data.page < data.totalPages) void fetchPage(data.page + 1).catch(() => {})
      if (data.page > 1) void fetchPage(data.page - 1).catch(() => {})
    } catch (err) {
      if (id !== requestRef.current || err?.name === 'AbortError') return
      if (!text && !cacheRef.current.size) setError(errorMessage(err))
    } finally {
      if (id === requestRef.current) { setLoading(false); setSwitching(false) }
    }
  }, [fetchPage, showPage, text])

  useEffect(() => {
    cacheRef.current = new Map()
    requestRef.current += 1
    setText('')
    setTotalPages(0)
    load(Math.max(1, Number(initialPage) || 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint])

  const goTo = (next) => {
    const value = Math.min(totalPages || Number.POSITIVE_INFINITY, Math.max(1, Number(next) || 1))
    if (!Number.isFinite(value) || value === page) return
    load(value)
  }

  const onTouchStart = (e) => {
    const t = e.changedTouches?.[0]
    if (!t) return
    touchRef.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e) => {
    const start = touchRef.current
    const t = e.changedTouches?.[0]
    touchRef.current = null
    if (!start || !t) return
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return
    if (dx < 0) goTo(page + 1)
    else goTo(page - 1)
  }

  return (
    <section style={{ border: '1px solid var(--line)', borderRadius: 18, overflow: 'hidden', background: '#f8f5ef', minHeight: 'calc(100dvh - 90px)', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', borderBottom: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', top: 0, zIndex: 2 }}>
        <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1} style={{ minWidth: 44 }}>Prev</button>
        <div style={{ textAlign: 'center', lineHeight: 1.2 }}>
          <div className="sub" style={{ margin: 0, fontSize: 13, color: '#333' }}>{totalPages ? `Page ${page} / ${totalPages}` : `Page ${page}`}{switching ? '…' : ''}</div>
          <div style={{ fontSize: 11, color: '#7a7468' }}>Swipe left or right to turn pages</div>
        </div>
        <button className="btn ghost sm" type="button" onClick={() => goTo(page + 1)} disabled={totalPages > 0 && page >= totalPages} style={{ minWidth: 44 }}>Next</button>
      </div>

      <article
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
        style={{ padding: '28px 20px 56px', flex: 1, maxWidth: 860, width: '100%', margin: '0 auto', color: '#1d2430', fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 18, lineHeight: 1.9, whiteSpace: 'pre-wrap', wordBreak: 'break-word', opacity: switching ? 0.72 : 1, transition: 'opacity 120ms ease', touchAction: 'pan-y' }}
      >
        {loading && !text ? (
          <p className="sub">Opening {title}…</p>
        ) : error && !text ? (
          <p className="form-error">{error}</p>
        ) : text ? (
          text
        ) : (
          <p className="sub">This page has no readable text (it may be a scanned image page). Try the next page.</p>
        )}
      </article>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px calc(14px + env(safe-area-inset-bottom))', borderTop: '1px solid var(--line)', background: 'rgba(248,245,239,0.97)', position: 'sticky', bottom: 0, zIndex: 2 }}>
        <button className="btn out sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1} style={{ minWidth: 110 }}>← Previous</button>
        <span className="sub" style={{ margin: 0, fontSize: 12 }}>{totalPages ? `${page} / ${totalPages}` : page}</span>
        <button className="btn pri sm" type="button" onClick={() => goTo(page + 1)} disabled={totalPages > 0 && page >= totalPages} style={{ minWidth: 110 }}>Next →</button>
      </div>
    </section>
  )
}
