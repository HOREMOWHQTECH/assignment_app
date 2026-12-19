import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useAllBooks, useBookProgress } from '../api/books.js'
import { apiPdf, errorMessage } from '../api/client.js'

export default function BookReader() {
  const { bookId } = useParams()
  const allBooks = useAllBooks()
  const book = allBooks.find((b) => b.id === bookId)
  const { progress, update, markCompleted } = useBookProgress()
  const saved = progress[bookId] || {}
  const [pdfUrl, setPdfUrl] = useState('')
  const [page, setPage] = useState(Math.max(1, Number(saved.page) || 1))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!book?.pdf) return undefined
    let active = true
    const controller = new AbortController()
    let objectUrl = ''
    setError('')
    setLoading(true)

    apiPdf(`/books/${bookId}/file`, { signal: controller.signal })
      .then((data) => {
        if (!active) return
        const blob = new Blob([data], { type: 'application/pdf' })
        objectUrl = URL.createObjectURL(blob)
        setPdfUrl(objectUrl)
      })
      .catch((err) => {
        if (active && err?.name !== 'AbortError') setError(errorMessage(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [bookId, book?.pdf])

  useEffect(() => {
    if (!book) return
    update(bookId, {}).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, book])

  const savePage = async () => {
    try {
      await update(bookId, { page: Math.max(1, Number(page) || 1) })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  if (!book) {
    return (
      <AppShell>
        <main style={{ padding: 40 }}>
          <h1>Book not found</h1>
          <Link className="btn pri" to="/books">Back to books</Link>
        </main>
      </AppShell>
    )
  }

  const viewerUrl = pdfUrl ? `${pdfUrl}#page=${Math.max(1, Number(page) || 1)}&toolbar=0&navpanes=0` : ''

  return (
    <AppShell>
      <main className="reader">
        <div className="reader-top">
          <Link className="btn ghost sm" to="/books">
            <Icon name="arrow" style={{ transform: 'rotate(180deg)' }} /> Library
          </Link>
          <div className="reader-title">
            <strong>{book.title}</strong>
            <span>{book.author} · {book.pdf ? 'PDF document' : 'No PDF uploaded'}{saved.page ? ` · Resume at page ${saved.page}` : ''}</span>
          </div>
          {!saved.completed && (
            <button className="btn pri" type="button" onClick={() => markCompleted(bookId, true)}>
              <Icon name="check" /> Mark completed
            </button>
          )}
        </div>

        <div className="msg-form" style={{ maxWidth: 420, marginBottom: 10 }}>
          <input type="number" min="1" value={page} onChange={(e) => setPage(e.target.value)} aria-label="Page" />
          <button className="btn out" type="button" onClick={savePage}>Save page</button>
        </div>

        {error && <p className="form-error">{error}</p>}

        {book.pdf ? (
          <div className="book-page" style={{ minHeight: '75vh', padding: 0, overflow: 'hidden' }}>
            {viewerUrl ? (
              <object
                data={viewerUrl}
                type="application/pdf"
                aria-label={book.title}
                style={{ width: '100%', height: '75vh', border: 0, borderRadius: 18, display: 'block', background: '#fff' }}
              >
                <iframe
                  src={viewerUrl}
                  title={book.title}
                  style={{ width: '100%', height: '75vh', border: 0, borderRadius: 18, display: 'block', background: '#fff' }}
                />
              </object>
            ) : (
              <p style={{ padding: 32, color: 'var(--muted)', textAlign: 'center' }}>
                {loading ? 'Loading PDF…' : error ? 'Could not load the PDF.' : 'Preparing PDF…'}
              </p>
            )}
          </div>
        ) : (
          <div className="book-page" style={{ textAlign: 'center', padding: 48 }}>
            <p style={{ color: 'var(--muted)' }}>This book has no uploaded PDF yet.</p>
          </div>
        )}

        {saved.completed && (
          <p className="reader-done"><Icon name="star" /> You finished “{book.title}” — well done!</p>
        )}
      </main>
    </AppShell>
  )
}
