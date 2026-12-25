import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthContext.jsx'
import InstallPrompt from './components/InstallPrompt.jsx'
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

export default function App() {
  return (
    <>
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
    <InstallPrompt />
    </>
  )
}
