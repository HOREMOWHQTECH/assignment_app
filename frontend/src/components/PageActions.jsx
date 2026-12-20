import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import Icon from './Icon.jsx'
import UserMenu from './UserMenu.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { useTheme } from '../theme/ThemeContext.jsx'

/** Shared theme and account actions used by every application page. */
export default function PageActions() {
  const { toggleTheme } = useTheme()
  const { user } = useAuth()

  return (
    <div className="page-actions">
      <motion.button
        className="icon-btn"
        type="button"
        aria-label="Switch theme"
        title="Switch theme"
        onClick={toggleTheme}
        whileTap={{ scale: 0.9 }}
      >
        <Icon name="sun" className="i sun" />
        <Icon name="moon" className="i moon" />
      </motion.button>
      {user ? (
        <UserMenu />
      ) : (
        <Link className="um-btn" to="/login" aria-label="Sign in" title="Sign in">
          <Icon name="user" />
        </Link>
      )}
    </div>
  )
}
