import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useBookProgress, useBooksLibrary, useBookCovers } from '../api/books.js'
import { errorMessage } from '../api/client.js'
import { BOOK_TABS, bookTabCounts, filterBooks, librarySummary } from '../lib/bookFilter.js'
import { useReportSummary } from '../api/reports.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { ConferenceKpiCard, componentKpiRows } from '../components/ConferenceKpi.jsx'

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
  const { progress, markCompleted, loading: progressLoading } = useBookProgress()
  const covers = useBookCovers(books)

  // Library counts derive from live progress over ALL Admin DB
  // books, so Done/unmark moves them immediately (the fetched
  // summary is only the pre-progress fallback). This is the whole
  // library — not the 2027 required list below.
  const live = librarySummary(allBooks, progress)
  const total = allBooks.length ? live.total : summary?.total ?? 0
  const completed =
    progressLoading && summary ? summary.completed : live.completed
  // 2027 required-books KPI per conference (Admin targets, backend
  // gender-filtered) + the cannot-read audio note that used to sit
  // on the dashboard.
  const { data: report, isLoading: reportLoading } = useReportSummary()
  const { user } = useAuth()
  const showWomen = user?.role === 'admin' || user?.gender === 'female'
  const tabs = BOOK_TABS.filter((tab) => tab.key !== 'women' || showWomen)
  const kpiRows = componentKpiRows(report?.conferences, 'books')
  const audioNote = report?.assignment2027?.audio?.note
  const requiredCount = report?.assignment2027?.requiredBooks?.length || 0
  const audienceLabel =
    report?.assignment2027?.audience === 'youth' ? 'Youth' : 'Adult'
  const toggleCompleted = async (bookId, completedValue) => {
    // Optimistic: row + library/KPI counts move now; failure rolls
    // back with an error toast (see useBookProgress).
    try {
      await markCompleted(bookId, completedValue)
    } catch {
      // Already rolled back + toasted.
    }
  }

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
      <main className="ui-page books-main">

        {searchOpen && (
          <label className="ui-search books-search">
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

        <h2 className="ui-page-title">2027 required books</h2>
        <p className="ui-page-sub">
          {requiredCount > 0
            ? `${audienceLabel} list of ${requiredCount}. Targets count only these.`
            : 'Targets count only the required list.'}
        </p>
        <ConferenceKpiCard
          rows={kpiRows}
          unit="books"
          ariaLabel="2027 required-book conference targets"
          loading={reportLoading}
        />
        {(summary || allBooks.length > 0) && (
          <p className="ui-note-line">
            Library: {completed} of {total} completed.
            {audioNote ? ` ${audioNote}` : ' If you cannot read, listen to the audio books and audio Bible at least 3 times.'}
          </p>
        )}

        <div className="ui-segmented books-tabs" role="tablist" aria-label="Book audiences">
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

        <section className="ui-card books-card" aria-label="Books">
          {books.map((book) => {
            const state = progress[book.id] || {}
            const isCompleted = Boolean(state.completed)
            return (
              <article key={book.id} className="books-row">
                <Link className="books-cover" to={`/books/${encodeURIComponent(book.id)}`} aria-label={`Open ${book.title}`}>
                  {covers[book.id] ? (
                    <img src={covers[book.id]} alt="" />
                  ) : (
                    <span className="books-cover-blank"><Icon name="book" /></span>
                  )}
                </Link>
                <Link className="books-row-text" to={`/books/${encodeURIComponent(book.id)}`}>
                  <strong>{book.title}</strong>
                  <span>
                    {book.author ? `${book.author} · ` : ''}
                    {!book.pdf
                      ? 'No file uploaded yet'
                      : isCompleted
                        ? 'Read again'
                        : state.percent > 0
                          ? `${Math.round(state.percent)}% read`
                          : 'Read'}
                  </span>
                </Link>
                <button
                  type="button"
                  className={`ui-check${isCompleted ? ' on' : ''}`}
                  onClick={() => toggleCompleted(book.id, !isCompleted)}
                  title={isCompleted ? 'Unmark as completed' : 'Mark as completed'}
                  aria-label={isCompleted ? `Unmark ${book.title} as completed` : `Mark ${book.title} as completed`}
                  aria-pressed={isCompleted}
                >
                  <Icon name="check" />
                </button>
              </article>
            )
          })}

          {library.isLoading && <p className="ui-note" role="status">Loading books…</p>}
          {!library.isLoading && !books.length && !library.error && (
            <p className="ui-note">
              {debouncedSearch
                ? `No books match “${debouncedSearch}”${audience !== 'all' ? ' in this audience' : ''}.`
                : audience !== 'all'
                  ? 'No books in this audience yet.'
                  : 'No books have been uploaded yet. Books added by an admin will appear here.'}
            </p>
          )}
        </section>

      </main>
    </AppShell>
  )
}
