import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import PdfViewer from '../components/PdfViewer.jsx'
import { apiPdf, errorMessage } from '../api/client.js'
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
  const commentary = useMemo(() => commentaries.find((c) => c.id === commentaryId), [commentaries, commentaryId])

  const [pdfData, setPdfData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!commentary?.pdf) {
      setPdfData(null)
      return undefined
    }

    let active = true
    const controller = new AbortController()
    setLoading(true)
    setError('')
    setPdfData(null)

    apiPdf(`/commentaries/${commentary.id}/file`, { signal: controller.signal })
      .then((data) => {
        if (active) setPdfData(data)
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
          pdfData ? (
            <PdfViewer data={pdfData} initialPage={page} title={commentary.title} />
          ) : (
            <section className="admin-section" style={{ padding: 24 }}>
              <p className="sub">{error ? 'Could not load the PDF.' : 'Loading PDF…'}</p>
            </section>
          )
        ) : (
          <p className="sub">This commentary has no uploaded PDF yet.</p>
        )}
      </main>
    </AppShell>
  )
}
