import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useBookProgress, useBooksLibrary, useBookCovers } from '../api/books.js'
import { errorMessage } from '../api/client.js'

const PAGE_SIZE = 8

export default function Books() {
  const [audience, setAudience] = useState('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [shown, setShown] = useState(PAGE_SIZE)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => { setShown(PAGE_SIZE) }, [audience, debouncedSearch])

  const library = useBooksLibrary({ search: debouncedSearch, audience })
  const books = library.data?.books || []
  const summary = library.data?.summary || null
  const tabs = library.data?.tabs || [{ key: 'all', label: 'All' }]
  const { progress, markCompleted } = useBookProgress()
  const covers = useBookCovers(books)

  useEffect(() => {
    if (tabs.length && !tabs.some((tab) => tab.key === audience)) setAudience('all')
  }, [tabs, audience])

  const total = summary?.total ?? 0
  const completed = summary?.completed ?? 0
  const percent = total > 0 ? Math.round((completed / total) * 100) : 0
  const visibleBooks = books.slice(0, shown)
  const remaining = books.length - visibleBooks.length

  return (
    <AppShell bare>
      <main className="screen">
        <header className="screen-head">
          <button
            type="button"
            className="dash-head-btn"
            aria-label="Open menu"
            onClick={() => window.dispatchEvent(new CustomEvent('horemow:menu'))}
          >
            <Icon name="menu" />
          </button>
          <h1>HOREMOW Books</h1>
          <button
            type="button"
            className="dash-head-btn screen-head-right"
            aria-label={searchOpen ? 'Close search' : 'Search books'}
            aria-expanded={searchOpen}
            onClick={() => {
              setSearchOpen((open) => !open)
              if (searchOpen) setSearch('')
            }}
          >
            <Icon name="search" />
          </button>
        </header>

        {searchOpen && (
          <label className="books-search">
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search title or author"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search books by title or author"
              autoFocus
            />
          </label>
        )}

        <section className="books-summary" aria-label="Reading progress">
          <p>
            <strong>{summary ? `${completed} of ${total}` : '—'}</strong>
            {' '}books completed
          </p>
          <span className="dash-track" aria-hidden="true">
            <i style={{ width: `${percent}%` }} />
          </span>
        </section>

        <div className="books-tabs" role="tablist" aria-label="Book audiences">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={audience === tab.key}
              className={audience === tab.key ? 'on' : ''}
              onClick={() => setAudience(tab.key)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {library.error && (
          <div className="auth-err dash-error" role="alert">
            <span>{errorMessage(library.error)}</span>
            <button type="button" className="btn out sm" onClick={() => library.refetch()}>Retry</button>
          </div>
        )}

        <section className="books-list" aria-label="Books">
          {visibleBooks.map((book) => {
            const state = progress[book.id] || {}
            const isCompleted = Boolean(state.completed)
            return (
              <article key={book.id} className="book-row">
                <Link className="book-row-cover" to={`/books/${encodeURIComponent(book.id)}`} aria-label={`Open ${book.title}`}>
                  {covers[book.id] ? (
                    <img src={covers[book.id]} alt="" />
                  ) : (
                    <span className="book-row-cover-blank"><Icon name="book" /></span>
                  )}
                </Link>
                <div className="book-row-body">
                  <h2>{book.title}</h2>
                  {book.author && <p className="book-row-author">{book.author}</p>}
                  {!book.pdf && <p className="book-row-note">No file uploaded yet</p>}
                  {state.percent > 0 && !isCompleted && (
                    <p className="book-row-note">{Math.round(state.percent)}% read</p>
                  )}
                  <div className="book-row-foot">
                    {isCompleted ? (
                      <span className="book-row-completed"><Icon name="check" /> Completed</span>
                    ) : (
                      <button
                        type="button"
                        className="book-row-done"
                        onClick={() => markCompleted(book.id, true)}
                        title="Mark as completed (e.g. finished the hard copy)"
                      >
                        <Icon name="check" /> Done
                      </button>
                    )}
                    <Link
                      className={`book-row-read${isCompleted ? ' again' : ''}`}
                      to={`/books/${encodeURIComponent(book.id)}`}
                    >
                      {isCompleted ? 'Read again' : 'Read'}
                    </Link>
                  </div>
                </div>
              </article>
            )
          })}

          {library.isLoading && <p className="dash-empty">Loading books…</p>}
          {!library.isLoading && !books.length && !library.error && (
            <div className="msg-empty">
              <p>{debouncedSearch
                ? `No books match “${debouncedSearch}”.`
                : audience !== 'all'
                  ? 'No books in this audience yet.'
                  : 'No books have been uploaded yet.'}</p>
              <p>Books added by an admin will appear here.</p>
            </div>
          )}
        </section>

        {remaining > 0 && (
          <button type="button" className="books-more" onClick={() => setShown((n) => n + PAGE_SIZE)}>
            {remaining} more {remaining === 1 ? 'book' : 'books'} in your library
          </button>
        )}
      </main>
    </AppShell>
  )
}
