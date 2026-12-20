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
        <div className="reader-top" style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <Link className="btn ghost sm" to="/books" style={{ flexShrink: 0 }}>
            <Icon name="arrow" style={{ transform: 'rotate(180deg)' }} /> Library
          </Link>
          <div className="reader-title" style={{ minWidth: 0, flex: '1 1 180px' }}>
            <strong style={{ display: 'block', lineHeight: 1.25 }}>{book.title}</strong>
            <span style={{ fontSize: 12 }}>{book.author}{saved.page ? ` · Page ${saved.page}` : ''}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {!saved.completed && (
              <button className="btn pri sm" type="button" onClick={() => markCompleted(bookId, true)}>
                <Icon name="check" /> Done
              </button>
            )}
          </div>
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
