import { useCallback, useEffect, useState } from 'react'
import { api, errorMessage } from '../api/client.js'

/**
 * Reads a protected PDF as server-converted page text.
 * Works in every browser (including phones) with no download/Open button.
 */
export default function PdfTextReader({ endpoint, initialPage = 1, onPageChange, title = 'Book' }) {
  const [page, setPage] = useState(Math.max(1, Number(initialPage) || 1))
  const [pageInput, setPageInput] = useState(String(Math.max(1, Number(initialPage) || 1)))
  const [totalPages, setTotalPages] = useState(0)
  const [text, setText] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(
    async (nextPage, signal) => {
      setLoading(true)
      setError('')
      try {
        const data = await api(`${endpoint}?page=${nextPage}`, { signal })
        const resolved = Math.max(1, Number(data.page) || nextPage)
        setText(data.text || '')
        setTotalPages(Number(data.totalPages) || 0)
        setPage(resolved)
        setPageInput(String(resolved))
        onPageChange?.(resolved)
      } catch (err) {
        if (err?.name !== 'AbortError') setError(errorMessage(err))
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [endpoint, onPageChange],
  )

  useEffect(() => {
    const controller = new AbortController()
    load(Math.max(1, Number(initialPage) || 1), controller.signal)
    return () => controller.abort()
    // Load once per document; page turns below own subsequent navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpoint])

  const goTo = (next) => {
    const value = Math.min(totalPages || Number.POSITIVE_INFINITY, Math.max(1, Number(next) || 1))
    if (!Number.isFinite(value)) return
    load(value)
  }

  return (
    <section
      style={{
        border: '1px solid var(--line)',
        borderRadius: 18,
        overflow: 'hidden',
        background: '#fff',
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
          background: 'var(--soft)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn ghost sm" type="button" onClick={() => goTo(page - 1)} disabled={page <= 1 || loading}>
            Previous
          </button>
          <span className="sub" style={{ margin: 0 }}>
            {totalPages ? `Page ${page} of ${totalPages}` : `Page ${page}`}
          </span>
          <button
            className="btn ghost sm"
            type="button"
            onClick={() => goTo(page + 1)}
            disabled={loading || (totalPages > 0 && page >= totalPages)}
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
          <button className="btn ghost sm" type="submit" disabled={loading}>
            Go
          </button>
        </form>
      </div>

      <article
        style={{
          padding: '28px 22px 36px',
          minHeight: '60vh',
          maxHeight: '75vh',
          overflowY: 'auto',
          color: '#1c2430',
          fontFamily: 'Georgia, "Times New Roman", serif',
          fontSize: 17,
          lineHeight: 1.75,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {loading ? (
          <p className="sub">Opening {title}…</p>
        ) : error ? (
          <p className="form-error">{error}</p>
        ) : text ? (
          text
        ) : (
          <p className="sub">
            This page has no readable text (it may be a scanned image page). Try the next page, or ask an admin to re-upload a
            text-based PDF.
          </p>
        )}
      </article>
    </section>
  )
}
