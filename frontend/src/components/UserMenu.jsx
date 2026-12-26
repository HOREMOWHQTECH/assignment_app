import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import Icon from './Icon.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import SignOutButton from './SignOutButton.jsx'

export default function UserMenu() {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const { user } = useAuth()

  useEffect(() => {
    if (!open) return
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    const onKeyDown = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])


  return (
    <div className="user-menu" ref={ref}>
      <motion.button
        className={`um-btn${open ? ' open' : ''}`}
        type="button"
        aria-label="Account menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        whileTap={{ scale: 0.9 }}
      >
        <Icon name="user" />
      </motion.button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="um-drop"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.15 }}
          >
            <Link className="um-item" to="/settings" onClick={() => setOpen(false)}>
              Settings
            </Link>
            {user?.role === 'admin' && (
              <Link className="um-item" to="/admin" onClick={() => setOpen(false)}>
                <Icon name="shield" />
                Admin
              </Link>
            )}
            <SignOutButton className="um-item danger" onBeforeSignOut={() => setOpen(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
