import { useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import PdfCanvasReader from '../components/PdfCanvasReader.jsx'
import { useCommentaries } from '../api/commentaries.js'

export default function CommentaryReader() {
  const { commentaryId } = useParams()
  const [searchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const { data: commentaries = [], isLoading } = useCommentaries()
  const commentary = useMemo(() => commentaries.find((c) => c.id === commentaryId), [commentaries, commentaryId])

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
      <main style={{ paddingBottom: 12 }}>
        <div className="bs-head">
          <div>
            <Link className="btn ghost sm" to="/commentaries">← Commentaries</Link>
            <h1 style={{ marginTop: 10, lineHeight: 1.2 }}>{commentary.title}</h1>
            <p className="sub">{commentary.author}{commentary.pages ? ` · ${commentary.pages} pages` : ''}{page > 1 ? ` · Opened at page ${page}` : ''}</p>
          </div>
        </div>

        {commentary.pdf ? (
          <PdfCanvasReader
            fileEndpoint={`/commentaries/${commentary.id}/file`}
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
