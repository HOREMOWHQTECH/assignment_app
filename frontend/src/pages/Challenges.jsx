import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import AppShell from '../components/AppShell.jsx'
import Icon from '../components/Icon.jsx'
import { useChallenges, useChallengeCheckIn } from '../api/challenges.js'
import { errorMessage } from '../api/client.js'

function dayLabel(period) {
  try {
    return new Date(`${period}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short' })
  } catch {
    return ''
  }
}

function ChallengeCard({ challenge, badge, index = 0, onCheckIn, checking }) {
  if (!challenge) return null
  const isDaily = challenge.kind === 'daily'
  const pct = isDaily
    ? Math.min(100, Math.round((challenge.progress / Math.max(1, challenge.targetValue)) * 100))
    : Math.min(100, challenge.pct || 0)

  return (
    <motion.section
      className={`card ch-card ${challenge.kind}${challenge.done ? ' done' : ''}`}
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay: 0.1 + index * 0.12 }}
      whileHover={{ y: -4 }}
    >
      <div className="ch-top">
        <motion.span
          className="ch-ic"
          initial={{ rotate: -12, scale: 0.8 }}
          animate={{ rotate: 0, scale: 1 }}
          transition={{ duration: 0.5, delay: 0.35 + index * 0.12, type: 'spring', stiffness: 200 }}
        >
          <Icon name={challenge.icon || 'star'} />
        </motion.span>
        <div>
          <span className="ch-kind">{badge}</span>
          <span className="ch-cat">{challenge.label}</span>
        </div>
        {challenge.done && (
          <motion.span
            className="ch-done"
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          >
            <Icon name="check" /> Done
          </motion.span>
        )}
      </div>
      <div>
        <h3>{challenge.title}</h3>
        <p>{challenge.description}</p>
      </div>
      <div className="ch-progress">
        <div className="book-bar"><i style={{ width: `${pct}%` }} /></div>
        <div className="ch-meta">
          {isDaily ? (
            <span><b>{challenge.progress}</b> / {challenge.targetValue} {challenge.unit}{challenge.targetValue === 1 ? '' : 's'}</span>
          ) : (
            <span><b>{challenge.pct}%</b> now · goal {challenge.targetPct}%</span>
          )}
          <span>{pct}%</span>
        </div>
      </div>
      <div className="ch-actions">
        <Link className="btn out sm" to={challenge.path || '/'}>
          Open {challenge.label} <Icon name="arrow" />
        </Link>
        <motion.button
          className="btn pri sm"
          type="button"
          disabled={challenge.done || checking}
          onClick={() => onCheckIn(challenge.kind)}
          whileTap={{ scale: 0.94 }}
          whileHover={challenge.done ? undefined : { scale: 1.03 }}
        >
          <Icon name={challenge.done ? 'check' : 'star'} />
          {challenge.done ? 'Completed' : 'Check in'}
        </motion.button>
      </div>
    </motion.section>
  )
}

export default function Challenges() {
  const { data, isLoading, error } = useChallenges()
  const checkIn = useChallengeCheckIn()

  const recent = [...(data?.recentDaily || [])].reverse()

  return (
    <AppShell>
      <main>
        <div className="bs-head">
          <div>
            <h1>Challenges</h1>
            <p className="sub">Daily and weekly challenges built around the areas where you are falling behind.</p>
          </div>
          <div className="bs-stats">
            <span className="bs-stat"><Icon name="flame" />{data?.streak ?? 0} day streak</span>
            {data?.week?.label && <span className="bs-stat"><Icon name="cal" />{data.week.label}</span>}
          </div>
        </div>

        {error && <div className="auth-err">{errorMessage(error)}</div>}

        {isLoading || !data ? (
          <div className="ch-grid">
            <div className="card ch-card"><div className="sk sk-line" style={{ width: '40%' }} /><div className="sk sk-line" /><div className="sk sk-line" style={{ width: '80%' }} /></div>
            <div className="card ch-card"><div className="sk sk-line" style={{ width: '40%' }} /><div className="sk sk-line" /><div className="sk sk-line" style={{ width: '80%' }} /></div>
          </div>
        ) : (
          <>
            <div className="ch-grid">
              <ChallengeCard
                challenge={data.daily}
                badge="Daily Challenge"
                index={0}
                checking={checkIn.isPending}
                onCheckIn={(kind) => checkIn.mutate(kind)}
              />
              <ChallengeCard
                challenge={data.weekly}
                badge="Weekly Challenge"
                index={1}
                checking={checkIn.isPending}
                onCheckIn={(kind) => checkIn.mutate(kind)}
              />
            </div>

            <motion.section
              className="card ch-history"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: 'easeOut', delay: 0.35 }}
            >
              <h2>This week</h2>
              <p className="sub">Check in every day to keep your streak alive.</p>
              <div className="ch-days">
                {recent.map((day, i) => (
                  <motion.span
                    key={day.period}
                    className={`ch-day${day.done ? ' done' : ''}`}
                    title={day.title || ''}
                    initial={{ opacity: 0, scale: 0.4, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ delay: 0.45 + i * 0.06, type: 'spring', stiffness: 260, damping: 18 }}
                  >
                    <i>{dayLabel(day.period)}</i>
                  </motion.span>
                ))}
              </div>
            </motion.section>
          </>
        )}
      </main>
    </AppShell>
  )
}
