import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useCommentaries, useCommentarySearch } from '../api/commentaries.js'
import { errorMessage } from '../api/client.js'

// Exact reference (Commentaries.pdf): menu / Bible & Commentary / theme /
// profile header, search a topic or verse, real counts line, then ONE
// white card of rows (icon, title, author · pages, chevron), bottom nav.
export default function Commentaries() {
  const { data: commentaries = [], isLoading, error, refetch } = useCommentaries()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  const search = useCommentarySearch(debounced)
  const searching = debounced.length >= 2
  const results = search.data || []

  // Real counts from the API list — never invented.
  const searchable = useMemo(() => commentaries.filter((c) => c.searchable), [commentaries])
  const indexedPages = useMemo(
    () => searchable.reduce((n, c) => n + (Number(c.pages) || 0), 0),
    [searchable],
  )
  const countLine = isLoading
    ? 'Loading commentaries…'
    : [
        `${commentaries.length} ${commentaries.length === 1 ? 'commentary' : 'commentaries'}`,
        `${indexedPages.toLocaleString()} indexed pages`,
        searchable.length === commentaries.length && commentaries.length > 0
          ? 'searchable'
          : `${searchable.length} searchable`,
      ].join(' · ')

  return (
    <AppShell title="Bible & Commentary">
      <main className="commentaries-main">
        <label className="commentaries-search">
          <Icon name="search" />
          <span className="sr-only">Search a topic or verse</span>
          <input
            type="search"
            placeholder="Search a topic or verse"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search a topic or verse"
          />
          {query && (
            <button type="button" className="commentaries-clear" aria-label="Clear search" onClick={() => setQuery('')}>
              ×
            </button>
          )}
        </label>

        <p className="commentaries-count" aria-live="polite">{countLine}</p>

        {searching ? (
          <>
            <p className="commentaries-results-head" aria-live="polite">
              {search.isFetching
                ? 'Searching…'
                : `${results.length} result${results.length === 1 ? '' : 's'} for “${debounced}”`}
            </p>
            <section className="commentaries-card" aria-label="Search results">
              {search.error && <p className="form-error commentaries-note">{errorMessage(search.error)}</p>}
              {!search.isFetching && !search.error && results.length === 0 && (
                <p className="commentaries-note">No matches for “{debounced}”. Try a shorter word or a different spelling.</p>
              )}
              {results.map((r, i) => (
                <Link
                  key={`${r.commentaryId}-${r.page}-${i}`}
                  to={`/commentaries/${r.commentaryId}?page=${r.page}`}
                  className="commentaries-row is-result"
                >
                  <span className="commentaries-tile"><Icon name="book" /></span>
                  <span className="commentaries-row-text">
                    <strong>{r.title}</strong>
                    <span>{r.author} · Page {r.page}</span>
                    {r.snippet && <span className="commentaries-snippet">{r.snippet}</span>}
                  </span>
                  <Icon name="chevR" className="i commentaries-chev" />
                </Link>
              ))}
            </section>
          </>
        ) : (
          <section className="commentaries-card" aria-label="Commentaries">
            {error && (
              <div className="commentaries-note">
                <p className="form-error">{errorMessage(error)}</p>
                <button type="button" className="btn out sm" onClick={() => refetch()}>Try again</button>
              </div>
            )}
            {isLoading ? (
              <p className="commentaries-note" role="status">Loading commentaries…</p>
            ) : !error && commentaries.length === 0 ? (
              <p className="commentaries-note">No commentaries have been uploaded yet. An admin can add a text-based PDF from the Admin page.</p>
            ) : (
              commentaries.map((c) => (
                <Link key={c.id} to={`/commentaries/${c.id}`} className="commentaries-row">
                  <span className="commentaries-tile"><Icon name="book" /></span>
                  <span className="commentaries-row-text">
                    <strong>{c.title}</strong>
                    <span>
                      {c.author}
                      {c.pages ? ` · ${Number(c.pages).toLocaleString()} pages` : ''}
                      {!c.searchable ? ' · not indexed for search' : ''}
                    </span>
                  </span>
                  <Icon name="chevR" className="i commentaries-chev" />
                </Link>
              ))
            )}
          </section>
        )}
      </main>
    </AppShell>
  )
}
