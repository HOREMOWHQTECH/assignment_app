import { motion } from 'framer-motion'
import Icon from './Icon.jsx'
import { useTheme } from '../theme/ThemeContext.jsx'

/** Shared theme action used by every application page header.
 *  No profile icon here — account/settings live in Settings. */
export default function PageActions() {
  const { toggleTheme } = useTheme()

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
    </div>
  )
}
