import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AuthShell } from '../components/AuthShell.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { api, errorMessage } from '../api/client.js'

export default function ResetPassword() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const tokenRef = useRef(searchParams.get('token') || '')
  const token = tokenRef.current
  useEffect(() => {
    // Keep the reset token out of history/logs after first read.
    if (window.location.search.includes('token=')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }, [])
  const [form, setForm] = useState({ password: '', confirm: '' })
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const [loading, setLoading] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    if (!token) return setError('This reset link is incomplete. Request a new one.')
    if (form.password.length < 8) return setError('Password must be at least 8 characters.')
    if (form.password !== form.confirm) return setError('Passwords do not match.')
    setError('')
    setLoading(true)
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, newPassword: form.password } })
      setDone(true)
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Choose a new password"
      subtitle="Pick something you'll remember. You'll use it the next time you sign in by email."
      footer={<p className="auth-foot">Need a new link? <Link to="/forgot-password">Request another</Link></p>}
    >
      <form onSubmit={submit} noValidate>
        {(error || (!token && !done)) && <div className="auth-err">{error || 'This reset link is incomplete. Request a new one.'}</div>}
        {done && <div className="auth-err" style={{ color: 'var(--accent)', borderColor: 'rgba(16,185,129,.25)', background: 'rgba(16,185,129,.08)' }}>Your password has been changed. You can sign in now.</div>}
        {done ? (
          <motion.button className="btn pri" type="button" onClick={() => navigate('/login')} style={{ width: '100%', justifyContent: 'center', height: 46, borderRadius: 12, fontSize: 15 }} whileTap={{ scale: 0.98 }}>
            Back to sign in
          </motion.button>
        ) : (
          <>
            <div className="field">
              <label htmlFor="reset-password">New password</label>
              <PasswordInput id="reset-password" className="input" placeholder="At least 8 characters" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} autoComplete="new-password" />
            </div>
            <div className="field">
              <label htmlFor="reset-confirm">Confirm password</label>
              <PasswordInput id="reset-confirm" className="input" placeholder="Repeat new password" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))} autoComplete="new-password" />
            </div>
            <motion.button className="btn pri" type="submit" style={{ width: '100%', justifyContent: 'center', height: 46, borderRadius: 12, fontSize: 15 }} disabled={loading || !token} whileTap={{ scale: 0.98 }}>
              {loading ? 'Saving…' : 'Save new password'}
            </motion.button>
          </>
        )}
      </form>
    </AuthShell>
  )
}
