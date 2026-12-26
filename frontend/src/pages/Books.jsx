import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useBookProgress, useBooksLibrary, useBookCovers } from '../api/books.js'
import { errorMessage } from '../api/client.js'
import { BOOK_TABS, bookTabCounts, filterBooks } from '../lib/bookFilter.js'
import { useReportSummary } from '../api/reports.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { ConferenceKpiGrid, componentKpiRows } from '../components/ConferenceKpi.jsx'

export default function Books() {
  const [audience, setAudience] = useState('all')
  const [searchOpen, setSearchOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  const library = useBooksLibrary()
  const allBooks = library.data?.books || []
  const books = filterBooks(allBooks, { audience, search: debouncedSearch })
  const counts = bookTabCounts(allBooks, debouncedSearch)
  const summary = library.data?.summary || null
  const { progress, markCompleted } = useBookProgress()
  const covers = useBookCovers(books)

  const total = summary?.total ?? 0
  const completed = summary?.completed ?? 0
  // 2027 required-books KPI per conference (Admin targets, backend
  // gender-filtered) + the cannot-read audio note that used to sit
  // on the dashboard.
  const { data: report, isLoading: reportLoading } = useReportSummary()
  const { user } = useAuth()
  const showWomen = user?.role === 'admin' || user?.gender === 'female'
  const tabs = BOOK_TABS.filter((tab) => tab.key !== 'women' || showWomen)
  const kpiRows = componentKpiRows(report?.conferences, 'books')
  const audioNote = report?.assignment2027?.audio?.note

  return (
    <AppShell
      title="HOREMOW Books"
      headerActions={(
        <button
          type="button"
          className="app-header-menu"
          aria-label={searchOpen ? 'Close search' : 'Search books'}
          aria-expanded={searchOpen}
          onClick={() => {
            setSearchOpen((open) => !open)
            if (searchOpen) setSearch('')
          }}
        >
          <Icon name="search" />
        </button>
      )}
    >
      <main className="screen">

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

        <ConferenceKpiGrid
          rows={kpiRows}
          unit="books"
          ariaLabel="Conference book targets"
          loading={reportLoading}
        />
        {summary && (
          <p className="dash-note">{completed} of {total} books in the library completed</p>
        )}
        {audioNote && <p className="dash-note">{audioNote}</p>}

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
              <span className="books-tab-count">{counts[tab.key]}</span>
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
          {books.map((book) => {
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
                ? `No books match “${debouncedSearch}”${audience !== 'all' ? ' in this audience' : ''}.`
                : audience !== 'all'
                  ? 'No books in this audience yet.'
                  : 'No books have been uploaded yet.'}</p>
              <p>Books added by an admin will appear here.</p>
            </div>
          )}
        </section>

      </main>
    </AppShell>
  )
}
