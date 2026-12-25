import { useEffect, useState } from 'react'

const DISMISSED_KEY = 'horemow-install-dismissed'

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches
    || window.navigator.standalone === true
}

function isIosSafari() {
  const ua = window.navigator.userAgent
  return /iphone|ipad|ipod/i.test(ua) && !/crios|fxios/i.test(ua)
}

// Shows the browser's install prompt ("Install app") whenever the site is
// visited and the app is not installed yet. Dismissing hides it for the
// rest of the session only. On iOS Safari (no beforeinstallprompt) shows
// the manual Add-to-Home-Screen hint instead.
export default function InstallPrompt() {
  const [deferred, setDeferred] = useState(null)
  const [visible, setVisible] = useState(false)
  const [iosHint, setIosHint] = useState(false)

  useEffect(() => {
    if (isStandalone()) return undefined
    if (sessionStorage.getItem(DISMISSED_KEY)) return undefined

    const onBeforeInstall = (e) => {
      e.preventDefault()
      setDeferred(e)
      setVisible(true)
    }
    const onInstalled = () => setVisible(false)

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)

    let iosTimer = null
    if (isIosSafari()) {
      iosTimer = setTimeout(() => setIosHint(true), 2500)
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
      if (iosTimer) clearTimeout(iosTimer)
    }
  }, [])

  const dismiss = () => {
    sessionStorage.setItem(DISMISSED_KEY, '1')
    setVisible(false)
    setIosHint(false)
  }

  const install = async () => {
    if (!deferred) return
    deferred.prompt()
    const choice = await deferred.userChoice.catch(() => null)
    if (choice?.outcome === 'accepted') setVisible(false)
    setDeferred(null)
  }

  if (!visible && !iosHint) return null

  return (
    <div
      role="dialog"
      aria-label="Install HOREMOW app"
      style={{
        position: 'fixed',
        left: 12,
        right: 12,
        bottom: 'calc(12px + env(safe-area-inset-bottom))',
        zIndex: 90,
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        maxWidth: 560,
        margin: '0 auto',
        padding: '12px 14px',
        borderRadius: 16,
        border: '1px solid var(--line, #e0e7e3)',
        background: 'var(--surface, #ffffff)',
        boxShadow: '0 10px 32px rgba(15, 30, 22, 0.22)',
      }}
    >
      <img src="/icons/icon-192.png" alt="" width="44" height="44" style={{ borderRadius: 10, flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <strong style={{ display: 'block', fontSize: 14 }}>Install HOREMOW app</strong>
        <span style={{ fontSize: 12.5, color: 'var(--muted, #66756c)' }}>
          {iosHint && !visible
            ? 'Tap Share, then “Add to Home Screen” to install.'
            : 'Add it to your home screen for faster access, even offline.'}
        </span>
      </div>
      {visible && (
        <button className="btn pri sm" type="button" onClick={install}>Install</button>
      )}
      <button className="btn ghost sm" type="button" onClick={dismiss}>Later</button>
    </div>
  )
}
