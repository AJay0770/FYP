import axios from 'axios'

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api',
  withCredentials: true,
  // Without a timeout a hung request leaves a form on "Saving…" forever.
  // Long-running calls (attendance scan, face enrolment) pass their own.
  timeout: 30000,
})

// In-memory token store (no localStorage) — updated by AuthContext
let inMemoryToken = null

export const setAuthToken = (token) => {
  inMemoryToken = token
}

// AuthContext registers these so the interceptor can refresh or end the
// session without importing React state into this module.
let onTokenRefreshed = () => {}
let onSessionExpired = () => {}
export const setSessionHandlers = ({ refreshed, expired }) => {
  onTokenRefreshed = refreshed || (() => {})
  onSessionExpired = expired || (() => {})
}

// Axios interceptor to attach bearer token
api.interceptors.request.use(
  (config) => {
    if (inMemoryToken) {
      config.headers.Authorization = `Bearer ${inMemoryToken}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// One refresh shared by every request that hit a 401 at the same moment.
let refreshing = null
const refreshSession = () => {
  if (!refreshing) {
    refreshing = api.post('/auth/refresh', null, { _skipAuthRetry: true })
      .then((res) => {
        setAuthToken(res.data.accessToken)
        onTokenRefreshed(res.data)
        return res.data.accessToken
      })
      .finally(() => { refreshing = null })
  }
  return refreshing
}

const isAuthEndpoint = (url = '') => /\/auth\/(login|register|refresh|logout|google|verify-email|resend-verification|accept-invite)/.test(url)

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const { config, response } = error

    // No response at all: the server is down, the network dropped, or the
    // request timed out. Give every caller (they all read
    // err.response?.data?.error) a message a person can act on, instead of a
    // generic "failed" or nothing.
    if (!response) {
      const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
      error.response = {
        status: 0,
        data: {
          error: timedOut
            ? 'The server took too long to respond. Please try again.'
            : 'Cannot reach the server. Check your internet connection and try again.',
        },
      }
      return Promise.reject(error)
    }

    // Expired or revoked access token: refresh once from the httpOnly cookie
    // and replay the request. If that fails the session is over - say so once
    // and send the user to log in, rather than every panel showing its own error.
    if (response.status === 401 && config && !config._skipAuthRetry && !config._retried && !isAuthEndpoint(config.url) && inMemoryToken) {
      try {
        const token = await refreshSession()
        config._retried = true
        config.headers.Authorization = `Bearer ${token}`
        return api(config)
      } catch {
        onSessionExpired('Your session has expired. Please log in again.')
      }
    } else if (response.status === 403 && response.data?.code === 'ACCOUNT_DISABLED' && !isAuthEndpoint(config?.url)) {
      onSessionExpired(response.data.error)
    }

    // Server errors come back as a generic { error } already; make sure there
    // is always *some* message (e.g. a proxy's HTML 502 page has none).
    if (response.status >= 500 && !response.data?.error) {
      response.data = { error: 'Something went wrong on the server. Please try again in a moment.' }
    }
    return Promise.reject(error)
  }
)

export default api
