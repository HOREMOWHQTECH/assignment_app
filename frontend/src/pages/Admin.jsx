import { useRef, useState } from 'react'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { AUDIENCES } from '../data/messages.js'
import { useAdminBooks, useAdminBibleBooks, useBenchmarks, useSoulTargets, usePrayerTargets, useFastingTargets, useEventTargets, useAdminUsers } from '../api/admin.js'
import { useAdminCommentaries } from '../api/commentaries.js'
import { useAppSettings } from '../api/settings.js'
import { useAllBooks } from '../api/books.js'
import { useBibleBooks } from '../api/bibleStudy.js'
import { useMessages } from '../api/messages.js'
import { errorMessage } from '../api/client.js'

const AUDIENCE_LABEL = Object.fromEntries(AUDIENCES.map((a) => [a.key, a.label]))
const MODULES = [
  { key: 'bibleStudy', label: 'Bible Study' },
  { key: 'books', label: 'HOREMOW Books' },
  { key: 'commentaries', label: 'Bible & Commentary' },
  { key: 'messages', label: 'Messages' },
  { key: 'soulWinning', label: 'Soul Winning' },
  { key: 'prayer', label: 'Prayer & Fasting' },
  { key: 'challenges', label: 'Challenges' },
  { key: 'reports', label: 'Official Report' },
]

function Section({ title, sub, children }) {
  return (
    <section className="admin-section">
      <h2>{title}</h2>
      {sub && <p className="sub">{sub}</p>}
      {children}
    </section>
  )
}

