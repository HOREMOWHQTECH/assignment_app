import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import Icon from './Icon.jsx'
import { useChallenges } from '../api/challenges.js'
import { useAppSettings } from '../api/settings.js'

export default function ChallengeStrip({ event, audience }) {
  const { settings } = useAppSettings()
  const { data } = useChallenges({ event, audience })

  if (settings.modules?.challenges === false || !data?.daily) return null

  const daily = data.daily
  const pct = Math.min(100, Math.round((daily.progress / Math.max(1, daily.targetValue)) * 100))

  return (
    <motion.section
      className="card ch-strip"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut', delay: 0.35 }}
    >
      <span className="ch-strip-ic"><Icon name={daily.icon || 'star'} /></span>
      <div className="ch-strip-info">
        <span className="ch-kind">Daily Challenge{data.streak ? ` · ${data.streak}d streak` : ''}</span>
        <strong>{daily.title}</strong>
        <div className="book-bar"><i style={{ width: `${pct}%` }} /></div>
      </div>
      <Link className="btn pri sm" to="/challenges">View challenges</Link>
    </motion.section>
  )
}
