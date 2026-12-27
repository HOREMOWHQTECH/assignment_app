import { useCallback, useEffect, useRef, useState } from 'react'
import Sidebar from './Sidebar.jsx'
import BottomNav from './BottomNav.jsx'
import VoiceAssistant from './VoiceAssistant.jsx'
import Icon from './Icon.jsx'
import PageActions from './PageActions.jsx'

// Below this width the sidebar is an overlay drawer (never in-flow, so it
// can never squeeze the page) and the bottom nav is shown. The in-flow
// sidebar only appears when there is room for it AND the content:
// 252px sidebar + a readable dashboard column needs ~1180px. A phone in
// "desktop site" mode (~980px CSS width) therefore still gets the drawer
// + bottom nav instead of a squeezed two-column dashboard.
// Keep in sync with the 1179px rules at the end of index.css.
export const DRAWER_MAX_WIDTH = 1179
const isDrawerWidth = () =>
  typeof window !== 'undefined' && window.innerWidth <= DRAWER_MAX_WIDTH

export default function AppShell({ children, bare = false, hideBottomNav = false, title = '', subtitle = '', headerActions = null }) {
  // collapsed = sidebar hidden. In drawer widths that means the drawer is
  // closed; on desktop it means the icon rail.
  const [collapsed, setCollapsed] = useState(() => isDrawerWidth())
  const pushedRef = useRef(false)
  const collapsedRef = useRef(collapsed)
  collapsedRef.current = collapsed

  const openDrawer = useCallback(() => {
    setCollapsed(false)
    // One history entry per drawer opening so the phone Back button
    // closes the drawer instead of leaving the page.
    if (isDrawerWidth() && !pushedRef.current) {
      try {
        window.history.pushState({ ...(window.history.state || {}), horemowDrawer: true }, '')
        pushedRef.current = true
      } catch { /* history unavailable */ }
    }
  }, [])

  // Close the drawer. `navigate` = a link/sign-out is about to change the
  // route, so leave history alone (going back would undo the navigation).
  const closeDrawer = useCallback(({ navigate = false } = {}) => {
    setCollapsed(true)
    if (pushedRef.current) {
      pushedRef.current = false
      if (!navigate) {
        try { window.history.back() } catch { /* ignore */ }
      } else {
        // Clear the drawer flag on this entry (keeping React Router's
        // state) so Back from the next page lands here cleanly instead
        // of on a stale drawer entry that renders blank.
        try {
          window.history.replaceState(
            { ...(window.history.state || {}), horemowDrawer: false },
            '',
          )
        } catch { /* ignore */ }
      }
    }
  }, [])

  const toggle = useCallback(() => {
    if (collapsedRef.current) openDrawer()
    else closeDrawer()
  }, [closeDrawer, openDrawer])

  // The dashboard header's menu button toggles the same drawer/sidebar.
  useEffect(() => {
    window.addEventListener('horemow:menu', toggle)
    return () => window.removeEventListener('horemow:menu', toggle)
  }, [toggle])

  // Crossing the breakpoint resets to that layout's default: drawer
  // closed (bottom nav) below it, sidebar open above it.
  useEffect(() => {
    const query = window.matchMedia(`(max-width: ${DRAWER_MAX_WIDTH}px)`)
    const onChange = (event) => {
      pushedRef.current = false
      setCollapsed(event.matches)
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const drawerOpen = !collapsed && isDrawerWidth()

  // While the drawer is open it owns the screen: backdrop covers the
  // bottom nav + mic, Escape and Back close it, background can't scroll.
  useEffect(() => {
    if (!drawerOpen) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeDrawer()
    }
    const onPopState = () => {
      pushedRef.current = false
      setCollapsed(true)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('popstate', onPopState)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('popstate', onPopState)
    }
  }, [closeDrawer, drawerOpen])

  return (
    <div className={`app${collapsed ? ' collapsed' : ''}${drawerOpen ? ' drawer-open' : ''}`}>
      <Sidebar
        collapsed={collapsed}
        onToggle={toggle}
        onNavigate={() => closeDrawer({ navigate: true })}
      />
      {drawerOpen && (
        <div
          className="side-backdrop"
          role="button"
          aria-label="Close menu"
          onClick={() => closeDrawer()}
        />
      )}
      <div className="app-content">
        {!bare && (
          <header className="app-header">
            <button
              type="button"
              className="app-header-menu"
              aria-label={collapsed ? 'Open menu' : 'Close menu'}
              aria-expanded={!collapsed}
              onClick={toggle}
            >
              <Icon name="menu" />
            </button>
            {title && (
              <div className="app-header-title">
                <h1>{title}</h1>
                {subtitle && <p title={typeof subtitle === 'string' ? subtitle : undefined}>{subtitle}</p>}
              </div>
            )}
            <div className="app-header-actions">
              {headerActions}
              <PageActions />
            </div>
          </header>
        )}
        {children}
      </div>
      {!hideBottomNav && <BottomNav />}
      <VoiceAssistant />
    </div>
  )
}