export default function Admin() {
  const allBooks = useAllBooks()
  const bibleBooks = useBibleBooks()
  const { entries } = useMessages()
  const { books: customBooks, addBook, removeBook } = useAdminBooks()
  const { books: customBible, addBook: addBibleBook, removeBook: removeBibleBook } = useAdminBibleBooks()
  const { commentaries, addCommentary, removeCommentary } = useAdminCommentaries()
  const { benchmarks, setBenchmark } = useBenchmarks()
  const { targets, setTarget } = useSoulTargets()
  const { targets: prayerTargets, setTarget: setPrayerTarget } = usePrayerTargets()
  const { targets: fastingTargets, setTarget: setFastingTarget } = useFastingTargets()
  const { targets: eventTargets, setEventTarget } = useEventTargets()
  const { settings, setModule } = useAppSettings()
  const { users: adminUsers, loading: usersLoading, search: userSearch, setSearch: setUserSearch, setRole: setUserRole } = useAdminUsers()

  // Mobile parity: 50 MB client-side upload guard + file readout.
  const MAX_UPLOAD_MB = 50
  const fmtFileSize = (file) => {
    if (!file) return ''
    const mb = file.size / (1024 * 1024)
    return `${file.name} (${mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`})`
  }
  const pickFile = (file) => {
    if (file && file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setMsg(`“${file.name}” is larger than ${MAX_UPLOAD_MB} MB and cannot be uploaded.`)
      return null
    }
    return file || null
  }

  // Mobile parity: conference targets need a valid date window before saving.
  const saveEventTarget = (key, label, patch) => {
    const cfg = { ...(eventTargets[key] || {}), ...patch }
    const hasTarget = (Number(cfg.leaders) || 0) > 0 || (Number(cfg.members) || 0) > 0
    if (hasTarget && (!cfg.startDate || !cfg.endDate)) {
      setMsg(`${label}: set both the start and end dates when a conference target is above 0.`)
      return
    }
    if (cfg.startDate && cfg.endDate && cfg.endDate < cfg.startDate) {
      setMsg(`${label}: the end date must be on or after the start date.`)
      return
    }
    setMsg('')
    setEventTarget(key, patch).catch((err) => setMsg(errorMessage(err)))
  }

  const changeUserRole = async (user, role) => {
    try {
      await setUserRole(user.id, role)
      setMsg(role === 'overseer'
        ? `${user.name} is now an overseer for ${user.country || ''} ${user.state || ''}.`.trim()
        : `${user.name}'s role is now ${role}.`)
    } catch (err) {
      setMsg(errorMessage(err))
    }
  }

  const [bookForm, setBookForm] = useState({ title: '', author: '', audiences: ['general'], pdf: null, cover: null })
  const [bibleForm, setBibleForm] = useState({ name: '', chapters: 1 })
  const [commentaryForm, setCommentaryForm] = useState({ title: '', author: 'Finis Jennings Dake', pdf: null })
  const [msg, setMsg] = useState('')
  const pdfInputRef = useRef(null)
  const coverInputRef = useRef(null)
  const commentaryInputRef = useRef(null)

  const toggleAudience = (key) => {
    setBookForm((f) => ({
      ...f,
      audiences: f.audiences.includes(key) ? f.audiences.filter((a) => a !== key) : [...f.audiences, key],
    }))
  }

  const submitBook = async (e) => {
    e.preventDefault()
    if (!bookForm.title.trim() || !bookForm.author.trim() || !bookForm.audiences.length || !bookForm.pdf) return
    try {
      await addBook({
        title: bookForm.title.trim(),
        author: bookForm.author.trim(),
        audiences: bookForm.audiences,
        file: bookForm.pdf,
        cover: bookForm.cover,
      })
      setBookForm({ title: '', author: '', audiences: ['general'], pdf: null, cover: null })
      if (pdfInputRef.current) pdfInputRef.current.value = ''
      if (coverInputRef.current) coverInputRef.current.value = ''
      setMsg('Book added — it now appears in the library.')
    } catch (err) {
      setMsg(errorMessage(err))
    }
  }

  const submitBible = async (e) => {
    e.preventDefault()
    if (!bibleForm.name.trim()) return
    try {
      await addBibleBook(bibleForm.name.trim(), bibleForm.chapters)
      setBibleForm({ name: '', chapters: 1 })
      setMsg('Bible book added — it now appears in the tracker.')
    } catch (err) {
      setMsg(errorMessage(err))
    }
  }

  const submitCommentary = async (e) => {
    e.preventDefault()
    if (!commentaryForm.title.trim() || !commentaryForm.pdf) return
    try {
      await addCommentary({
        title: commentaryForm.title.trim(),
        author: commentaryForm.author.trim() || 'Unknown',
        file: commentaryForm.pdf,
      })
      setCommentaryForm({ title: '', author: 'Finis Jennings Dake', pdf: null })
      if (commentaryInputRef.current) commentaryInputRef.current.value = ''
      setMsg('Commentary uploaded. Text-based PDFs will be indexed for search.')
    } catch (err) {
      setMsg(errorMessage(err))
    }
  }

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <h1>Admin</h1>
            <p className="sub">Control the content and benchmarks across the app.</p>
          </div>
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="book" />{allBooks.length} books</span>
            <span className="bs-stat"><Icon name="check" />{bibleBooks.length} bible books</span>
            <span className="bs-stat"><Icon name="book" />{commentaries.length} commentaries</span>
            <span className="bs-stat"><Icon name="play" />{entries.length} messages</span>
          </div>
        </div>

        {msg && <p className="form-error" style={{ color: 'var(--accent)' }}>{msg}</p>}

        <Section title="Users & overseers" sub="Assign or remove the overseer role. Overseers monitor members in their own country + state/region. Requests appear here until approved.">
          <form className="msg-form" onSubmit={(e) => e.preventDefault()}>
            <input type="text" placeholder="Search name, email or chapter…" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} aria-label="Search users" />
          </form>
          {usersLoading ? (
            <p className="sub">Loading users…</p>
          ) : adminUsers.length === 0 ? (
            <p className="sub">No users found.</p>
          ) : (
            <div className="admin-list">
              {adminUsers.map((u) => (
                <div key={u.id} className="admin-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <strong>{u.name}</strong>
                    <div className="sub" style={{ margin: 0 }}>
                      {u.email} · {u.role}
                      {u.overseerRequested && <span className="book-tag women" style={{ marginLeft: 8 }}>Overseer requested</span>}
                      <br />
                      {[u.country, u.state, u.chapter, u.zone].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  {u.role !== 'admin' && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {u.overseerRequested && u.role !== 'overseer' && (
                        <button className="btn pri sm" type="button" onClick={() => changeUserRole(u, 'overseer')}>Approve overseer</button>
                      )}
                      {u.role === 'overseer' ? (
                        <button className="btn out sm" type="button" onClick={() => changeUserRole(u, 'member')}>Remove overseer</button>
                      ) : (
                        !u.overseerRequested && (
                          <button className="btn ghost sm" type="button" onClick={() => changeUserRole(u, 'overseer')}>Make overseer</button>
                        )
                      )}
                      {u.role !== 'member' && u.role !== 'overseer' && (
                        <button className="btn ghost sm" type="button" onClick={() => changeUserRole(u, 'member')}>Make member</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="App modules" sub="Enable or disable entire sections of the app. Disabled modules are hidden from the sidebar.">
          <div className="admin-list">
            {MODULES.map((m) => {
              const enabled = settings.modules?.[m.key] !== false
              return (
                <div key={m.key} className="admin-row">
                  <span>{m.label}</span>
                  <button
                    type="button"
                    className={`book-tag pick ${enabled ? 'on' : ''}`}
                    style={{ cursor: 'pointer', opacity: enabled ? 1 : 0.55 }}
                    onClick={() => setModule(m.key, !enabled)}
                  >
                    {enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              )
            })}
          </div>
        </Section>

        <Section title="Add a book (PDF)" sub="Upload a PDF and an optional cover image — it appears in the library and opens in the built-in PDF reader.">
          <form className="msg-form" onSubmit={submitBook}>
            <input type="text" placeholder="Book title" value={bookForm.title} onChange={(e) => setBookForm((f) => ({ ...f, title: e.target.value }))} />
            <input type="text" placeholder="Author" value={bookForm.author} onChange={(e) => setBookForm((f) => ({ ...f, author: e.target.value }))} />
            <input ref={pdfInputRef} type="file" accept="application/pdf,.pdf" required onChange={(e) => setBookForm((f) => ({ ...f, pdf: pickFile(e.target.files?.[0] || null) }))} style={{ fontSize: 13 }} />
            <input ref={coverInputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif" onChange={(e) => setBookForm((f) => ({ ...f, cover: pickFile(e.target.files?.[0] || null) }))} title="Optional cover image" style={{ fontSize: 13 }} />
            <button className="btn pri" type="submit" disabled={!bookForm.pdf}><Icon name="plus" /> Add book</button>
            {(bookForm.pdf || bookForm.cover) && (
              <span className="sub" style={{ margin: 0 }}>
                {bookForm.pdf && <>{fmtFileSize(bookForm.pdf)} </>
                }{bookForm.cover && <>· cover: {fmtFileSize(bookForm.cover)}</>} · maximum {MAX_UPLOAD_MB} MB
              </span>
            )}
          </form>
          <div className="tag-picker">
            <span className="tag-picker-label">Audiences:</span>
            {AUDIENCES.map((a) => (
              <button key={a.key} type="button" className={`book-tag pick ${a.key}${bookForm.audiences.includes(a.key) ? ' on' : ''}`} onClick={() => toggleAudience(a.key)}>{a.label}</button>
            ))}
          </div>
          {customBooks.length > 0 && (
            <div className="admin-list">
              {customBooks.map((b) => (
                <div key={b.id} className="admin-row">
                  <span><strong>{b.title}</strong> — {b.author} ({b.audiences.map((a) => AUDIENCE_LABEL[a]).join(', ')})</span>
                  <DeleteButton itemName={`the book “${b.title}”`} onDelete={() => removeBook(b.id)} />
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Bible & Commentary (PDF)" sub="Upload a text-based commentary PDF (like Dake). The app will index its pages so users can search and jump to a page.">
          <form className="msg-form" onSubmit={submitCommentary}>
            <input type="text" placeholder="Commentary title (e.g. Dake's Annotated Reference Bible)" value={commentaryForm.title} onChange={(e) => setCommentaryForm((f) => ({ ...f, title: e.target.value }))} />
            <input type="text" placeholder="Author" value={commentaryForm.author} onChange={(e) => setCommentaryForm((f) => ({ ...f, author: e.target.value }))} />
            <input ref={commentaryInputRef} type="file" accept="application/pdf,.pdf" required onChange={(e) => setCommentaryForm((f) => ({ ...f, pdf: pickFile(e.target.files?.[0] || null) }))} style={{ fontSize: 13 }} />
            <button className="btn pri" type="submit" disabled={!commentaryForm.pdf}><Icon name="plus" /> Add commentary</button>
            {commentaryForm.pdf && (
              <span className="sub" style={{ margin: 0 }}>{fmtFileSize(commentaryForm.pdf)} · maximum {MAX_UPLOAD_MB} MB</span>
            )}
          </form>
          {commentaries.length > 0 && (
            <div className="admin-list">
              {commentaries.map((c) => (
                <div key={c.id} className="admin-row">
                  <span><strong>{c.title}</strong> — {c.author}{c.pages ? ` · ${c.pages} pages` : ''}{c.searchable ? ' · searchable' : ''}</span>
                  <DeleteButton itemName={`the commentary “${c.title}”`} onDelete={() => removeCommentary(c.id)} />
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Add a Bible book" sub="Adds a book to the Bible Study tracker with the given number of chapters.">
          <form className="msg-form" onSubmit={submitBible}>
            <input type="text" placeholder="Book name (e.g. Psalm 151)" value={bibleForm.name} onChange={(e) => setBibleForm((f) => ({ ...f, name: e.target.value }))} />
            <input type="number" min="1" placeholder="Chapters" value={bibleForm.chapters} onChange={(e) => setBibleForm((f) => ({ ...f, chapters: e.target.value }))} style={{ maxWidth: 110 }} />
            <button className="btn pri" type="submit"><Icon name="plus" /> Add book</button>
          </form>
          {customBible.length > 0 && (
            <div className="admin-list">
              {customBible.map((b) => (
                <div key={b.id} className="admin-row">
                  <span><strong>{b.name}</strong> — {b.chapters} chapters</span>
                  <DeleteButton itemName={`the Bible book “${b.name}”`} onDelete={() => removeBibleBook(b.id)} />
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section title="Soul-winning targets" sub="Set how many souls should be won per event.">
          <div className="bench-grid">
            {AUDIENCES.map((a) => (
              <div key={a.key} className="bench-card">
                <div className="bench-top">
                  <span className="bench-label">{a.label}</span>
                  <input className="bench-input" type="number" min="0" value={targets[a.key] || 0} onChange={(e) => setTarget(a.key, e.target.value)} aria-label={`${a.label} soul target`} />
                </div>
                <span className="bench-hint">souls required</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Daily prayer targets (by role)" sub="Minutes of prayer required per day. Leaders and members can have different targets. Yearly progress = daily × 365.">
          <div className="bench-grid">
            {[{ key: 'members', label: 'Members' }, { key: 'leaders', label: 'Leaders' }].map((r) => (
              <div key={r.key} className="bench-card">
                <div className="bench-top">
                  <span className="bench-label">{r.label}</span>
                  <input className="bench-input" type="number" min="0" value={prayerTargets[r.key] || 0} onChange={(e) => setPrayerTarget(r.key, e.target.value)} aria-label={`${r.label} daily prayer minutes`} />
                </div>
                <span className="bench-hint">minutes per day</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Fasting targets (per month)" sub="How many days members should fast each month for each event.">
          <div className="bench-grid">
            {AUDIENCES.map((a) => (
              <div key={a.key} className="bench-card">
                <div className="bench-top">
                  <span className="bench-label">{a.label}</span>
                  <input className="bench-input" type="number" min="0" value={fastingTargets[a.key] || 0} onChange={(e) => setFastingTarget(a.key, e.target.value)} aria-label={`${a.label} fasting target`} />
                </div>
                <span className="bench-hint">days per month</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Conference prayer goals" sub="Set a prayer-minute goal and date window for each conference. Progress is tracked per user role (leader/member).">
          <div className="admin-list">
            {AUDIENCES.map((a) => {
              const cfg = eventTargets[a.key] || {}
              return (
                <div key={a.key} className="admin-row" style={{ alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ minWidth: 110 }}><strong>{a.label}</strong></div>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)' }}>
                    Leaders (minutes)
                    <input className="bench-input" type="number" min="0" value={cfg.leaders || 0} onChange={(e) => saveEventTarget(a.key, a.label, { leaders: Math.max(0, parseInt(e.target.value, 10) || 0) })} />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)' }}>
                    Members (minutes)
                    <input className="bench-input" type="number" min="0" value={cfg.members || 0} onChange={(e) => saveEventTarget(a.key, a.label, { members: Math.max(0, parseInt(e.target.value, 10) || 0) })} />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)' }}>
                    Start date
                    <input className="input" type="date" value={cfg.startDate || ''} onChange={(e) => saveEventTarget(a.key, a.label, { startDate: e.target.value })} />
                  </label>
                  <label style={{ display: 'grid', gap: 4, fontSize: 12, color: 'var(--muted)' }}>
                    End date
                    <input className="input" type="date" value={cfg.endDate || ''} onChange={(e) => saveEventTarget(a.key, a.label, { endDate: e.target.value })} />
                  </label>
                </div>
              )
            })}
          </div>
        </Section>

        <Section title="Message benchmarks" sub="Set how many messages users should log per event.">
          <div className="bench-grid">
            {AUDIENCES.map((a) => (
              <div key={a.key} className="bench-card">
                <div className="bench-top">
                  <span className="bench-label">{a.label}</span>
                  <input className="bench-input" type="number" min="0" value={benchmarks[a.key] || 0} onChange={(e) => setBenchmark(a.key, e.target.value)} aria-label={`${a.label} benchmark`} />
                </div>
                <span className="bench-hint">messages required</span>
              </div>
            ))}
          </div>
        </Section>
      </main>
    </AppShell>
  )
}
