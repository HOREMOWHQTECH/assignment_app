import { useState } from 'react'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { useMessages } from '../api/messages.js'
import { errorMessage } from '../api/client.js'
import { ConferenceKpiCard } from '../components/ConferenceKpi.jsx'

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
    const submitted = { title: form.title.trim(), speaker: form.speaker.trim() }
    // Optimistic: entry + KPI cards move now, form clears now;
    // failure rolls back (toast) and restores the typed values.
    setForm({ title: '', speaker: '' })
    try {
      await add(submitted)
    } catch (err) {
      setForm(submitted)
      setError(errorMessage(err))
    }
  }

  const conferences = summary?.conferences || []

  return (
    <AppShell title="Messages">
      <main className="ui-page">

        {loadError && (
          <div className="auth-err dash-error" role="alert">
            <span>{errorMessage(loadError)}</span>
            <button type="button" className="btn out sm" onClick={() => refetch()}>Retry</button>
          </div>
        )}

        <ConferenceKpiCard
          rows={conferences}
          unit="messages"
          ariaLabel="Conference message targets"
          loading={loading}
        />

        <form className="ui-card ui-form-card msg-log-card" onSubmit={submit}>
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

        <h2 className="ui-section-title">Logged messages</h2>
        <section className="ui-card ui-list-card msg-list-new" aria-label="Logged messages">
          {entries.map((message) => (
            <div key={message.id} className="ui-row msg-row">
              <span className="ui-tile msg-row-icon"><Icon name="play" /></span>
              <span className="msg-row-text">
                <strong>{message.title}</strong>
                <span>{message.speaker}{message.pending ? ' · Saving…' : ''}</span>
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
            <div className="ui-note msg-empty">
              <p>No messages logged yet.</p>
              <p>Your logged messages will appear here, newest first.</p>
            </div>
          )}
          {loading && <p className="ui-note">Loading messages…</p>}
        </section>
      </main>
    </AppShell>
  )
}
