import { createContext, useState, useCallback, useEffect } from 'react'
import api, { setAuthToken, setSessionHandlers } from '../api/axios'

export const AuthContext = createContext()

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setToken] = useState(null)
  const [loading, setLoading] = useState(false)
  // True until the first silent refresh settles, so a reload doesn't flash the
  // logged-out screen for someone who still has a valid refresh cookie.
  const [initializing, setInitializing] = useState(true)
  // Why the user was signed out without asking (expired/revoked session,
  // deactivated account) - shown on the login screen, then cleared.
  const [sessionNotice, setSessionNotice] = useState('')

  const applySession = useCallback((data) => {
    setToken(data.accessToken)
    setUser(data.user)
    setAuthToken(data.accessToken)
  }, [])

  // The API layer refreshes an expired access token on its own; when even the
  // refresh fails, the session is over: clear it and explain why.
  useEffect(() => {
    setSessionHandlers({
      refreshed: (data) => { setToken(data.accessToken); if (data.user) setUser(data.user) },
      expired: (message) => {
        setToken(null)
        setUser(null)
        setAuthToken(null)
        setSessionNotice(message || 'Your session has ended. Please log in again.')
      },
    })
    return () => setSessionHandlers({})
  }, [])

  // The access token lives in memory only (no localStorage), so a reload
  // starts signed out. The httpOnly refresh cookie restores the session.
  useEffect(() => {
    let cancelled = false
    api.post('/auth/refresh')
      .then((res) => { if (!cancelled && res.data?.user) applySession(res.data) })
      .catch(() => {})
      .finally(() => { if (!cancelled) setInitializing(false) })
    return () => { cancelled = true }
  }, [applySession])

  const register = useCallback(async (name, email, password, confirmPassword) => {
    setLoading(true)
    try {
      const res = await api.post('/auth/register', { name, email, password, confirmPassword })
      return res.data
    } finally {
      setLoading(false)
    }
  }, [])

  const login = useCallback(async (email, password) => {
    setLoading(true)
    try {
      const res = await api.post('/auth/login', { email, password })
      setSessionNotice('')
      applySession(res.data)
      return res.data
    } finally {
      setLoading(false)
    }
  }, [applySession])

  // `credential` is the Google ID token; the server verifies it.
  const loginWithGoogle = useCallback(async (credential) => {
    setLoading(true)
    try {
      const res = await api.post('/auth/google', { credential })
      applySession(res.data)
      return res.data
    } finally {
      setLoading(false)
    }
  }, [applySession])

  const logout = useCallback(async () => {
    setLoading(true)
    try {
      await api.post('/auth/logout')
    } finally {
      setToken(null)
      setUser(null)
      setAuthToken(null)
      setLoading(false)
    }
  }, [])

  return (
    <AuthContext.Provider value={{ user, token, login, loginWithGoogle, register, logout, applySession, loading, initializing, sessionNotice, clearSessionNotice: () => setSessionNotice('') }}>
      {children}
    </AuthContext.Provider>
  )
}
