import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import PdfImageReader from '../components/PdfImageReader.jsx'
import Icon from '../components/Icon.jsx'
import { useTheme } from '../theme/ThemeContext.jsx'
import '../styles/bookReader.css'

// Same back behaviour as the book reader: previous history entry,
// deep links fall back to the commentaries list (no blank page).
function ReaderBack({ to, className, label, children }) {
  const navigate = useNavigate()
  const goBack = () => {
    document.body.style.overflow = ''
    if (window.history.state && window.history.state.idx > 0) navigate(-1)
    else navigate(to)
  }
  return (
    <button type="button" className={className} aria-label={label} onClick={goBack}>
      {children}
    </button>
  )
}
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
  const { toggleTheme } = useTheme()
  const [focusMode, setFocusMode] = useState(false)

  useEffect(() => () => { document.body.style.overflow = '' }, [])
  useEffect(() => {
    if (!focusMode) return undefined
    const previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setFocusMode(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousBodyOverflow
    }
  }, [focusMode])
  const commentary = useMemo(() => commentaries.find((c) => c.id === commentaryId), [commentaries, commentaryId])

  if (isLoading) {
    return (
      <AppShell>
        <main>
          <div className="space-y-4 py-6 max-w-3xl mx-auto" aria-busy="true" aria-label="Loading commentary">
            <div className="sk sk-title" style={{ width: '42%' }} />
            <div className="sk sk-line" style={{ width: '28%' }} />
            <div className="card space-y-3" style={{ marginTop: 20 }}>
              <div className="sk sk-line" style={{ width: '95%' }} />
              <div className="sk sk-line" style={{ width: '100%' }} />
              <div className="sk sk-line" style={{ width: '91%' }} />
              <div className="sk sk-line" style={{ width: '66%' }} />
            </div>
          </div>
        </main>
      </AppShell>
    )
  }

  if (!commentary) {
    return (
      <AppShell>
        <main>
          <h1>Commentary not found</h1>
          <p className="sub">This commentary is no longer available.</p>
          <Link className="btn out" to="/commentaries">Back to commentaries</Link>
        </main>
      </AppShell>
    )
  }

  // Exact same reading UI as the book reader: bare shell (no app
  // header duplicate), reader-wrap, topbar
  // (back / title / theme), actions row with Focus, PdfImageReader.
  // Focus mode is full-screen and centred on mobile (bookReader.css).
  return (
    <AppShell bare>
      <main style={{ paddingBottom: 12 }}>
        <div className="reader-wrap">
          {!focusMode && (
            <>
              <header className="reader-topbar">
                <ReaderBack className="reader-back" to="/commentaries" label="Back to commentaries">
                  <Icon name="arrowL" />
                </ReaderBack>
                <h1 className="reader-topbar-title" title={commentary.title}>{commentary.title}</h1>
                <button
                  type="button"
                  className="reader-theme-btn"
                  aria-label="Switch theme"
                  title="Switch theme"
                  onClick={toggleTheme}
                >
                  <Icon name="sun" className="i sun" />
                  <Icon name="moon" className="i moon" />
                </button>
              </header>
              <div className="reader-actions">
                <button
                  className="reader-action-btn"
                  type="button"
                  onClick={() => setFocusMode(true)}
                  aria-label="Focus Mode"
                >
                  <Icon name="focus" />
                  Focus
                </button>
              </div>
            </>
          )}
          {commentary.pdf ? (
            <PdfImageReader
              fileEndpoint={`/commentaries/${commentary.id}/file`}
              speechEndpoint={`/commentaries/${commentary.id}/pages`}
              initialPage={page}
              title={commentary.title}
              focusMode={focusMode}
              onToggleFocusMode={() => setFocusMode((current) => !current)}
            />
          ) : (
            <p className="sub">This commentary has no uploaded PDF yet.</p>
          )}
        </div>
      </main>
    </AppShell>
  )
}
