import { useEffect, useRef, useState } from 'react'
import api from '../api/axios'
import { Button, Card, Icon, Input, Spinner } from '../components/ui'
import ResendVerification from '../components/auth/ResendVerification'
import { navigate } from '../router'

/**
 * Landing page for the emailed /verify-email?token=... link. Calls the API
 * exactly once (the token is single-use - a second call would report it as
 * already used, so StrictMode's double effect run is guarded with a ref).
 */
export default function VerifyEmailPage({ token }) {
  const [state, setState] = useState(token ? 'verifying' : 'error') // verifying | success | error
  const [message, setMessage] = useState(token ? '' : 'This link is missing its verification token.')
  const [email, setEmail] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api.post('/auth/verify-email', { token })
      .then((res) => { setState('success'); setMessage(res.data.message) })
      .catch((err) => { setState('error'); setMessage(err.response?.data?.error || 'Verification failed') })
  }, [token])

  if (state === 'verifying') {
    return (
      <Card title="Verifying your email">
        <div className="auth-notice"><Spinner size={22} label="Verifying" /><p>One moment…</p></div>
      </Card>
    )
  }

  if (state === 'success') {
    return (
      <Card title="Email verified">
        <div className="auth-notice auth-notice--success">
          <span className="auth-notice__icon" aria-hidden="true"><Icon name="circle-check" size={22} /></span>
          <p role="status">{message}</p>
        </div>
        <Button fullWidth icon="arrow-right" onClick={() => navigate('/login')}>Go to log in</Button>
      </Card>
    )
  }

  return (
    <Card title="We couldn't verify your email">
      <div className="auth-notice auth-notice--error">
        <span className="auth-notice__icon" aria-hidden="true"><Icon name="triangle-alert" size={22} /></span>
        <p role="alert">{message}</p>
      </div>
      <p className="ds-muted">Enter your email to get a new link.</p>
      <Input label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <ResendVerification email={email.trim()} />
      <Button variant="ghost" fullWidth onClick={() => navigate('/login')}>Back to log in</Button>
    </Card>
  )
}
