import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AuthShell } from '../components/AuthShell.jsx'
import { api, errorMessage } from '../api/client.js'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!email.trim()) return setError('Enter the email address you signed up with.')
    setError('')
    setLoading(true)
    try {
      const res = await api('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } })
      setMessage(res.message || 'If that email is registered, a reset link has been sent.')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Forgot your password?"
      subtitle="Enter the email on your account and we'll send you a link to choose a new password."
      footer={<p className="auth-foot">Remembered it? <Link to="/login">Back to sign in</Link></p>}
    >
      <form onSubmit={submit} noValidate>
        {error && <div className="auth-err">{error}</div>}
        {message && <div className="auth-err" style={{ color: 'var(--accent)', borderColor: 'rgba(16,185,129,.25)', background: 'rgba(16,185,129,.08)' }}>{message}</div>}
        {!message && (
          <>
            <div className="field">
              <label htmlFor="forgot-email">Email</label>
              <input id="forgot-email" className="input" type="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
            </div>
            <motion.button className="btn pri" type="submit" style={{ width: '100%', justifyContent: 'center', height: 46, borderRadius: 12, fontSize: 15 }} disabled={loading} whileTap={{ scale: 0.98 }}>
              {loading ? 'Sending…' : 'Send reset link'}
            </motion.button>
          </>
        )}
        {message && <Link className="btn pri" to="/login" style={{ width: '100%', justifyContent: 'center', height: 46, borderRadius: 12, fontSize: 15, display: 'inline-flex', alignItems: 'center' }}>Back to sign in</Link>}
      </form>
    </AuthShell>
  )
}
