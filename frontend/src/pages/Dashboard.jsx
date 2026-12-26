import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { DashboardSkeleton } from '../components/Skeleton.jsx'
import { useDashboard } from '../api/dashboard.js'
import { errorMessage } from '../api/client.js'
import { useTheme } from '../theme/ThemeContext.jsx'
import { pctText, withSuffix } from '../lib/format.js'

const CONFERENCE_ICONS = { women: 'heart', ministries: 'book', youth: 'star', general: 'users' }
const ASSIGNMENT_ICONS = {
  prayers: 'heart',
  'bible-reading': 'book',
  commentary: 'chat',
  'soul-winning': 'users',
  fasting: 'flame',
  'book-reading': 'book',
  messages: 'chat',
}

const COMPONENT_ROWS = [
  ['fasting', 'Fasting', (c) => `${c.logged}/${c.target} days`],
  ['books', 'Books', (c) => `${c.logged}/${c.target}`],
  ['messages', 'Messages', (c) => `${c.logged}/${c.target}`],
  ['bible', 'Bible', (c) => `${c.rangeLabel} ${c.logged}/${c.target}`],
  ['souls', 'Souls', (c) => `${c.logged}/${c.target}`],
]


function HeroRing({ percent }) {
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const filled = percent === null || percent === undefined ? 0 : percent
  return (
    <div
      className="dash-ring"
      role="img"
      aria-label={percent === null || percent === undefined
        ? 'Conference progress'
        : `${percent}% of conference target`}
    >
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle className="dash-ring-track" cx="60" cy="60" r={radius} />
        <circle
          className="dash-ring-value"
          cx="60"
          cy="60"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - filled / 100)}
        />
      </svg>
      <strong>{pctText(percent)}</strong>
    </div>
  )
}

export default function Dashboard() {
  const [selection, setSelection] = useState('general')
  const { data, isLoading, error, refetch } = useDashboard({ event: selection })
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

  return (
    <AppShell bare>
      <main className="dash">
        <header className="dash-head">
          <button
            type="button"
            className="dash-head-btn"
            aria-label="Open menu"
            onClick={() => window.dispatchEvent(new CustomEvent('horemow:menu'))}
          >
            <Icon name="menu" />
          </button>
          <label className="dash-select">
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
            <Icon name="chevD" className="i dash-select-chev" />
          </label>
          <span className="dash-streak" aria-label={data ? `${data.streak} day streak` : 'Streak loading'}>
            <Icon name="flame" />
            {data ? `${data.streak}d` : '—'}
          </span>
          <button
            type="button"
            className="dash-head-btn dash-theme"
            aria-label="Switch theme"
            onClick={toggleTheme}
          >
            <Icon name="sun" className="i sun" />
            <Icon name="moon" className="i moon" />
          </button>
        </header>

        {filters.length > 0 && (
          <nav className="dash-filters" aria-label="Conference filter">
            {filters.map((filter) => (
              <button
                key={filter.value}
                type="button"
                className={`dash-filter${selection === filter.value ? ' selected' : ''}`}
                aria-pressed={selection === filter.value}
                onClick={() => setSelection(filter.value)}
              >
                {filter.label}
              </button>
            ))}
          </nav>
        )}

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
            <section className="dash-hero" aria-label="Your progress">
              <HeroRing percent={percent} />
              <div className="dash-hero-text">
                <h1>{user.name}</h1>
                {subtitle && <p className="dash-hero-sub">{subtitle}</p>}
                {percent !== null && data.goal.message && (
                  <p className={`dash-hero-goal${data.goal.belowGoal ? ' below' : ''}`}>
                    {data.goal.message}
                  </p>
                )}
              </div>
            </section>

            <h2 className="dash-section-title">Conferences</h2>
            <section className="dash-conferences" aria-label="Conferences">
              {[...(data.conferences || [])]
                .sort((a, b) => ['women', 'ministries', 'youth', 'general'].indexOf(a.key)
                  - ['women', 'ministries', 'youth', 'general'].indexOf(b.key))
                .map((conference) => (
                <button
                  key={conference.key}
                  type="button"
                  className={`dash-conference${selection === conference.key ? ' selected' : ''}`}
                  aria-pressed={selection === conference.key}
                  aria-label={`${conference.label}, ${pctText(conference.percent)}${conference.prayer ? `, ${conference.prayer.hoursPrayed} hours prayed, ${conference.prayer.hoursLeft} hours left` : ''}`}
                  onClick={() => setSelection(conference.key)}
                >
                  <span className="dash-conference-top">
                    <Icon name={CONFERENCE_ICONS[conference.key] || 'users'} />
                    <strong>
                      {pctText(conference.percent)}
                    </strong>
                  </span>
                  <span className="dash-conference-label">{conference.label}</span>
                  {conference.prayer && (
                    <span className="dash-conference-detail">
                      {conference.prayer.hoursPrayed}h prayed · {conference.prayer.hoursLeft}h left
                      {' '}({pctText(conference.prayer.percent)})
                    </span>
                  )}
                  <span className="dash-conference-rows">
                    {COMPONENT_ROWS.map(([key, label, format]) => {
                      const entry = conference.components?.find((c) => c.key === key)
                      if (!entry) return null
                      return (
                        <span key={key} className="dash-conference-row">
                          <span>{label}</span>
                          <strong>{format(entry)} · {pctText(entry.percent)}</strong>
                        </span>
                      )
                    })}
                  </span>
                  <span className="dash-track" aria-hidden="true">
                    <i style={{ width: `${conference.percent || 0}%` }} />
                  </span>
                </button>
                ))}
            </section>

            <h2 className="dash-section-title">Assignments</h2>
            <section className="dash-assignments" aria-label="Assignments">
              {(data.assignments || []).map((assignment) => (
                <div
                  key={assignment.key}
                  className={`dash-assignment${assignment.key === 'commentary' ? ' indent' : ''}`}
                >
                  <span className="dash-assignment-icon">
                    <Icon name={ASSIGNMENT_ICONS[assignment.key] || 'book'} />
                  </span>
                  <span className="dash-assignment-label">{assignment.label}</span>
                  <span className="dash-assignment-status">{assignment.statusText}</span>
                  <Link
                    className="dash-assignment-add"
                    to={assignment.path}
                    aria-label={`Log ${assignment.label}`}
                  >
                    <Icon name="plus" />
                  </Link>
                </div>
              ))}
              {!data.assignments?.length && (
                <p className="dash-empty">No assignments available yet.</p>
              )}
            </section>
            {data.assignment2027?.audio?.note && (
              <p className="dash-note">{data.assignment2027.audio.note}</p>
            )}
          </>
        )}
      </main>
    </AppShell>
  )
}
