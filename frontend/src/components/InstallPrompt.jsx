import { useEffect, useState } from 'react'

const DISMISS_KEY = 'horemow-install-dismissed-at'
const DISMISS_DAYS = 7

function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

function isIosSafari() {
  const ua = window.navigator.userAgent || ''
  const ios = /iphone|ipad|ipod/i.test(ua)
  const safari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua)
  return ios && safari
}

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0)
    return at > 0 && Date.now() - at < DISMISS_DAYS * 24 * 60 * 60 * 1000
  } catch {
    return false
  }
}

// PWA install prompt (enabled 27 Dec): capture the browser's
// beforeinstallprompt and offer a clear Install button; iOS Safari has
// no such event, so it gets Add to Home Screen guidance instead. Never
// shows when already installed (standalone) or recently dismissed.
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState(null)
  const [showIosHint, setShowIosHint] = useState(false)
  const [hidden, setHidden] = useState(true)

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return undefined
    const onBeforeInstall = (event) => {
      event.preventDefault()
      setDeferred(event)
      setHidden(false)
    }
    const onInstalled = () => {
      setDeferred(null)
      setShowIosHint(false)
      setHidden(true)
    }
    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)
    if (isIosSafari()) {
      setShowIosHint(true)
      setHidden(false)
    }
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (hidden || (!deferred && !showIosHint)) return null

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()))
    } catch { /* storage unavailable */ }
    setHidden(true)
  }

  const install = async () => {
    if (!deferred) return
    deferred.prompt()
    try {
      await deferred.userChoice
    } catch { /* prompt dismissed by browser */ }
    setDeferred(null)
    setHidden(true)
  }

  return (
    <div className="install-prompt" role="dialog" aria-label="Install MY DIVINE ASSIGNMENT">
      <div className="install-prompt-text">
        <strong>Install MY DIVINE ASSIGNMENT</strong>
        <span>
          {deferred
            ? 'Add it to your home screen for quick access.'
            : 'Tap Share, then “Add to Home Screen”.'}
        </span>
      </div>
      {deferred && (
        <button type="button" className="install-prompt-btn" onClick={install}>
          Install
        </button>
      )}
      <button
        type="button"
        className="install-prompt-close"
        aria-label="Dismiss install prompt"
        onClick={dismiss}
      >
        ×
      </button>
    </div>
  )
}
