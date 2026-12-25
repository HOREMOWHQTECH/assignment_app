import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { motion } from 'framer-motion'
import { AuthShell } from '../components/AuthShell.jsx'
import PasswordInput from '../components/PasswordInput.jsx'
import { useAuth } from '../auth/AuthContext.jsx'
import { errorMessage } from '../api/client.js'
import { COUNTRIES, STATES } from '../data/locations.js'

function isProfileComplete(user) {
  if (!user) return false
  return Boolean(user.hasPassword && user.country && user.state && user.chapter && user.zone && user.gender && user.name)
}

export { isProfileComplete }

export default function CompleteProfile() {
  const navigate = useNavigate()
  const { user, updateProfile, changePassword, refreshUser, logout } = useAuth()
  const [form, setForm] = useState({
    name: user?.name || '',
    country: user?.country || '',
    state: user?.state || '',
    chapter: user?.chapter || '',
    zone: user?.zone || '',
    gender: user?.gender || '',
    role: ['admin', 'overseer'].includes(user?.role) ? user.role : (user?.role || 'member'),
    event: user?.event || '',
    newPassword: '',
    confirmPassword: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const states = useMemo(() => STATES[form.country] || [], [form.country])
  const needsPassword = user?.hasPassword === false
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return setError('Name is required.')
    if (!form.country) return setError('Country is required.')
    if (!form.state) return setError('State / region is required.')
    if (!form.chapter.trim()) return setError('Chapter is required.')
    if (!form.zone.trim()) return setError('Zone is required.')
    if (!form.gender) return setError('Please select your gender.')
    if (needsPassword) {
      if (form.newPassword.length < 8) return setError('Password must be at least 8 characters.')
      if (form.newPassword !== form.confirmPassword) return setError('Passwords do not match.')
    }
    setError('')
    setLoading(true)
    try {
      await updateProfile({
        name: form.name.trim(),
        country: form.country,
        state: form.state,
        chapter: form.chapter.trim(),
        zone: form.zone.trim(),
        gender: form.gender,
        role: ['admin', 'overseer'].includes(form.role) ? undefined : form.role,
        event: form.event,
      })
      if (needsPassword) {
        await changePassword({ newPassword: form.newPassword })
        await refreshUser()
      }
      navigate('/')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell
      title="Complete your profile"
      subtitle="Finish setting up your account so your targets and reports are personalized correctly."
      footer={<p className="auth-foot"><button type="button" className="btn ghost sm" onClick={() => logout()}>Sign out</button></p>}
    >
      <form onSubmit={submit} noValidate>
        {error && <div className="auth-err">{error}</div>}
        <div className="field">
          <label htmlFor="cp-name">Full name</label>
          <input id="cp-name" className="input" value={form.name} onChange={update('name')} placeholder="Your full name" />
        </div>
        <div className="field">
          <label htmlFor="cp-country">Country</label>
          <select id="cp-country" className="input" value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value, state: '' }))}>
            <option value="">Select country</option>
            {COUNTRIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="cp-state">State / Region</label>
          {states.length ? (
            <select id="cp-state" className="input" value={form.state} onChange={update('state')}>
              <option value="">Select state / region</option>
              {states.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          ) : (
            <input id="cp-state" className="input" value={form.state} onChange={update('state')} placeholder="Enter state / region" />
          )}
        </div>
        <div className="field">
          <label htmlFor="cp-chapter">Chapter</label>
          <input id="cp-chapter" className="input" value={form.chapter} onChange={update('chapter')} placeholder="Your chapter" />
        </div>
        <div className="field">
          <label htmlFor="cp-zone">Zone</label>
          <input id="cp-zone" className="input" value={form.zone} onChange={update('zone')} placeholder="Your zone" />
        </div>
        <div className="field">
          <label htmlFor="cp-gender">Gender</label>
          <select id="cp-gender" className="input" value={form.gender} onChange={update('gender')}>
            <option value="">Select gender</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="cp-role">Role</label>
          <select id="cp-role" className="input" value={form.role} onChange={update('role')} disabled={['admin', 'overseer'].includes(user?.role)}>
            <option value="member">Member</option>
            <option value="leader">Leader (admin approval)</option>
            {user?.role === 'overseer' && <option value="overseer">Overseer</option>}
            {user?.role === 'admin' && <option value="admin">Admin</option>}
          </select>
          {user?.role === 'overseer' && (
            <p className="sub" style={{ margin: '4px 0 0' }}>
              Your overseer role covers members in your country, state/region and zone. You can update those details, but the role itself is managed by an administrator.
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="cp-event">Primary event</label>
          <select id="cp-event" className="input" value={form.event} onChange={update('event')}>
            <option value="">Select event</option>
            <option value="general">General</option>
            <option value="youth">Youth</option>
            <option value="ministries">Ministers</option>
            {(form.gender === 'female' || user?.gender === 'female' || user?.role === 'admin') && <option value="women">Women</option>}
          </select>
        </div>

        {needsPassword && (
          <>
            <div className="divider">Set a password (for email sign-in)</div>
            <div className="field">
              <label htmlFor="cp-pass">New password</label>
              <PasswordInput id="cp-pass" className="input" value={form.newPassword} onChange={update('newPassword')} placeholder="At least 8 characters" autoComplete="new-password" />
            </div>
            <div className="field">
              <label htmlFor="cp-pass2">Confirm password</label>
              <PasswordInput id="cp-pass2" className="input" value={form.confirmPassword} onChange={update('confirmPassword')} placeholder="Repeat password" autoComplete="new-password" />
            </div>
          </>
        )}

        <motion.button className="btn pri" type="submit" style={{ width: '100%', justifyContent: 'center', height: 46, borderRadius: 12, fontSize: 15 }} disabled={loading} whileTap={{ scale: 0.98 }}>
          {loading ? 'Saving…' : 'Continue'}
        </motion.button>
      </form>
    </AuthShell>
  )
}
