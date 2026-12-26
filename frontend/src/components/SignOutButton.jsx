import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { pendingFor } from '../lib/offlineQueue.js'

/**
 * Visible "Sign out" used in the sidebar, Settings and the profile menu.
 * Always confirms first (a stray tap must not end the session); when
 * offline changes are still waiting to sync it says so plainly, because
 * signing out clears them from this device. The confirm sheet covers the
 * bottom nav/mic and closes on backdrop, Escape or Back.
 */
export default function SignOutButton({ className = '', label = 'Sign out', onBeforeSignOut }) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const pushedRef = useRef(false)
  const pending = user?.id ? pendingFor(user.id).length : 0

  const close = () => {
    setConfirming(false)
    if (pushedRef.current) {
      pushedRef.current = false
      try { window.history.back() } catch { /* ignore */ }
    }
  }

  const open = () => {
    setConfirming(true)
    try {
      window.history.pushState({ horemowSignOut: true }, '')
      pushedRef.current = true
    } catch { /* history unavailable */ }
  }

  useEffect(() => {
    if (!confirming) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => { if (event.key === 'Escape') close() }
    const onPopState = () => {
      pushedRef.current = false
      setConfirming(false)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('popstate', onPopState)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('popstate', onPopState)
    }
    // close is stable enough for this sheet's lifetime
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [confirming])

  const signOut = async () => {
    if (busy) return
    setBusy(true)
    pushedRef.current = false
    onBeforeSignOut?.()
    try {
      await logout()
    } finally {
      setBusy(false)
      setConfirming(false)
      navigate('/login', { replace: true })
    }
  }

  if (!user) return null

  return (
    <>
      <button type="button" className={className} onClick={open}>
        <Icon name="logout" />
        <span>{label}</span>
      </button>
      {confirming && createPortal(
        <div className="signout-backdrop" onClick={close}>
          <div
            className="signout-sheet"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="signout-title"
            aria-describedby="signout-desc"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="signout-title">Sign out?</h2>
            <p id="signout-desc">
              {pending > 0
                ? `You have ${pending} change${pending === 1 ? '' : 's'} waiting to sync. Signing out clears ${pending === 1 ? 'it' : 'them'} from this device.`
                : 'Your session and saved data on this device will be cleared.'}
            </p>
            <div className="signout-actions">
              <button type="button" className="btn out" onClick={close} disabled={busy}>
                Stay signed in
              </button>
              <button type="button" className="btn signout-confirm" onClick={signOut} disabled={busy} autoFocus>
                {busy ? 'Signing out…' : 'Sign out'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
