import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import PdfImageReader from '../components/PdfImageReader.jsx'
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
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

  return (
    <AppShell>
      <main style={{ paddingBottom: 12 }}>
        <div className="bs-head">
          <div>
            <Link className="btn ghost sm" to="/commentaries">← Commentaries</Link>
            <h1 style={{ marginTop: 10, lineHeight: 1.2 }}>{commentary.title}</h1>
            <p className="sub">{commentary.author}{commentary.pages ? ` · ${commentary.pages} pages` : ''}{page > 1 ? ` · Opened at page ${page}` : ''}</p>
          </div>
        </div>

        {commentary.pdf ? (
          <PdfImageReader
            fileEndpoint={`/commentaries/${commentary.id}/file`}
            speechEndpoint={`/commentaries/${commentary.id}/pages`}
            initialPage={page}
            title={commentary.title}
          />
        ) : (
          <p className="sub">This commentary has no uploaded PDF yet.</p>
        )}
      </main>
    </AppShell>
  )
}
