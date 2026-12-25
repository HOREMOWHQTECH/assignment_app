import { useState } from 'react'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { useMessages } from '../api/messages.js'
import { errorMessage } from '../api/client.js'

function formatDate(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export default function Messages() {
  const { entries, summary, loading, error: loadError, refetch, add, adding, remove } = useMessages()
  const [form, setForm] = useState({ title: '', speaker: '' })
  const [error, setError] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    if (!form.title.trim() || !form.speaker.trim()) {
      setError('Please enter both the message title and speaker.')
      return
    }
    setError('')
    try {
      await add({ title: form.title.trim(), speaker: form.speaker.trim() })
      setForm({ title: '', speaker: '' })
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  const conferences = summary?.conferences || []
  const totalLogged = summary?.totalLogged ?? entries.length

  return (
    <AppShell bare>
      <main className="screen">
        <header className="screen-head">
          <button
            type="button"
            className="dash-head-btn"
            aria-label="Open menu"
            onClick={() => window.dispatchEvent(new CustomEvent('horemow:menu'))}
          >
            <Icon name="menu" />
          </button>
          <h1>Messages</h1>
          <span className="screen-pill">{loading ? '— logged' : `${totalLogged} logged`}</span>
        </header>

        {loadError && (
          <div className="auth-err dash-error" role="alert">
            <span>{errorMessage(loadError)}</span>
            <button type="button" className="btn out sm" onClick={() => refetch()}>Retry</button>
          </div>
        )}

        <section
          className="msg-conferences"
          aria-label="Conference message targets"
          style={{ '--cols': Math.max(1, conferences.length) }}
        >
          {conferences.map((conference) => (
            <div key={conference.key} className="msg-conference">
              <span className="msg-conference-label">{conference.label}</span>
              <strong>{conference.logged}/{conference.target}</strong>
              <span className="dash-track" aria-hidden="true">
                <i style={{ width: `${conference.percent || 0}%` }} />
              </span>
              <span className="msg-conference-togo">
                {conference.target > 0 && conference.remaining === 0
                  ? 'Target met'
                  : `${conference.remaining} to go`}
              </span>
            </div>
          ))}
          {loading && !conferences.length && <p className="dash-empty">Loading targets…</p>}
        </section>

        <form className="msg-log-card" onSubmit={submit}>
          <h2>Log a message</h2>
          <input
            type="text"
            placeholder="Message title"
            value={form.title}
            onChange={(event) => setForm((f) => ({ ...f, title: event.target.value }))}
            aria-label="Message title"
            autoComplete="off"
          />
          <input
            type="text"
            placeholder="Speaker"
            value={form.speaker}
            onChange={(event) => setForm((f) => ({ ...f, speaker: event.target.value }))}
            aria-label="Speaker"
            autoComplete="off"
          />
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="msg-log-btn" type="submit" disabled={adding}>
            <Icon name="plus" /> {adding ? 'Logging…' : 'Log message'}
          </button>
          <p className="msg-log-note">Counts toward all conferences automatically</p>
        </form>

        <h2 className="dash-section-title">Logged messages</h2>
        <section className="msg-list-new" aria-label="Logged messages">
          {entries.map((message) => (
            <div key={message.id} className="msg-row">
              <span className="msg-row-icon"><Icon name="play" /></span>
              <span className="msg-row-text">
                <strong>{message.title}</strong>
                <span>{message.speaker}</span>
              </span>
              <span className="msg-row-date">{formatDate(message.date)}</span>
              <DeleteButton
                itemName={`the message “${message.title}”`}
                onDelete={() => remove(message.id)}
                onError={(err) => setError(errorMessage(err))}
              />
            </div>
          ))}
          {!loading && !entries.length && !loadError && (
            <div className="msg-empty">
              <p>No messages logged yet.</p>
              <p>Your logged messages will appear here, newest first.</p>
            </div>
          )}
          {loading && <p className="dash-empty">Loading messages…</p>}
        </section>
      </main>
    </AppShell>
  )
}
