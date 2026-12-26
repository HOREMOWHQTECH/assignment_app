import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { AUDIENCES, visibleAudiences } from '../data/messages.js'
import { pctText } from '../lib/format.js'
import { dayStreak } from '../lib/streak.js'
import { usePrayerSessions } from '../api/prayer.js'
import { useFastingEntries } from '../api/fasting.js'
import { useReportSummary } from '../api/reports.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { errorMessage } from '../api/client.js'

const LABEL = Object.fromEntries(AUDIENCES.map((a) => [a.key, a.label]))

function fmtClock(totalSeconds) {
  const value = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(value / 3600)
  const m = Math.floor((value % 3600) / 60)
  const s = value % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

function fmtDuration(totalSeconds) {
  const value = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(value / 3600)
  const m = Math.floor((value % 3600) / 60)
  const s = value % 60
  if (h) return `${h}h ${m}m ${s}s`
  if (m) return `${m}m ${s}s`
  return `${s}s`
}

function fmtHours(minutes) {
  const value = Math.max(0, Math.round(minutes || 0))
  const h = Math.floor(value / 60)
  const m = value % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

function fmtDate(iso) {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  } catch {
    return ''
  }
}

function secondsOf(session) {
  if (Number.isFinite(session.seconds)) return session.seconds
  return Math.round((session.minutes || 0) * 60)
}

function creditedDailyMinutes(sessions, dailyTarget) {
  if (!(dailyTarget > 0)) return 0
  const perDay = new Map()
  for (const session of sessions) {
    const date = new Date(session.date)
    if (Number.isNaN(date.getTime())) continue
    const key = date.toISOString().slice(0, 10)
    perDay.set(key, (perDay.get(key) || 0) + secondsOf(session) / 60)
  }
  let credited = 0
  for (const minutes of perDay.values()) credited += Math.min(minutes, dailyTarget)
  return credited
}

function fmtCountdown(ms) {
  if (ms == null) return ''
  if (ms <= 0) return '0m'
  const days = Math.floor(ms / 86400000)
  const hours = Math.floor((ms % 86400000) / 3600000)
  const minutes = Math.floor((ms % 3600000) / 60000)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function KpiRow({ label, logged, target, remaining, percent, format }) {
  return (
    <div className="conf-kpi-row">
      <div className="conf-kpi-line">
        <span>{label}</span>
        <strong>{target > 0 ? pctText(percent) : 'No target set'}</strong>
      </div>
      <span className="ui-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }} />
      </span>
      <div className="kpi-ref-foot">
        <span>{format(logged)}{target > 0 ? ` / ${format(target)}` : ''}</span>
        <span>
          {target <= 0
            ? 'No Admin target set'
            : remaining > 0
              ? `${format(remaining)} left`
              : 'Target met'}
        </span>
      </div>
    </div>
  )
}

// Sleek per-conference KPI: hours prayed + hours left vs the Admin
// prayer target, and fasts + fasts left vs the Admin fasting target.
function ConferenceCard({ conference }) {
  const prayer = conference.components?.find((c) => c.key === 'prayers')
  const fasting = conference.components?.find((c) => c.key === 'fasting')
  const percent = conference.percent ?? prayer?.percent
  return (
    <article className={`kpi-ref-row${percent >= 100 ? ' done' : ''}`}>
      <div className="kpi-ref-top">
        <span>{conference.label}</span>
        <strong>{pctText(percent)}</strong>
      </div>
      {prayer && (
        <KpiRow
          label="Prayed"
          logged={prayer.logged}
          target={prayer.target}
          remaining={prayer.remaining}
          percent={prayer.percent}
          format={fmtHours}
        />
      )}
      {fasting && (
        <KpiRow
          label="Fasting"
          logged={fasting.logged}
          target={fasting.target}
          remaining={fasting.remaining}
          percent={fasting.percent}
          format={(value) => `${value} ${value === 1 ? 'day' : 'days'}`}
        />
      )}
      {(conference.startDate || conference.endDate) && (
        <span className="bench-hint">
          {conference.startDate ? fmtDate(conference.startDate) : '—'} — {conference.endDate ? fmtDate(conference.endDate) : '—'}
        </span>
      )}
    </article>
  )
}

export default function PrayerFasting() {
  const { sessions, add, remove } = usePrayerSessions()
  const { entries: fasts, loading: fastsLoading, error: fastsError, add: addFast, remove: removeFast } = useFastingEntries()
  const { data: report } = useReportSummary()
  const { user } = useAuth()
  const audiences = visibleAudiences(user)

  const roleKey = ['leader', 'overseer', 'admin'].includes(user?.role) ? 'leaders' : 'members'
  const roleLabel = roleKey === 'leaders' ? 'leader' : 'member'
  // 2027 daily rate for this user's role (member 60, leader 90 by
  // default), served by the backend — never an Admin-only endpoint.
  const dailyTarget = Math.max(0, Number(report?.assignment2027?.dailyMinutes) || 0)
  const generalPrayer = report?.conferences?.find((c) => c.key === 'general')
    ?.components?.find((c) => c.key === 'prayers')
  const yearlyTarget = Math.max(0, Number(generalPrayer?.target) || 0)

  const [seconds, setSeconds] = useState(0)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [timerEvents, setTimerEvents] = useState(['general'])
  const [manual, setManual] = useState({ hours: '', minutes: '', events: ['general'], date: new Date().toISOString().slice(0, 10) })
  const [fastDate, setFastDate] = useState(new Date().toISOString().slice(0, 10))
  const [fastEvents, setFastEvents] = useState(['general'])
  const [fastSaving, setFastSaving] = useState(false)
  const [error, setError] = useState('')

  const accumulatedRef = useRef(0)
  const startedAtRef = useRef(null)

  useEffect(() => {
    const id = setInterval(() => {
      if (startedAtRef.current === null) return
      const elapsed = accumulatedRef.current + (Date.now() - startedAtRef.current)
      setSeconds(Math.floor(elapsed / 1000))
    }, 100)
    return () => clearInterval(id)
  }, [])

  const totalSeconds = sessions.reduce((n, s) => n + secondsOf(s), 0)
  const totalMinutes = totalSeconds / 60
  const creditedMinutes = useMemo(() => creditedDailyMinutes(sessions, dailyTarget), [sessions, dailyTarget])
  const extraMinutes = Math.max(0, totalMinutes - creditedMinutes)
  const todayMinutes = useMemo(() => {
    const today = new Date().toDateString()
    return sessions
      .filter((s) => new Date(s.date).toDateString() === today)
      .reduce((sum, s) => sum + secondsOf(s), 0) / 60
  }, [sessions])

  const todayPct = dailyTarget ? Math.min(100, Math.round((todayMinutes / dailyTarget) * 100)) : 0
  const yearlyPct = yearlyTarget ? Math.min(100, Math.round((creditedMinutes / yearlyTarget) * 100)) : 0
  const todayDone = dailyTarget > 0 && todayPct >= 100
  const yearDone = yearlyTarget > 0 && yearlyPct >= 100

  const monthStart = useMemo(() => {
    const d = new Date()
    d.setDate(1)
    d.setHours(0, 0, 0, 0)
    return d
  }, [])
  const monthFasts = useMemo(() => fasts.filter((f) => new Date(f.date) >= monthStart), [fasts, monthStart])
  const visibleFastKeys = new Set(audiences.map((a) => a.key))
  const fastTarget = Math.max(0, Number(report?.assignment2027?.fastingPerMonth) || 0)
  const monthFastCount = monthFasts.filter((entry) => {
    const events = entry.events?.length ? entry.events : ['general']
    return events.some((key) => visibleFastKeys.has(key))
  }).length
  const fastPct = fastTarget ? Math.min(100, Math.round((monthFastCount / fastTarget) * 100)) : 0

  const startTimer = () => { startedAtRef.current = Date.now(); setRunning(true) }
  const pauseTimer = () => {
    if (startedAtRef.current === null) return
    accumulatedRef.current += Date.now() - startedAtRef.current
    startedAtRef.current = null
    setSeconds(Math.floor(accumulatedRef.current / 1000))
    setRunning(false)
  }
  const resetTimer = () => { accumulatedRef.current = 0; startedAtRef.current = null; setSeconds(0); setRunning(false) }

  const stopTimer = async () => {
    if (saving) return
    const value = Math.floor((accumulatedRef.current + (startedAtRef.current === null ? 0 : Date.now() - startedAtRef.current)) / 1000)
    if (value < 1) return resetTimer()
    setSaving(true)
    const submittedEvents = timerEvents
    resetTimer()
    setTimerEvents(['general'])
    try {
      await add({ seconds: value, events: submittedEvents })
      setError('')
    } catch (err) {
      accumulatedRef.current = value * 1000
      setSeconds(value)
      setTimerEvents(submittedEvents)
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const toggleTimerEvent = (key) => setTimerEvents((ev) => (ev.includes(key) ? ev.filter((a) => a !== key) : [...ev, key]))
  const toggleManualEvent = (key) => setManual((f) => ({ ...f, events: f.events.includes(key) ? f.events.filter((a) => a !== key) : [...f.events, key] }))
  const toggleFastEvent = (key) => setFastEvents((ev) => (ev.includes(key) ? ev.filter((a) => a !== key) : [...ev, key]))

  const submitManual = async (e) => {
    e.preventDefault()
    const hours = Number(manual.hours || 0)
    const minutes = Number(manual.minutes || 0)
    if (!Number.isInteger(hours) || hours < 0) return setError('Enter hours as a whole number.')
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 59) return setError('Enter minutes from 0 to 59.')
    const total = hours * 60 + minutes
    if (total <= 0) return setError('Enter the hours or minutes you prayed.')
    if (!manual.events.length) return setError('Select at least one event.')
    // Arrears allowed, never advance (server enforces this too).
    if (manual.date && manual.date > new Date().toISOString().slice(0, 10)) {
      return setError('Prayer cannot be logged in advance — past days (arrears) are welcome.')
    }
    setSaving(true)
    const submitted = manual
    setManual({ hours: '', minutes: '', events: ['general'], date: new Date().toISOString().slice(0, 10) })
    try {
      await add({ seconds: Math.round(total * 60), events: submitted.events, ...(submitted.date ? { date: new Date(`${submitted.date}T12:00:00`).toISOString() } : {}) })
      setError('')
    } catch (err) {
      setManual(submitted)
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const logFast = async (e) => {
    e.preventDefault()
    if (fastSaving) return
    if (!fastEvents.length) return setError('Select at least one event for the fast.')
    const parsed = new Date(`${fastDate}T00:00:00`)
    if (Number.isNaN(parsed.getTime())) return setError('Enter a valid fasting date (YYYY-MM-DD).')
    setFastSaving(true)
    const submittedEvents = fastEvents
    setFastEvents(['general'])
    try {
      await addFast({ date: parsed.toISOString(), events: submittedEvents })
      setError('')
    } catch (err) {
      setFastEvents(submittedEvents)
      setError(errorMessage(err))
    } finally {
      setFastSaving(false)
    }
  }

  return (
    <AppShell title="Prayer & Fasting">
      <main className="ui-page">
        <div className="bs-head">
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="flame" />{fmtDuration(totalSeconds)} prayed</span>
            <span className="bs-stat"><Icon name="check" />{sessions.length} sessions</span>
            <span className="bs-stat"><Icon name="flame" />{dayStreak(sessions.map((session) => session.date))} day streak</span>
          </div>
        </div>

        {(() => {
          const showWomen = user?.role === 'admin' || user?.gender === 'female'
          const order = ['women', 'ministries', 'youth', 'general']
          const conferences = (Array.isArray(report?.conferences) && report.conferences.length > 0
            ? report.conferences
            : report?.conference ? [report.conference] : []
          )
            .filter((c) => showWomen || c.key !== 'women')
            .slice()
            .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))
          return conferences.length > 0 && (
            <section className="ui-card kpi-ref-card prayer-kpi-card" aria-label="Conference prayer and fasting targets">
              {conferences.map((c) => <ConferenceCard key={c.key} conference={c} />)}
            </section>
          )
        })()}

        {error && <p className="form-error">{error}</p>}
        {fastsError && <p className="form-error">{errorMessage(fastsError)}</p>}

        <section className="ui-card ui-form-card admin-section">
          <h2>Fasting this month</h2>
          <div className="bench-grid">
            <div className={`bench-card${fastTarget > 0 && fastPct >= 100 ? ' done' : ''}`}>
              <div className="bench-top">
                <span className="bench-label">This month</span>
                <span className="bench-count">{monthFastCount} / {fastTarget} fasts</span>
              </div>
              <div className="book-bar"><i style={{ width: `${fastPct}%` }} /></div>
              <span className="bench-hint">{fastTarget === 0 ? 'Loading fasting target…' : fastPct >= 100 ? 'Monthly fasting target reached!' : `${fastPct}% complete · ${Math.max(0, fastTarget - monthFastCount)} left`}</span>
            </div>
          </div>
          <form className="msg-form" onSubmit={logFast} style={{ marginTop: 12 }}>
            <input type="date" value={fastDate} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setFastDate(e.target.value)} aria-label="Fasting date" />
            <button className="btn pri" type="submit" disabled={fastSaving}><Icon name="plus" /> {fastSaving ? 'Saving…' : 'Log fast'}</button>
          </form>
          <div className="tag-picker">
            <span className="tag-picker-label">Events:</span>
            {audiences.map((a) => (
              <button key={a.key} type="button" className={`book-tag pick ${a.key}${fastEvents.includes(a.key) ? ' on' : ''}`} onClick={() => toggleFastEvent(a.key)}>{a.label}</button>
            ))}
          </div>
          {fastsLoading ? (
            <p className="sub">Loading fasts…</p>
          ) : monthFasts.length === 0 ? (
            <p style={{ color: 'var(--muted)', marginTop: 10 }}>No fasts logged this month yet.</p>
          ) : (
            <div className="ui-list-card msg-list">
              {monthFasts.map((entry) => (
                <div key={entry.id} className="ui-row msg-card">
                  <div className="msg-info">
                    <strong>Fast completed</strong>
                    <span>{fmtDate(entry.date)}</span>
                    <span className="book-tags">
                      {(entry.events || []).map((k) => <em key={k} className={`book-tag ${k}`}>{LABEL[k] || k}</em>)}
                    </span>
                  </div>
                  <DeleteButton
                    itemName={`the fast from ${fmtDate(entry.date)}`}
                    onDelete={() => removeFast(entry.id)}
                    onError={(err) => setError(errorMessage(err))}
                  />
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="prayer-grid">
          <section className="ui-card ui-form-card admin-section prayer-timer-card">
            <h2>Prayer timer</h2>
            <div className="timer-display">{fmtClock(seconds)}</div>
            <div className="timer-controls">
              {!running ? (
                <button className="btn pri" type="button" onClick={startTimer} disabled={saving}><Icon name="play" /> {seconds > 0 ? 'Resume' : 'Start'}</button>
              ) : (
                <button className="btn out" type="button" onClick={pauseTimer} disabled={saving}><Icon name="stop" /> Pause</button>
              )}
              <button className="btn pri" type="button" onClick={stopTimer} disabled={seconds === 0 || saving}><Icon name="check" /> {saving ? 'Saving…' : 'Stop & save'}</button>
            </div>
            <div className="tag-picker">
              <span className="tag-picker-label">Count toward:</span>
              {audiences.map((a) => (
                <button key={a.key} type="button" className={`book-tag pick ${a.key}${timerEvents.includes(a.key) ? ' on' : ''}`} onClick={() => toggleTimerEvent(a.key)}>{a.label}</button>
              ))}
            </div>
          </section>

          <section className="ui-card ui-form-card admin-section">
            <h2>Log manually</h2>
            <form className="msg-form" onSubmit={submitManual}>
              <input type="number" min="0" step="1" placeholder="Hours" value={manual.hours} onChange={(e) => setManual((f) => ({ ...f, hours: e.target.value }))} style={{ maxWidth: 110 }} />
              <input type="number" min="0" max="59" step="1" placeholder="Minutes" value={manual.minutes} onChange={(e) => setManual((f) => ({ ...f, minutes: e.target.value }))} style={{ maxWidth: 110 }} />
              <input type="date" value={manual.date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setManual((f) => ({ ...f, date: e.target.value }))} aria-label="Prayer date (past days allowed, never in advance)" />
              <button className="btn pri" type="submit" disabled={saving}><Icon name="plus" /> Add time</button>
            </form>
            <span className="bench-hint">Arrears welcome — log past days you missed. Prayer is never logged in advance. Daily target: {dailyTarget} min ({roleLabel}).</span>
            <div className="tag-picker">
              <span className="tag-picker-label">Events:</span>
              {audiences.map((a) => (
                <button key={a.key} type="button" className={`book-tag pick ${a.key}${manual.events.includes(a.key) ? ' on' : ''}`} onClick={() => toggleManualEvent(a.key)}>{a.label}</button>
              ))}
            </div>
          </section>
        </div>

        <section className="ui-card ui-list-card msg-list" aria-label="Prayer sessions">
          {sessions.map((s, i) => (
            <motion.div key={s.id} className="ui-row msg-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03, duration: 0.3 }}>
              <div className="msg-info">
                <strong>{fmtClock(secondsOf(s))} of prayer</strong>
                <span>{fmtDate(s.date)}</span>
                <span className="book-tags">
                  {(s.events || []).map((a) => <em key={a} className={`book-tag ${a}`}>{LABEL[a]}</em>)}
                </span>
              </div>
              <DeleteButton
                itemName={`the ${fmtClock(secondsOf(s))} prayer session from ${fmtDate(s.date)}`}
                onDelete={() => remove(s.id)}
                onError={(err) => setError(errorMessage(err))}
              />
            </motion.div>
          ))}
          {sessions.length === 0 && (
            <p style={{ color: 'var(--muted)', textAlign: 'center', padding: '32px 0' }}>No prayer time logged yet — start the timer or add time manually.</p>
          )}
        </section>
      </main>
    </AppShell>
  )
}
