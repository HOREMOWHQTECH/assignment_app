import { useMemo, useRef, useState } from 'react'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import OfflineFormTemplate from '../components/OfflineFormTemplate.jsx'
import { useOverseerMembers, useOfflineSubmissions, useSubmitOffline } from '../api/overseer.js'
import { parseOfflineText } from '../lib/offlineOcr.js'
import { errorMessage } from '../api/client.js'

const EMPTY_FORM = {
  memberId: '',
  month: '',
  bibleBook: '',
  bibleChapters: '',
  messages: '',
  soulsWon: '',
  prayerHours: '',
  prayerMinutesPart: '',
  fastingDays: '',
  soulNames: '',
  bookTitles: '',
  note: '',
}

function MemberReport({ member }) {
  const report = member.report
  if (!report) return null
  return (
    <div className="report-rows" style={{ marginTop: 8 }}>
      <div className="report-row">
        <span>Overall — {report.grade}</span>
        <span className="report-row-val">{report.overall}% · streak {member.streak ?? 0}d</span>
      </div>
      {(report.categories || []).map((c) => (
        <div className="report-row" key={c.name}>
          <span>{c.name}</span>
          <span className="report-row-val">{c.detail} · {c.pct}%</span>
        </div>
      ))}
    </div>
  )
}

