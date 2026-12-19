import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useCommentaries, useCommentarySearch } from '../api/commentaries.js'
import { errorMessage } from '../api/client.js'

export default function Commentaries() {
  const { data: commentaries = [], isLoading, error } = useCommentaries()
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  const search = useCommentarySearch(debounced)
  const searching = debounced.length >= 2
  const results = search.data || []
  const totalPages = useMemo(() => commentaries.reduce((n, c) => n + (c.pages || 0), 0), [commentaries])

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <h1>Bible &amp; Commentary</h1>
            <p className="sub">Open Dake Bible Commentary and other study resources. Search the full text and jump straight to the page you need.</p>
          </div>
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="book" />{commentaries.length} commentaries</span>
            <span className="bs-stat"><Icon name="file" />{totalPages.toLocaleString()} indexed pages</span>
          </div>
        </div>

        <div className="msg-form" style={{ marginBottom: 16 }}>
          <input
            type="search"
            placeholder="Search inside the commentaries…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commentaries"
          />
        </div>

        {searching ? (
          <section className="admin-section">
            <h2>Search results</h2>
            <p className="sub">
              {search.isFetching ? 'Searching…' : `${results.length} result${results.length === 1 ? '' : 's'} for “${debounced}”`}
            </p>
            {search.error && <p className="form-error">{errorMessage(search.error)}</p>}
            {!search.isFetching && results.length === 0 && (
              <p style={{ color: 'var(--muted)' }}>No matches for “{debounced}”. Try a shorter word or a different spelling.</p>
            )}
            <div className="msg-list">
              {results.map((r, i) => (
                <Link
                  key={`${r.commentaryId}-${r.page}-${i}`}
                  to={`/commentaries/${r.commentaryId}?page=${r.page}`}
                  className="msg-card"
                  style={{ textDecoration: 'none', color: 'inherit' }}
                >
                  <div className="msg-info">
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
                      <div>
                        <strong>{r.title}</strong>
                        <span style={{ display: 'block' }}>{r.author}</span>
                      </div>
                      <em className="book-tag general">Page {r.page}</em>
                    </div>
                    <p style={{ marginTop: 8, color: 'var(--muted)', lineHeight: 1.5 }}>{r.snippet}</p>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        ) : (
          <section className="admin-section">
            <h2>Commentaries</h2>
            {error && <p className="form-error">{errorMessage(error)}</p>}
            {isLoading ? (
              <p style={{ color: 'var(--muted)' }}>Loading commentaries…</p>
            ) : commentaries.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>No commentaries have been uploaded yet. An admin can add a text-based PDF from the Admin page.</p>
            ) : (
              <div className="admin-list">
                {commentaries.map((c) => (
                  <div key={c.id} className="admin-row" style={{ alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <strong>{c.title}</strong>
                      <div style={{ color: 'var(--muted)', fontSize: 13, marginTop: 4 }}>
                        {c.author}{c.pages ? ` · ${c.pages} pages` : ''} {c.searchable ? '· Searchable' : '· PDF'}
                      </div>
                      <p style={{ color: 'var(--muted)', fontSize: 13, marginTop: 8 }}>
                        {c.searchable ? 'Use the search box above to find a topic or verse.' : 'This PDF has not been indexed for search.'}
                      </p>
                    </div>
                    <Link className="btn pri sm" to={`/commentaries/${c.id}`}>Open commentary</Link>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>
    </AppShell>
  )
}
