import { useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import DeleteButton from '../components/DeleteButton.jsx'
import { AUDIENCES, visibleAudiences } from '../data/messages.js'
import { pctText } from '../lib/format.js'
import { usePrayerSessions } from '../api/prayer.js'
import { useFastingEntries } from '../api/fasting.js'
import { usePrayerTargets, useFastingTargets } from '../api/admin.js'
import { useReportSummary } from '../api/reports.js'
import { useAuth } from '../auth/AuthContext.jsx'
import { errorMessage } from '../api/client.js'

const LABEL = Object.fromEntries(AUDIENCES.map((a) => [a.key, a.label]))
const DAYS = 365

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

function ConferenceCard({ conference }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])
  const start = conference.startDate ? new Date(`${conference.startDate}T00:00:00`) : null
  const end = conference.endDate ? new Date(`${conference.endDate}T23:59:59`) : null
  const startsIn = start ? start.getTime() - now : null
  const endsIn = end ? end.getTime() - now : null
  const roleLabel = conference.role === 'leaders' ? 'leader' : 'member'
  const prayer = conference.components?.find((c) => c.key === 'prayers') || conference
  let timing = ''
  if (endsIn != null && endsIn <= 0) timing = `The ${conference.label} window ended on ${fmtDate(conference.endDate)}.`
  else if (startsIn != null && startsIn > 0) timing = `Starts in ${fmtCountdown(startsIn)} · ends ${fmtDate(conference.endDate)}`
  else if (endsIn != null) timing = `${fmtCountdown(endsIn)} left before ${conference.label} closes`
  else timing = 'Ask your admin to set the start and end dates for this conference.'

  return (
    <section className="admin-section">
      <h2>Conference goal — {conference.label}</h2>
      <p className="sub">Your {roleLabel} target for this conference.</p>
      <div className="bench-grid">
        <div className={`bench-card${prayer.percent >= 100 ? ' done' : ''}`}>
          <div className="bench-top"><span className="bench-label">Target</span><span className="bench-count">{fmtHours(prayer.target)}</span></div>
          <div className="book-bar"><i style={{ width: `${prayer.percent ?? 0}%` }} /></div>
          <span className="bench-hint">{pctText(prayer.percent)} of the {conference.label} prayer target · {fmtHours(prayer.remaining)} left</span>
        </div>
        <div className="bench-card">
          <div className="bench-top"><span className="bench-label">Prayed</span><span className="bench-count">{fmtHours(prayer.logged)}</span></div>
          <span className="bench-hint">{timing}</span>
          {(conference.startDate || conference.endDate) && (
            <span className="bench-hint">Window: {conference.startDate ? fmtDate(conference.startDate) : 'not set'} — {conference.endDate ? fmtDate(conference.endDate) : 'not set'}</span>
          )}
        </div>
      </div>
    </section>
  )
}

