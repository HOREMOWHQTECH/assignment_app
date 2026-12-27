import { Component, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom'
import { useAuth } from './auth/AuthContext.jsx'
import Dashboard from './pages/Dashboard.jsx'
import BibleStudy from './pages/BibleStudy.jsx'
import Books from './pages/Books.jsx'
import BookReader from './pages/BookReader.jsx'
import Commentaries from './pages/Commentaries.jsx'
import CommentaryReader from './pages/CommentaryReader.jsx'
import Messages from './pages/Messages.jsx'
import SoulWinning from './pages/SoulWinning.jsx'
import PrayerFasting from './pages/PrayerFasting.jsx'
import Challenges from './pages/Challenges.jsx'
import Reports from './pages/Reports.jsx'
import Settings from './pages/Settings.jsx'
import Admin from './pages/Admin.jsx'
import Overseer from './pages/Overseer.jsx'
import Login from './pages/Login.jsx'
import Register from './pages/Register.jsx'
import ForgotPassword from './pages/ForgotPassword.jsx'
import ResetPassword from './pages/ResetPassword.jsx'
import CompleteProfile from './pages/CompleteProfile.jsx'
import InstallPrompt from './components/InstallPrompt.jsx'

function isProfileComplete(user) {
  if (!user) return false
  return Boolean(user.hasPassword && user.country && user.state && user.chapter && user.zone && user.gender && user.name)
}

function Loading() {
  return (
    <main className="session-loading" role="status" aria-live="polite" aria-busy="true">
      <section className="session-loading-card" aria-label="Restoring your session">
        <div className="session-loading-brand">
          <div className="logo" role="img" aria-label="HOREMOW logo" />
          <div>
            <strong>HOREMOW</strong>
            <span>Preparing your workspace</span>
          </div>
        </div>

        <div className="session-loading-status">
          <span className="session-spinner" aria-hidden="true" />
          <p>Restoring your session…</p>
        </div>

        <div className="session-loading-skeleton" aria-hidden="true">
          <div className="session-skeleton-heading" />
          <div className="session-skeleton-line wide" />
          <div className="session-skeleton-line" />
          <div className="session-skeleton-cards">
            <div />
            <div />
            <div />
          </div>
        </div>
      </section>
    </main>
  )
}

function GuestOnly({ children }) {
  const { isAuthenticated, loading, user } = useAuth()
  if (loading) return <Loading />
  if (isAuthenticated) return <Navigate to={isProfileComplete(user) ? '/' : '/complete-profile'} replace />
  return children
}

function RequireAuth({ children, adminOnly = false, overseerOnly = false }) {
  const { isAuthenticated, loading, user } = useAuth()
  if (loading) return <Loading />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (!isProfileComplete(user)) return <Navigate to="/complete-profile" replace />
  if (adminOnly && user?.role !== 'admin') return <Navigate to="/" replace />
  if (overseerOnly && user?.role !== 'overseer' && user?.role !== 'admin') return <Navigate to="/" replace />
  return children
}

function RequireIncompleteProfile({ children }) {
  const { isAuthenticated, loading, user } = useAuth()
  if (loading) return <Loading />
  if (!isAuthenticated) return <Navigate to="/login" replace />
  if (isProfileComplete(user)) return <Navigate to="/" replace />
  return children
}

// Leaving the reader (or any page) must never land on a blank screen:
// the reader leaves the window scrolled far down / body locked, and the
// previous page is shorter while it reloads, so the retained scroll
// position shows empty white until a manual reload. Reset scroll on
// forward navigation; on Back restore the saved position once content
// has height again.
function ScrollManager() {
  const location = useLocation()
  const navType = useNavigationType()
  useEffect(() => {
    document.body.style.overflow = ''
    const key = `scroll:${location.pathname}`
    if (navType === 'POP') {
      const saved = Number(sessionStorage.getItem(key) || 0)
      const restore = () => window.scrollTo(0, Math.min(saved, Math.max(0, document.documentElement.scrollHeight - window.innerHeight)))
      restore()
      const raf = requestAnimationFrame(restore)
      const t = setTimeout(restore, 350)
      return () => { cancelAnimationFrame(raf); clearTimeout(t) }
    }
    window.scrollTo(0, 0)
    return undefined
  }, [location.pathname, navType])
  useEffect(() => {
    const key = `scroll:${location.pathname}`
    const save = () => { try { sessionStorage.setItem(key, String(window.scrollY)) } catch {} }
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [location.pathname])
  return null
}

// A render crash on one page must never leave a blank screen with no
// way back (Admin portal did exactly that). Show a clean fallback
// with Back / Reload; keyed by pathname so navigating resets it.
class PageErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { failed: false }
  }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="ui-page">
        <section className="ui-card">
          <p className="ui-note">Something went wrong loading this page.</p>
          <div style={{ display: 'flex', gap: 10, padding: '0 14px 18px', flexWrap: 'wrap' }}>
            <button className="btn pri" type="button" onClick={() => window.history.back()}>
              Go back
            </button>
            <button className="btn out" type="button" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
        </section>
      </main>
    )
  }
}

function BoundaryByRoute({ children }) {
  const location = useLocation()
  return <PageErrorBoundary key={location.pathname}>{children}</PageErrorBoundary>
}

export default function App() {
  return (
    <>
    <ScrollManager />
    <InstallPrompt />
    <BoundaryByRoute>
    <Routes>
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/register" element={<GuestOnly><Register /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
      <Route path="/reset-password" element={<GuestOnly><ResetPassword /></GuestOnly>} />
      <Route path="/complete-profile" element={<RequireIncompleteProfile><CompleteProfile /></RequireIncompleteProfile>} />

      <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/bible-study" element={<RequireAuth><BibleStudy /></RequireAuth>} />
      <Route path="/books" element={<RequireAuth><Books /></RequireAuth>} />
      <Route path="/books/:bookId" element={<RequireAuth><BookReader /></RequireAuth>} />
      <Route path="/reader" element={<RequireAuth><Navigate to="/books" replace /></RequireAuth>} />
      <Route path="/commentaries" element={<RequireAuth><Commentaries /></RequireAuth>} />
      <Route path="/commentaries/:commentaryId" element={<RequireAuth><CommentaryReader /></RequireAuth>} />
      <Route path="/messages" element={<RequireAuth><Messages /></RequireAuth>} />
      <Route path="/soul-winning" element={<RequireAuth><SoulWinning /></RequireAuth>} />
      <Route path="/prayer-fasting" element={<RequireAuth><PrayerFasting /></RequireAuth>} />
      <Route path="/challenges" element={<RequireAuth><Challenges /></RequireAuth>} />
      <Route path="/reports" element={<RequireAuth><Reports /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
      <Route path="/admin" element={<RequireAuth adminOnly><Admin /></RequireAuth>} />
      <Route path="/overseer" element={<RequireAuth overseerOnly><Overseer /></RequireAuth>} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </BoundaryByRoute>
    </>
  )
}
