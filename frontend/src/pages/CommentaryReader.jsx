import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import { apiPdf, errorMessage } from '../api/client.js'
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
  const commentary = useMemo(() => commentaries.find((c) => c.id === commentaryId), [commentaries, commentaryId])

  const [pdfUrl, setPdfUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!commentary?.pdf) {
      setPdfUrl((current) => {
        if (current) URL.revokeObjectURL(current)
        return ''
      })
      return undefined
    }

    let active = true
    const controller = new AbortController()
    let objectUrl = ''
    setLoading(true)
    setError('')

    apiPdf(`/commentaries/${commentary.id}/file`, { signal: controller.signal })
      .then((data) => {
        if (!active) return
        const blob = new Blob([data], { type: 'application/pdf' })
        objectUrl = URL.createObjectURL(blob)
        setPdfUrl((current) => {
          if (current) URL.revokeObjectURL(current)
          return objectUrl
        })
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
  }, [commentary?.id, commentary?.pdf])

  if (isLoading) {
    return <AppShell><main><p className="sub">Loading commentary…</p></main></AppShell>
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

  const viewerUrl = pdfUrl ? `${pdfUrl}#page=${page}&toolbar=0&navpanes=0` : ''

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <Link className="btn ghost sm" to="/commentaries">← Commentaries</Link>
            <h1 style={{ marginTop: 10 }}>{commentary.title}</h1>
            <p className="sub">{commentary.author}{commentary.pages ? ` · ${commentary.pages} pages` : ''}{page > 1 ? ` · Opened at page ${page}` : ''}</p>
          </div>
        </div>

        {error && <p className="form-error">{error}</p>}

        {commentary.pdf ? (
          <section className="admin-section" style={{ padding: 0, overflow: 'hidden', minHeight: '75vh' }}>
            {viewerUrl ? (
              <object
                data={viewerUrl}
                type="application/pdf"
                aria-label={commentary.title}
                style={{ width: '100%', height: '75vh', border: 0, display: 'block', background: '#fff' }}
              >
                <iframe
                  src={viewerUrl}
                  title={commentary.title}
                  style={{ width: '100%', height: '75vh', border: 0, display: 'block', background: '#fff' }}
                />
              </object>
            ) : (
              <p className="sub" style={{ padding: 24 }}>
                {loading ? 'Loading PDF…' : error ? 'Could not load the PDF.' : 'Preparing PDF…'}
              </p>
            )}
          </section>
        ) : (
          <p className="sub">This commentary has no uploaded PDF yet.</p>
        )}
      </main>
    </AppShell>
  )
}
