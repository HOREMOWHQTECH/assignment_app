import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import Icon from './Icon.jsx'
import { useBibleProgress } from '../api/bibleStudy.js'
import { useBookProgress, useAllBooks } from '../api/books.js'
import { usePrayerSessions } from '../api/prayer.js'
import { useMessages } from '../api/messages.js'

function sameDay(iso) {
  const date = new Date(iso)
  const now = new Date()
  return date.getUTCFullYear() === now.getUTCFullYear()
    && date.getUTCMonth() === now.getUTCMonth()
    && date.getUTCDate() === now.getUTCDate()
}

export default function QuickLog() {
  const { recent: bibleRecent } = useBibleProgress()
  const { progress: bookProgress } = useBookProgress()
  const allBooks = useAllBooks()
  const { sessions } = usePrayerSessions()
  const { entries: messages } = useMessages()

  const bookTitles = useMemo(() => Object.fromEntries(allBooks.map((b) => [b.id, b.title])), [allBooks])

  const recentBible = bibleRecent.slice(0, 2).map((r) => r.book).join(', ')
  const recentBooks = useMemo(
    () => Object.entries(bookProgress)
      .filter(([, p]) => p.lastRead)
      .sort((a, b) => (b[1].lastRead || 0) - (a[1].lastRead || 0))
      .slice(0, 2)
      .map(([id]) => bookTitles[id])
      .filter(Boolean)
      .join(', '),
    [bookProgress, bookTitles],
  )

  const prayedToday = useMemo(
    () => sessions.filter((s) => sameDay(s.date)).reduce((sum, s) => sum + (s.seconds ?? (s.minutes || 0) * 60), 0) / 60,
    [sessions],
  )
  const messagesToday = useMemo(() => messages.filter((m) => sameDay(m.date)).length, [messages])

  const ACCESS = [
    {
      to: '/bible-study',
      icon: 'book',
      label: 'Bible Study',
      sub: recentBible ? `Recent: ${recentBible}` : 'Start your reading plan',
    },
    {
      to: '/books',
      icon: 'lib',
      label: 'Books',
      sub: recentBooks ? `Recent: ${recentBooks}` : 'No books started yet',
    },
    {
      to: '/prayer-fasting',
      icon: 'clock',
      label: 'Prayer & Fasting',
      sub: prayedToday > 0 ? `${Math.round(prayedToday)}m prayed today` : 'No prayer logged today',
    },
    {
      to: '/messages',
      icon: 'phones',
      label: 'Messages',
      sub: messagesToday > 0 ? `${messagesToday} logged today` : 'No messages today',
    },
  ]

  return (
    <motion.section
      className="card log"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: 'easeOut', delay: 0.3 }}
      aria-labelledby="ql"
    >
      <h2 id="ql">Quick Access</h2>
      <div className="tiles">
        {ACCESS.map((item) => (
          <Link key={item.to} to={item.to} className="tile tile-link">
            <span className="ic">
              <Icon name={item.icon} />
            </span>
            <span className="tile-text">
              <strong>{item.label}</strong>
              <small>{item.sub}</small>
            </span>
          </Link>
        ))}
      </div>
    </motion.section>
  )
}