export default function Overseer() {
  const [search, setSearch] = useState('')
  const [expandedId, setExpandedId] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [scanFile, setScanFile] = useState(null)
  const [ocrText, setOcrText] = useState('')
  const [ocrStatus, setOcrStatus] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const scanInputRef = useRef(null)

  const membersQuery = useOverseerMembers(search)
  const members = useMemo(() => membersQuery.data?.members || [], [membersQuery.data])
  const scope = membersQuery.data?.scope
  const submissionsQuery = useOfflineSubmissions()
  const submit = useSubmitOffline()

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const applyOcr = (text) => {
    const parsed = parseOfflineText(text)
    setForm((f) => {
      const next = { ...f }
      if (parsed.month) next.month = parsed.month
      if (parsed.bibleBook) next.bibleBook = parsed.bibleBook
      if (parsed.bibleChapters) next.bibleChapters = parsed.bibleChapters
      if (parsed.messages) next.messages = parsed.messages
      if (parsed.soulsWon) next.soulsWon = parsed.soulsWon
      if (parsed.fastingDays) next.fastingDays = parsed.fastingDays
      if (parsed.prayerMinutes) {
        next.prayerHours = String(Math.floor(Number(parsed.prayerMinutes) / 60))
        next.prayerMinutesPart = String(Number(parsed.prayerMinutes) % 60)
      }
      if (parsed.email) {
        const match = members.find((m) => m.email.toLowerCase() === parsed.email.toLowerCase())
        if (match) next.memberId = match.id
      }
      return next
    })
    return parsed
  }

  const handleScan = async (e) => {
    const file = e.target.files?.[0] || null
    setScanFile(file)
    setOcrText('')
    if (!file) return
    if (file.type === 'application/pdf') {
      setOcrStatus('PDF scan attached. OCR works on photos (JPG/PNG) — fill the counts manually below, or re-scan as a photo.')
      return
    }
    setOcrStatus('Reading scan (OCR)… this can take a moment.')
    try {
      const { createWorker } = await import('tesseract.js')
      const worker = await createWorker('eng', 1, { logger: () => {} })
      const { data } = await worker.recognize(file)
      await worker.terminate()
      setOcrText(data.text || '')
      const parsed = applyOcr(data.text || '')
      const found = Object.entries(parsed).filter(([, v]) => v).length
      setOcrStatus(found
        ? 'Scan read — check every field below before applying. Handwriting may misread; correct anything wrong.'
        : 'Scan read but no labelled totals were found. Fill the counts manually below.')
    } catch (err) {
      setOcrStatus(`OCR could not read this scan (${errorMessage(err)}). You can still attach it and fill the counts manually.`)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setDone('')
    if (!form.memberId) return setError('Select the member this form belongs to.')
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(form.month)) return setError('Enter the month as YYYY-MM (e.g. 2026-12).')
    const prayerMinutes = (Number(form.prayerHours) || 0) * 60 + (Number(form.prayerMinutesPart) || 0)

    const soulNames = form.soulNames.split('\n').map((s) => s.trim()).filter(Boolean)
    const data = new FormData()
    data.append('memberId', form.memberId)
    data.append('month', form.month)
    data.append('totals', JSON.stringify({
      bibleChapters: Number(form.bibleChapters) || 0,
      messages: Number(form.messages) || 0,
      soulsWon: Number(form.soulsWon) || soulNames.length,
      prayerMinutes,
      fastingDays: Number(form.fastingDays) || 0,
    }))
    data.append('soulNames', JSON.stringify(soulNames))
    data.append('bookTitles', JSON.stringify(form.bookTitles.split('\n').map((s) => s.trim()).filter(Boolean)))
    data.append('bibleBook', form.bibleBook)
    data.append('ocrText', ocrText)
    data.append('note', form.note)
    if (scanFile) data.append('scan', scanFile)

    try {
      const res = await submit.mutateAsync(data)
      const a = res.applied || {}
      setDone(`Applied to member: ${a.messages || 0} messages, ${a.souls || 0} souls, ${a.prayerMinutes || 0} prayer minutes, ${a.fastingDays || 0} fasting days, ${a.bibleChapters || 0} bible chapters${a.booksCompleted?.length ? `, books: ${a.booksCompleted.join(', ')}` : ''}.`)
      setForm(EMPTY_FORM)
      setScanFile(null)
      setOcrText('')
      setOcrStatus('')
      if (scanInputRef.current) scanInputRef.current.value = ''
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <h1>Overseer Monitoring</h1>
            <p className="sub">
              Members in your scope{scope ? ` — ${[scope.country, scope.state, scope.zone].filter(Boolean).join(' · ')}` : ''}. Track their assignment progress and record paper forms.
            </p>
          </div>
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="users" />{members.length} members</span>
          </div>
        </div>

        <section className="admin-section">
          <h2>Your members</h2>
          <form className="msg-form" onSubmit={(e) => e.preventDefault()}>
            <input type="search" placeholder="Search name, email, chapter…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search members" />
          </form>
          {membersQuery.isLoading ? (
            <p className="sub">Loading members…</p>
          ) : membersQuery.error ? (
            <p className="form-error">{errorMessage(membersQuery.error)}</p>
          ) : members.length === 0 ? (
            <p className="sub">No members found in your country + state/region scope yet.</p>
          ) : (
            <div className="admin-list">
              {members.map((m) => (
                <div key={m.id} className="admin-row" style={{ alignItems: 'flex-start' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <strong>{m.name}</strong> <span className="sub">· {m.role}</span>
                    <div className="sub" style={{ margin: 0 }}>
                      {[m.chapter, m.zone, m.event].filter(Boolean).join(' · ')} — {m.report?.overall ?? 0}% ({m.report?.grade || ''}) · streak {m.streak ?? 0}d
                    </div>
                    {expandedId === m.id && <MemberReport member={m} />}
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button className="btn ghost sm" type="button" onClick={() => setExpandedId((id) => (id === m.id ? null : m.id))}>
                      {expandedId === m.id ? 'Hide' : 'Progress'}
                    </button>
                    <button className="btn out sm" type="button" onClick={() => setForm((f) => ({ ...f, memberId: m.id }))}>
                      Record form
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <OfflineFormTemplate />

        <section className="admin-section">
          <h2>Upload scanned form</h2>
          <p className="sub">Attach the member&apos;s scanned sheet. Photos are OCR-read into the fields — always check them before applying.</p>

          {error && <p className="form-error">{error}</p>}
          {done && <p className="form-error" style={{ color: 'var(--accent)' }}>{done}</p>}

          <form onSubmit={handleSubmit}>
            <div className="msg-form">
              <input
                ref={scanInputRef}
                type="file"
                accept="image/*,.pdf"
                onChange={handleScan}
                aria-label="Scanned form"
                style={{ fontSize: 13 }}
              />
              <input type="month" value={form.month} onChange={update('month')} aria-label="Month" style={{ maxWidth: 170 }} />
            </div>
            {ocrStatus && <p className="sub" role="status">{ocrStatus}</p>}
            {scanFile && <p className="sub">Attached: {scanFile.name}</p>}

            <div className="msg-form" style={{ marginTop: 10 }}>
              <select value={form.memberId} onChange={update('memberId')} aria-label="Member" required>
                <option value="">Select member…</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} ({m.email})</option>
                ))}
              </select>
            </div>

            <div className="bench-grid" style={{ marginTop: 12 }}>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Messages</span></div>
                <input className="bench-input" type="number" min="0" value={form.messages} onChange={update('messages')} placeholder="0" aria-label="Messages total" />
              </div>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Souls won</span></div>
                <input className="bench-input" type="number" min="0" value={form.soulsWon} onChange={update('soulsWon')} placeholder="0" aria-label="Souls won total" />
              </div>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Prayer (hours)</span></div>
                <input className="bench-input" type="number" min="0" value={form.prayerHours} onChange={update('prayerHours')} placeholder="0" aria-label="Prayer hours" />
              </div>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Prayer (minutes)</span></div>
                <input className="bench-input" type="number" min="0" max="59" value={form.prayerMinutesPart} onChange={update('prayerMinutesPart')} placeholder="0" aria-label="Prayer minutes" />
              </div>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Fasting days</span></div>
                <input className="bench-input" type="number" min="0" max="31" value={form.fastingDays} onChange={update('fastingDays')} placeholder="0" aria-label="Fasting days total" />
              </div>
              <div className="bench-card">
                <div className="bench-top"><span className="bench-label">Bible chapters</span></div>
                <input className="bench-input" type="number" min="0" value={form.bibleChapters} onChange={update('bibleChapters')} placeholder="0" aria-label="Bible chapters read" />
              </div>
            </div>

            <div className="msg-form" style={{ marginTop: 12 }}>
              <input type="text" placeholder="Bible book (e.g. John)" value={form.bibleBook} onChange={update('bibleBook')} aria-label="Bible book" />
              <input type="text" placeholder="Note (optional)" value={form.note} onChange={update('note')} aria-label="Note" />
            </div>
            <label className="sub" style={{ display: 'block', marginTop: 10 }}>
              Souls won — one name per line
              <textarea className="input" rows={3} value={form.soulNames} onChange={update('soulNames')} placeholder={'Name 1\nName 2'} style={{ marginTop: 4 }} />
            </label>
            <label className="sub" style={{ display: 'block', marginTop: 10 }}>
              Books finished — one title per line
              <textarea className="input" rows={2} value={form.bookTitles} onChange={update('bookTitles')} style={{ marginTop: 4 }} />
            </label>

            <button className="btn pri" type="submit" disabled={submit.isPending} style={{ marginTop: 14 }}>
              <Icon name="check" /> {submit.isPending ? 'Applying…' : 'Apply to member progress'}
            </button>
          </form>

          {(submissionsQuery.data || []).length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3>Recently applied</h3>
              <div className="admin-list">
                {(submissionsQuery.data || []).slice(0, 8).map((s) => (
                  <div key={s.id} className="admin-row">
                    <span><strong>{s.member?.name || 'Member'}</strong> — {s.month}</span>
                    <span className="sub">{s.applied?.messages || 0} msgs · {s.applied?.souls || 0} souls · {s.applied?.prayerMinutes || 0}m prayer · {s.applied?.fastingDays || 0} fasting</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </AppShell>
  )
}
