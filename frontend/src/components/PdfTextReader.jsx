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

  const fetchPage = useCallback(
    async (nextPage, signal) => {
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
    },
    [endpoint],
  )

  const showPage = useCallback((data) => {
    setText(data.text || '')
    setTotalPages(Number(data.totalPages) || 0)
    setPage(data.page)
    setPageInput(String(data.page))
    onPageChange?.(data.page)
  }, [onPageChange])

  const load = useCallback(
    async (nextPage, { prefetch = false } = {}) => {
      const id = ++requestRef.current
      if (!prefetch) {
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
      }
      try {
        const data = await fetchPage(nextPage)
        if (id !== requestRef.current) return
        showPage(data)
        setError('')
        // Prefetch next page for instant forward turns.
        if (data.totalPages && data.page < data.totalPages) {
          void fetchPage(data.page + 1).catch(() => {})
        }
      } catch (err) {
        if (id !== requestRef.current || err?.name === 'AbortError') return
        if (!text && !cacheRef.current.size) setError(errorMessage(err))
      } finally {
        if (id === requestRef.current) {
          setLoading(false)
          setSwitching(false)
        }
      }
    },
    [fetchPage, showPage, text],
  )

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

  return (
    <section
      style={{
        border: '1px solid var(--line)',
        borderRadius: 18,
        overflow: 'hidden',
        background: '#f8f5ef',
        minHeight: 'calc(100vh - 120px)',
        display: 'flex',
        flexDirection: 'column',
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
          background: 'rgba(248,245,239,0.96)',
          position: 'sticky',
          top: 0,
          zIndex: 2,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1}>
            Previous
          </button>
          <span className="sub" style={{ margin: 0, minWidth: 110, textAlign: 'center' }}>
            {totalPages ? `Page ${page} of ${totalPages}` : `Page ${page}`}
            {switching ? '…' : ''}
          </span>
          <button
            className="btn ghost sm"
            type="button"
            onClick={() => goTo(page + 1)}
            disabled={totalPages > 0 && page >= totalPages}
          >
            Next
          </button>
        </div>
        <form
          style={{ display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}
          onSubmit={(event) => {
            event.preventDefault()
            goTo(Number(pageInput) || 1)
          }}
        >
          <input
            type="number"
            min="1"
            max={totalPages || undefined}
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            aria-label="Go to page"
            style={{ width: 72, padding: '6px 8px' }}
          />
          <button className="btn ghost sm" type="submit">Go</button>
        </form>
      </div>

      <article
        style={{
          padding: '34px 24px 48px',
          flex: 1,
          maxWidth: 860,
          width: '100%',
          margin: '0 auto',
          color: '#1d2430',
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: 18,
          lineHeight: 1.9,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          opacity: switching ? 0.72 : 1,
          transition: 'opacity 120ms ease',
        }}
      >
        {loading && !text ? (
          <p className="sub">Opening {title}…</p>
        ) : error && !text ? (
          <p className="form-error">{error}</p>
        ) : text ? (
          text
        ) : (
          <p className="sub">
            This page has no readable text (it may be a scanned image page). Try the next page.
          </p>
        )}
      </article>
    </section>
  )
}
