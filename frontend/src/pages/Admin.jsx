import { useEffect, useRef, useState } from 'react'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { AUDIENCES } from '../data/messages.js'
import { useAdminBooks, useAdminBibleBooks, useTargets2027, useAdminUsers } from '../api/admin.js'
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
    <section className="ui-card ui-form-card admin-section">
      <h2>{title}</h2>
      {sub && <p className="sub">{sub}</p>}
      {children}
    </section>
  )
}

// 2027 assignment targets editor: dates, daily prayer rates,
// per-conference milestones, book lists and Bible ranges. Saved as one
// config; blank fasting/souls/books = derived / whole list.
function Targets2027Editor({ value, bibleBooks, onSave, onError }) {
  const [draft, setDraft] = useState(null)
  const [saving, setSaving] = useState(false)
  const [rawLists, setRawLists] = useState({})
  useEffect(() => {
    if (value && Object.keys(value).length && !draft) setDraft(structuredClone(value))
  }, [value, draft])
  if (!draft) return <p className="sub">Loading 2027 targets…</p>

  const set = (patch) => setDraft((d) => ({ ...d, ...patch }))
  const setConference = (key, patch) => setDraft((d) => ({
    ...d,
    conferences: { ...d.conferences, [key]: { ...d.conferences[key], ...patch } },
  }))
  const numOrNull = (text) => (text === '' ? null : Math.max(0, parseInt(text, 10) || 0))
  const num = (text) => Math.max(0, parseInt(text, 10) || 0)
  const titles = (text) => text.split('\n').map((t) => t.trim()).filter(Boolean)
  const listText = (key) => rawLists[key] ?? (draft.books?.[key] || []).join('\n')
  const setList = (key, text) => {
    setRawLists((raw) => ({ ...raw, [key]: text }))
    set({ books: { ...(draft.books || {}), [key]: titles(text) } })
  }

  const save = async () => {
    setSaving(true)
    try {
      const saved = await onSave(draft)
      if (saved) setDraft(structuredClone(saved))
      onError('2027 targets saved.')
    } catch (err) {
      onError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const field = (label, control) => (
    <label className="targets2027-field">{label}{control}</label>
  )
  const bibleSelect = (key, prop) => (
    <select
      className="input"
      value={draft.conferences[key][prop]}
      onChange={(e) => setConference(key, { [prop]: e.target.value })}
      aria-label={`${key} Bible ${prop === 'bibleFrom' ? 'from' : 'to'}`}
    >
      {bibleBooks.map((book) => (
        <option key={book.id || book.name} value={book.name}>{book.name}</option>
      ))}
    </select>
  )

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div className="targets2027-grid">
        {field('Counting starts', (
          <input className="input" type="date" value={draft.periodStart}
            onChange={(e) => set({ periodStart: e.target.value })} />
        ))}
        {field('Member prayer (min/day)', (
          <input className="bench-input" type="number" min="0" value={draft.prayerDailyMinutes.members}
            onChange={(e) => set({ prayerDailyMinutes: { ...draft.prayerDailyMinutes, members: num(e.target.value) } })} />
        ))}
        {field('Leader prayer (min/day)', (
          <input className="bench-input" type="number" min="0" value={draft.prayerDailyMinutes.leaders}
            onChange={(e) => set({ prayerDailyMinutes: { ...draft.prayerDailyMinutes, leaders: num(e.target.value) } })} />
        ))}
        {field('Fasting (days/month)', (
          <input className="bench-input" type="number" min="0" value={draft.fastingPerMonth}
            onChange={(e) => set({ fastingPerMonth: num(e.target.value) })} />
        ))}
        {field('Souls per year', (
          <input className="bench-input" type="number" min="0" value={draft.soulsPerYear}
            onChange={(e) => set({ soulsPerYear: num(e.target.value) })} />
        ))}
        {field('One soul every (months)', (
          <input className="bench-input" type="number" min="1" value={draft.soulPeriodMonths}
            onChange={(e) => set({ soulPeriodMonths: Math.max(1, num(e.target.value)) })} />
        ))}
        {field('Audio listen repeats (cannot read)', (
          <input className="bench-input" type="number" min="0" value={draft.audio.listenRepeats}
            onChange={(e) => set({ audio: { ...draft.audio, listenRepeats: num(e.target.value) } })} />
        ))}
      </div>
      {field('Cannot-read audio note', (
        <input className="input" type="text" value={draft.audio.note}
          onChange={(e) => set({ audio: { ...draft.audio, note: e.target.value } })} />
      ))}
      {field('Leaders commentary note', (
        <input className="input" type="text" value={draft.commentaryNote}
          onChange={(e) => set({ commentaryNote: e.target.value })} />
      ))}
      {AUDIENCES.map((a) => {
        const cfg = draft.conferences[a.key] || {}
        return (
          <div key={a.key} style={{ display: 'grid', gap: 8 }}>
            <strong>{a.label} conference</strong>
            <div className="targets2027-grid">
              {field('Starts', (
                <input className="input" type="date" value={cfg.startDate || ''}
                  onChange={(e) => setConference(a.key, { startDate: e.target.value })} />
              ))}
              {field('Ends', (
                <input className="input" type="date" value={cfg.endDate || ''}
                  onChange={(e) => setConference(a.key, { endDate: e.target.value })} />
              ))}
              {field('Messages before', (
                <input className="bench-input" type="number" min="0" value={cfg.messages ?? 0}
                  onChange={(e) => setConference(a.key, { messages: num(e.target.value) })} />
              ))}
              {field('Books before (blank = all)', (
                <input className="bench-input" type="number" min="0" value={cfg.books ?? ''}
                  onChange={(e) => setConference(a.key, { books: numOrNull(e.target.value) })} />
              ))}
              {field('Bible from', bibleSelect(a.key, 'bibleFrom'))}
              {field('Bible to', bibleSelect(a.key, 'bibleTo'))}
              {field('Fasting before (blank = derived)', (
                <input className="bench-input" type="number" min="0" value={cfg.fasting ?? ''}
                  onChange={(e) => setConference(a.key, { fasting: numOrNull(e.target.value) })} />
              ))}
              {field('Souls before (blank = derived)', (
                <input className="bench-input" type="number" min="0" value={cfg.souls ?? ''}
                  onChange={(e) => setConference(a.key, { souls: numOrNull(e.target.value) })} />
              ))}
            </div>
          </div>
        )
      })}
      {field('Adults book list (one title per line)', (
        <textarea className="input" rows={9} value={listText('adults')}
          onChange={(e) => setList('adults', e.target.value)} />
      ))}
      {field('Youth book list (one title per line)', (
        <textarea className="input" rows={10} value={listText('youth')}
          onChange={(e) => setList('youth', e.target.value)} />
      ))}
      {field('Required before Women (one title per line)', (
        <textarea className="input" rows={2} value={listText('requiredBeforeWomen')}
          onChange={(e) => setList('requiredBeforeWomen', e.target.value)} />
      ))}
      <button className="btn pri" type="button" disabled={saving} onClick={save}>
        <Icon name="check" /> {saving ? 'Saving…' : 'Save 2027 targets'}
      </button>
    </div>
  )
}

export default function Admin() {
  const allBooks = useAllBooks()
  const bibleBooks = useBibleBooks()
  const { entries } = useMessages()
  const { books: customBooks, addBook, removeBook } = useAdminBooks()
  const { books: customBible, addBook: addBibleBook, removeBook: removeBibleBook } = useAdminBibleBooks()
  const { commentaries, addCommentary, removeCommentary } = useAdminCommentaries()
  const { targets: targets2027, save: saveTargets2027 } = useTargets2027()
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
    <AppShell title="Admin">
      <main className="ui-page admin-main">
        <div className="bs-head">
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

        <Section title="2027 assignment targets" sub="Prayer counts from the counting-start date; every milestone must be met before its conference starts. Prayer target = daily rate × days to the conference. Blank fasting/souls/books derive automatically.">
          <Targets2027Editor
            value={targets2027}
            bibleBooks={bibleBooks}
            onSave={saveTargets2027}
            onError={setMsg}
          />
        </Section>
      </main>
    </AppShell>
  )
}
