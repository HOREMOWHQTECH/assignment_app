import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { DashboardSkeleton } from '../components/Skeleton.jsx'
import { useDashboard } from '../api/dashboard.js'
import { useChallenges, useChallengeCheckIn } from '../api/challenges.js'
import { errorMessage } from '../api/client.js'
import { useTheme } from '../theme/ThemeContext.jsx'
import { goalPointsText, pctTextOneDecimal, withSuffix } from '../lib/format.js'
import { conferenceDaysLeftText } from '../lib/conferenceKpi.js'

// Reference order: Women first only when the backend includes it
// (female/admin accounts); men never receive it.
const CONFERENCE_ORDER = ['women', 'ministries', 'youth', 'general']
const CONFERENCE_ICONS = { women: 'heart', ministries: 'book', youth: 'star', general: 'users' }

// Reference assignment rows, in order. Messages is intentionally not a
// dashboard row — it stays reachable from the bottom nav / sidebar.
const ASSIGNMENT_ROWS = [
  { key: 'prayers', label: 'Prayer', icon: 'heart' },
  { key: 'bible-reading', label: 'Bible Reading', icon: 'book' },
  { key: 'soul-winning', label: 'Soul Winning', icon: 'users' },
  { key: 'fasting', label: 'Fasting', icon: 'flame' },
  { key: 'book-reading', label: 'Book Reading', icon: 'book' },
]

const clampPercent = (value) =>
  value === null || value === undefined || !Number.isFinite(Number(value))
    ? 0
    : Math.min(100, Math.max(0, Number(value)))

