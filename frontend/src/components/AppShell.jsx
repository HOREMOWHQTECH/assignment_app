import { useEffect, useState } from 'react'
import Sidebar from './Sidebar.jsx'
import BottomNav from './BottomNav.jsx'
import VoiceAssistant from './VoiceAssistant.jsx'
import Icon from './Icon.jsx'
import PageActions from './PageActions.jsx'

export default function AppShell({ children, bare = false, title = '', subtitle = '', headerActions = null }) {
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= 900,
  )

  // The dashboard header's menu button toggles the same drawer/sidebar.
  useEffect(() => {
    const toggle = () => setCollapsed((c) => !c)
    window.addEventListener('horemow:menu', toggle)
    return () => window.removeEventListener('horemow:menu', toggle)
  }, [])

  return (
    <div className={`app${collapsed ? ' collapsed' : ''}`}>
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      {!collapsed && <div className="side-backdrop" onClick={() => setCollapsed(true)} />}
      <div className="app-content">
        {!bare && (
          <header className="app-header">
            <button
              type="button"
              className="app-header-menu"
              aria-label={collapsed ? 'Open menu' : 'Close menu'}
              aria-expanded={!collapsed}
              onClick={() => setCollapsed((c) => !c)}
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
      <BottomNav />
      <VoiceAssistant />
    </div>
  )
}
