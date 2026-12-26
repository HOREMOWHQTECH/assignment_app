import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, clearToken, getToken, replayOfflineQueue, setToken as storeToken } from '../api/client.js'
import { clearAccountStorage } from '../lib/sessionCleanup.js'

const AuthContext = createContext(null)
let meRequest = null
let meRequestToken = null

// React StrictMode re-runs mount effects in development. Share an in-flight
// session check for the same token so a refresh only makes one /auth/me call.
function fetchCurrentUser(token) {
  if (meRequest && meRequestToken === token) return meRequest

  const request = api('/auth/me')
  meRequest = request
  meRequestToken = token
  request.then(
    () => {
      if (meRequest === request) {
        meRequest = null
        meRequestToken = null
      }
    },
    () => {
      if (meRequest === request) {
        meRequest = null
        meRequestToken = null
      }
    },
  )
  return request
}

export function AuthProvider({ children }) {
  const queryClient = useQueryClient()
  const [token, setTokenState] = useState(() => getToken())
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(getToken()))

  useEffect(() => {
    if (!token) return undefined
    const replay = () => { replayOfflineQueue().then(() => queryClient.invalidateQueries()).catch(() => {}) }
    replay()
    window.addEventListener('online', replay)
    return () => window.removeEventListener('online', replay)
  }, [token, queryClient])

  useEffect(() => {
    if (!token) {
      setLoading(false)
      return undefined
    }
    let active = true
    fetchCurrentUser(token)
      .then((data) => { if (active) setUser(data.user) })
      .catch(() => {
        if (!active || getToken() !== token) return
        clearToken()
        setTokenState(null)
        setUser(null)
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [token])

  const persist = useCallback((data) => {
    storeToken(data.token)
    setTokenState(data.token)
    setUser(data.user)
    queryClient.clear()
    return data.user
  }, [queryClient])

  const login = useCallback(async (email, password) => {
    return persist(await api('/auth/login', { method: 'POST', body: { email, password } }))
  }, [persist])

  const register = useCallback(async (payload) => {
    return persist(await api('/auth/register', { method: 'POST', body: payload }))
  }, [persist])

  const google = useCallback(async (credential) => {
    return persist(await api('/auth/google', { method: 'POST', body: { credential } }))
  }, [persist])

  const logout = useCallback(async () => {
    try {
      // Unregister this device's web push while still authenticated.
      const { unsubscribeWebPush } = await import('../lib/webPush.js')
      await unsubscribeWebPush().catch(() => {})
    } catch { /* push not configured */ }
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      // Clear locally even if the session has already expired.
    }
    // Drop service-worker caches so no prior account shell/data lingers.
    try {
      if ('caches' in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((key) => caches.delete(key)))
      }
      navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_CACHES' })
    } catch { /* ignore */ }
    clearToken()
    // Session + account cache on this device: offline queue, saved
    // reading positions/highlights and any other account keys. Device
    // preferences (theme, reader font) are kept — see sessionCleanup.
    clearAccountStorage(window.localStorage)
    clearAccountStorage(window.sessionStorage)
    setTokenState(null)
    setUser(null)
    queryClient.clear()
  }, [queryClient])

  const updateProfile = useCallback(async (patch) => {
    const data = await api('/auth/me', { method: 'PATCH', body: patch })
    if (data.token) { storeToken(data.token); setTokenState(data.token) }
    setUser(data.user)
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    return data.user
  }, [queryClient])

  const changePassword = useCallback(async (payload) => {
    const data = await api('/auth/password', { method: 'PATCH', body: payload })
    if (data.token) { storeToken(data.token); setTokenState(data.token) }
    if (data.user) setUser(data.user)
    return data
  }, [])

  const refreshUser = useCallback(async () => {
    const data = await api('/auth/me')
    setUser(data.user)
    return data.user
  }, [])

  const value = useMemo(() => ({
    user,
    token,
    loading,
    isAuthenticated: Boolean(user),
    login,
    register,
    google,
    logout,
    updateProfile,
    changePassword,
    refreshUser,
  }), [user, token, loading, login, register, google, logout, updateProfile, changePassword, refreshUser])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
