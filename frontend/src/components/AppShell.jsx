import { useEffect, useState } from 'react'
import Sidebar from './Sidebar.jsx'
import BottomNav from './BottomNav.jsx'
import VoiceAssistant from './VoiceAssistant.jsx'
import Icon from './Icon.jsx'
import PageActions from './PageActions.jsx'

export default function AppShell({ children, bare = false }) {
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
      {!bare && (
        <button
          className="menu-fab"
          type="button"
          aria-label="Open menu"
          onClick={() => setCollapsed((c) => !c)}
        >
          <Icon name="menu" />
        </button>
      )}
      {!collapsed && <div className="side-backdrop" onClick={() => setCollapsed(true)} />}
      <div className="app-content">
        {!bare && (
          <header className="app-topbar">
            <PageActions />
          </header>
        )}
        {children}
      </div>
      <BottomNav />
      <VoiceAssistant />
    </div>
  )
}