export default function PrayerFasting() {
  const { sessions, add, remove } = usePrayerSessions()
  const { entries: fasts, loading: fastsLoading, error: fastsError, add: addFast, remove: removeFast } = useFastingEntries()
  const { targets } = usePrayerTargets()
  const { targets: fastingTargets } = useFastingTargets()
  const { data: report } = useReportSummary()
  const { user } = useAuth()
  const audiences = visibleAudiences(user)

  const roleKey = ['leader', 'overseer', 'admin'].includes(user?.role) ? 'leaders' : 'members'
  const roleLabel = roleKey === 'leaders' ? 'leader' : 'member'
  const dailyTarget = Math.max(0, Number(targets[roleKey]) || 0)
  const yearlyTarget = dailyTarget * DAYS

  const [seconds, setSeconds] = useState(0)
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [timerEvents, setTimerEvents] = useState(['general'])
  const [manual, setManual] = useState({ hours: '', minutes: '', events: ['general'] })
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
  const fastTarget = (fastingTargets.general || 0) + (fastingTargets.women || 0) + (fastingTargets.ministries || 0) + (fastingTargets.youth || 0)
  const fastPct = fastTarget ? Math.min(100, Math.round((monthFasts.length / fastTarget) * 100)) : 0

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
    try {
      await add({ seconds: value, events: timerEvents })
      resetTimer()
      setTimerEvents(['general'])
      setError('')
    } catch (err) {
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
    setSaving(true)
    try {
      await add({ seconds: Math.round(total * 60), events: manual.events })
      setManual({ hours: '', minutes: '', events: ['general'] })
      setError('')
    } catch (err) {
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
    try {
      await addFast({ date: parsed.toISOString(), events: fastEvents })
      setFastEvents(['general'])
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setFastSaving(false)
    }
  }

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <h1>Prayer &amp; Fasting</h1>
            <p className="sub">Log your prayer time — use the timer or enter hours and minutes manually. The admin sets a daily target for leaders and members.</p>
          </div>
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="flame" />{fmtDuration(totalSeconds)} prayed</span>
            <span className="bs-stat"><Icon name="check" />{sessions.length} sessions</span>
          </div>
        </div>

        <div className="bench-grid">
          <div className={`bench-card${todayDone ? ' done' : ''}`}>
            <div className="bench-top">
              <span className="bench-label">Today — {roleLabel} target</span>
              <span className="bench-count">{fmtDuration(todayMinutes * 60)} / {fmtHours(dailyTarget)}</span>
            </div>
            <div className="book-bar"><i style={{ width: `${todayPct}%` }} /></div>
            <span className="bench-hint">{dailyTarget === 0 ? `No daily prayer target has been set for ${roleKey}.` : todayDone ? 'Daily prayer target reached!' : `${todayPct}% of today's target · ${fmtHours(Math.max(0, dailyTarget - todayMinutes))} remaining`}</span>
          </div>
          <div className={`bench-card${yearDone ? ' done' : ''}`}>
            <div className="bench-top">
              <span className="bench-label">This year — {roleLabel} target</span>
              <span className="bench-count">{fmtDuration(creditedMinutes * 60)} / {fmtHours(yearlyTarget)}</span>
            </div>
            <div className="book-bar"><i style={{ width: `${yearlyPct}%` }} /></div>
            <span className="bench-hint">{yearlyTarget === 0 ? 'No yearly prayer target has been set.' : yearDone ? 'Year target reached!' : `${yearlyPct}% of the yearly target`}</span>
          </div>
        </div>
        {extraMinutes > 0.5 && <p className="sub" style={{ marginTop: 8 }}>{fmtHours(extraMinutes)} of extra prayer is kept in your record, but it does not count ahead or cover a missed day.</p>}

        {Array.isArray(report?.conferences) && report.conferences.length > 0
          ? report.conferences.map((c) => <ConferenceCard key={c.key} conference={c} />)
          : report?.conference ? <ConferenceCard conference={report.conference} /> : null}

        {error && <p className="form-error">{error}</p>}
        {fastsError && <p className="form-error">{errorMessage(fastsError)}</p>}

        <section className="admin-section" style={{ marginTop: 16 }}>
          <h2>Fasting this month</h2>
          <p className="sub">Log each completed fast. Monthly targets are set per event by the admin.</p>
          <div className="bench-grid">
            <div className={`bench-card${fastTarget > 0 && fastPct >= 100 ? ' done' : ''}`}>
              <div className="bench-top">
                <span className="bench-label">This month</span>
                <span className="bench-count">{monthFasts.length} / {fastTarget} fasts</span>
              </div>
              <div className="book-bar"><i style={{ width: `${fastPct}%` }} /></div>
              <span className="bench-hint">{fastTarget === 0 ? 'No monthly fasting target set.' : fastPct >= 100 ? 'Monthly fasting target reached!' : `${fastPct}% complete`}</span>
            </div>
          </div>
          <form className="msg-form" onSubmit={logFast} style={{ marginTop: 12 }}>
            <input type="date" value={fastDate} onChange={(e) => setFastDate(e.target.value)} aria-label="Fasting date" />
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
            <div className="msg-list" style={{ marginTop: 10 }}>
              {monthFasts.map((entry) => (
                <div key={entry.id} className="msg-card">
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
          <section className="admin-section prayer-timer-card">
            <h2>Prayer timer</h2>
            <p className="sub">Start the timer while you pray — it saves automatically when you stop.</p>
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

          <section className="admin-section">
            <h2>Log manually</h2>
            <p className="sub">Already prayed? Enter the hours and minutes. It counts toward the same daily target.</p>
            <form className="msg-form" onSubmit={submitManual}>
              <input type="number" min="0" step="1" placeholder="Hours" value={manual.hours} onChange={(e) => setManual((f) => ({ ...f, hours: e.target.value }))} style={{ maxWidth: 110 }} />
              <input type="number" min="0" max="59" step="1" placeholder="Minutes" value={manual.minutes} onChange={(e) => setManual((f) => ({ ...f, minutes: e.target.value }))} style={{ maxWidth: 110 }} />
              <button className="btn pri" type="submit" disabled={saving}><Icon name="plus" /> Add time</button>
            </form>
            <div className="tag-picker">
              <span className="tag-picker-label">Events:</span>
              {audiences.map((a) => (
                <button key={a.key} type="button" className={`book-tag pick ${a.key}${manual.events.includes(a.key) ? ' on' : ''}`} onClick={() => toggleManualEvent(a.key)}>{a.label}</button>
              ))}
            </div>
          </section>
        </div>

        <div className="msg-list">
          {sessions.map((s, i) => (
            <motion.div key={s.id} className="msg-card" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03, duration: 0.3 }}>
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
        </div>
      </main>
    </AppShell>
  )
}
