import { motion } from 'framer-motion'
import PageActions from './PageActions.jsx'

const GoogleIcon = () => (
  <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
    <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62z" />
    <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18z" />
    <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3.01-2.33z" />
    <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.43 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58z" />
  </svg>
)

export function GoogleButton({ onClick, label = 'Continue with Google', disabled = false }) {
  return (
    <motion.button
      className="google-btn"
      type="button"
      onClick={onClick}
      disabled={disabled}
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.98 }}
    >
      <GoogleIcon />
      {label}
    </motion.button>
  )
}

export function AuthShell({ title, subtitle, children, footer, showPageActions = true }) {
  return (
    <div className="auth-wrap">
      {showPageActions && (
        <div className="auth-page-actions">
          <PageActions />
        </div>
      )}
      <motion.div
        className="auth-card"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
      >
        <div className="auth-brand">
          <div className="logo" role="img" aria-label="HOREMOW logo" />
          <span>HOREMOW</span>
        </div>
        <h1>{title}</h1>
        <p className="sub">{subtitle}</p>
        {children}
        {footer}
      </motion.div>
    </div>
  )
}
