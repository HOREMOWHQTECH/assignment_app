import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import { apiBlob, errorMessage } from '../api/client.js'
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
  const commentary = useMemo(() => commentaries.find((c) => c.id === commentaryId), [commentaries, commentaryId])

  const [pdfUrl, setPdfUrl] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!commentary?.pdf) {
      setPdfUrl((current) => {
        if (current) URL.revokeObjectURL(current)
        return null
      })
      return undefined
    }

    let active = true
    const controller = new AbortController()
    setLoading(true)
    setError('')
    apiBlob(`/commentaries/${commentary.id}/file`, { signal: controller.signal })
      .then((blob) => {
        if (!active) return
        const url = URL.createObjectURL(blob)
        setPdfUrl((current) => {
          if (current) URL.revokeObjectURL(current)
          return url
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
    }
  }, [commentary?.id, commentary?.pdf])

  useEffect(() => () => {
    setPdfUrl((current) => {
      if (current) URL.revokeObjectURL(current)
      return null
    })
  }, [])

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

  const viewerUrl = pdfUrl ? `${pdfUrl}#page=${page}` : null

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
          <section className="admin-section" style={{ padding: 0, overflow: 'hidden' }}>
            {loading && <p className="sub" style={{ padding: 16 }}>Loading PDF…</p>}
            {viewerUrl && (
              <iframe
                title={commentary.title}
                src={viewerUrl}
                style={{ width: '100%', height: '78vh', border: 0, background: '#fff' }}
              />
            )}
          </section>
        ) : (
          <p className="sub">This commentary has no uploaded PDF yet.</p>
        )}
      </main>
    </AppShell>
  )
}