export default function Dashboard() {
  const [selection, setSelection] = useState('general')
  const { data, isLoading, error, refetch } = useDashboard({ event: selection })
  const { data: challenges } = useChallenges({ event: selection })
  const checkIn = useChallengeCheckIn()
  const { toggleTheme } = useTheme()

  const filters = data?.filters?.events || []
  useEffect(() => {
    if (filters.length && !filters.some((filter) => filter.value === selection)) {
      setSelection('general')
    }
  }, [filters, selection])

  const user = data?.user
  // No role label for members in the name area — just chapter/zone.
  const roleLabel = user && user.roleKey !== 'member' && !/^general (member|membership)$/i.test(user.role || '')
    ? user.role
    : ''
  const subtitle = user
    ? [roleLabel, withSuffix(user.chapter, 'Chapter'), withSuffix(user.zone, 'Zone')]
      .filter(Boolean)
      .join(', ')
    : ''
  const percent = data?.goal?.percent ?? null
  const goalText = goalPointsText(percent)

  const conferences = [...(data?.conferences || [])].sort(
    (a, b) => CONFERENCE_ORDER.indexOf(a.key) - CONFERENCE_ORDER.indexOf(b.key),
  )
  const assignments = ASSIGNMENT_ROWS
    .map((row) => {
      const assignment = (data?.assignments || []).find((entry) => entry.key === row.key)
      return assignment ? { ...assignment, label: row.label, icon: row.icon } : null
    })
    .filter(Boolean)

  return (
    <AppShell bare>
      <main className="dash-main">
        <header className="dash-main-head">
          <button
            type="button"
            className="dash-main-icon-btn"
            aria-label="Open menu"
            onClick={() => window.dispatchEvent(new CustomEvent('horemow:menu'))}
          >
            <Icon name="menu" />
          </button>
          <label className="dash-main-select">
            <span className="sr-only">Conference period</span>
            <select
              value={selection}
              disabled={!filters.length}
              onChange={(event) => setSelection(event.target.value)}
            >
              {!filters.length && <option value={selection}>Loading…</option>}
              {filters.map((filter) => (
                <option key={filter.value} value={filter.value}>{filter.label}</option>
              ))}
            </select>
            <Icon name="chevD" className="i dash-main-select-chev" />
          </label>
          <span
            className="dash-main-streak"
            aria-label={data ? `${data.streak} day streak` : 'Streak loading'}
          >
            <Icon name="flame" />
            {data ? `${data.streak}d` : '—'}
          </span>
          <button
            type="button"
            className="dash-main-icon-btn dash-theme"
            aria-label="Switch theme"
            onClick={toggleTheme}
          >
            <Icon name="sun" className="i sun" />
            <Icon name="moon" className="i moon" />
          </button>
        </header>

        <div className="dash-main-body">
          {error && (
            <div className="auth-err dash-error" role="alert">
              <span>{errorMessage(error)}</span>
              <button type="button" className="btn out sm" onClick={() => refetch()}>Retry</button>
            </div>
          )}

          {isLoading || !data ? (
            !error && <DashboardSkeleton />
          ) : (
            <>
              <section className="dash-main-hero" aria-label="Your progress">
                <div className="dash-main-hero-top">
                  <div className="dash-main-hero-text">
                    <h1>{user.name}</h1>
                    {subtitle && <p className="dash-main-hero-sub">{subtitle}</p>}
                  </div>
                  <strong
                    className="dash-main-hero-percent"
                    aria-label={percent === null
                      ? 'Overall progress'
                      : `Overall progress ${pctTextOneDecimal(percent)}`}
                  >
                    {pctTextOneDecimal(percent)}
                  </strong>
                </div>
                <div className="dash-main-hero-bar" aria-hidden="true">
                  <i style={{ width: `${clampPercent(percent)}%` }} />
                  <span className="dash-main-hero-tick" />
                </div>
                <div className="dash-main-hero-foot">
                  <span>Overall progress</span>
                  {goalText && <span className="dash-main-hero-goal">{goalText}</span>}
                </div>
              </section>

              <div className="dash-main-cols">
                <section className="dash-main-block" aria-label="Conferences">
                  <h2 className="dash-main-title">Conferences</h2>
                  <div className="dash-main-card">
                    {conferences.map((conference) => {
                      const daysLeft = conferenceDaysLeftText(conference)
                      return (
                      <article
                        key={conference.key}
                        className="dash-main-conf"
                        aria-label={`${conference.label}, ${pctTextOneDecimal(conference.percent)}${daysLeft ? `, ${daysLeft}` : ''}`}
                      >
                        <span className="dash-main-tile">
                          <Icon name={CONFERENCE_ICONS[conference.key] || 'users'} />
                        </span>
                        <span className="dash-main-conf-body">
                          <span className="dash-main-conf-top">
                            <span className="dash-main-conf-label">{conference.label}</span>
                            <strong>{pctTextOneDecimal(conference.percent)}</strong>
                          </span>
                          <span className="dash-main-track" aria-hidden="true">
                            <i style={{ width: `${clampPercent(conference.percent)}%` }} />
                          </span>
                          {daysLeft && (
                            <span className="dash-main-conf-days">{daysLeft}</span>
                          )}
                        </span>
                      </article>
                      )
                    })}
                    {!conferences.length && (
                      <p className="dash-main-empty">No conferences available yet.</p>
                    )}
                  </div>
                </section>

                <section className="dash-main-block" aria-label="Assignments">
                  <h2 className="dash-main-title">Assignments</h2>
                  <div className="dash-main-card">
                    {assignments.map((assignment) => {
                      const status = assignment.logged ? 'Logged' : 'Not logged'
                      const hasPercent = assignment.percent !== null
                        && assignment.percent !== undefined
                        && Number.isFinite(Number(assignment.percent))
                      return (
                        <div key={assignment.key} className="dash-main-assign">
                          <span className="dash-main-tile">
                            <Icon name={assignment.icon} />
                          </span>
                          <span className="dash-main-assign-label">{assignment.label}</span>
                          <span className="dash-main-assign-status">{status}</span>
                          {hasPercent && (
                            <strong className="dash-main-assign-percent">
                              {pctTextOneDecimal(assignment.percent)}
                            </strong>
                          )}
                          <Link
                            className="dash-main-assign-add"
                            to={assignment.path}
                            aria-label={`Log ${assignment.label}`}
                          >
                            <Icon name="plus" />
                          </Link>
                        </div>
                      )
                    })}
                    {!assignments.length && (
                      <p className="dash-main-empty">No assignments available yet.</p>
                    )}
                  </div>
                </section>
              </div>

              <section className="dash-main-block" aria-label="Challenges">
                <h2 className="dash-main-title">Challenges</h2>
                <div className="dash-main-card">
                  {[['daily', 'Daily Challenge'], ['weekly', 'Weekly Challenge']].map(([kind, badge]) => {
                    const challenge = challenges?.[kind]
                    if (!challenge) return null
                    const pct = kind === 'daily'
                      ? Math.min(100, Math.round((challenge.progress / Math.max(1, challenge.targetValue)) * 100))
                      : Math.min(100, challenge.pct || 0)
                    return (
                      <article key={kind} className="dash-main-conf" aria-label={`${badge}: ${challenge.title}`}>
                        <span className="dash-main-tile"><Icon name={challenge.icon || 'star'} /></span>
                        <span className="dash-main-conf-body">
                          <span className="dash-main-conf-top">
                            <span className="dash-main-conf-label">{challenge.title}</span>
                            <strong>{challenge.done ? 'Done' : `${pct}%`}</strong>
                          </span>
                          <span className="dash-main-track" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                          <span className="dash-main-conf-days">{badge} · {challenge.label}</span>
                        </span>
                        <button
                          type="button"
                          className="btn pri sm"
                          disabled={challenge.done || checkIn.isPending}
                          onClick={() => checkIn.mutate(kind)}
                        >
                          {challenge.done ? 'Completed' : 'Check in'}
                        </button>
                      </article>
                    )
                  })}
                  {!challenges && <p className="dash-main-empty">Loading challenges…</p>}
                  <p className="dash-main-empty">
                    <Link to="/challenges">Open all challenges</Link>
                    {challenges ? ` · ${challenges.streak ?? 0} day challenge streak` : ''}
                  </p>
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </AppShell>
  )
}

