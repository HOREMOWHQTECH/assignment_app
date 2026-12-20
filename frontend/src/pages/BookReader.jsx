import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import PdfTextReader from '../components/PdfTextReader.jsx'
import { useAllBooks, useBookProgress } from '../api/books.js'
import { errorMessage } from '../api/client.js'

export default function BookReader() {
  const { bookId } = useParams()
  const allBooks = useAllBooks()
  const book = allBooks.find((b) => b.id === bookId)
  const { progress, update, markCompleted } = useBookProgress()
  const saved = progress[bookId] || {}
  const [page, setPage] = useState(Math.max(1, Number(saved.page) || 1))
  const [error, setError] = useState('')

  useEffect(() => {
    if (!book) return
    update(bookId, {}).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId, book])

  useEffect(() => {
    if (saved.page) setPage(Math.max(1, Number(saved.page) || 1))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId])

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

  return (
    <AppShell>
      <main className="reader">
        <div className="reader-top">
          <Link className="btn ghost sm" to="/books">
            <Icon name="arrow" style={{ transform: 'rotate(180deg)' }} /> Library
          </Link>
          <div className="reader-title">
            <strong>{book.title}</strong>
            <span>{book.author} · {book.pdf ? 'Readable online' : 'No PDF uploaded'}{saved.page ? ` · Resume at page ${saved.page}` : ''}</span>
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
          <PdfTextReader
            endpoint={`/books/${bookId}/pages`}
            initialPage={Math.max(1, Number(saved.page) || 1)}
            onPageChange={setPage}
            title={book.title}
          />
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
