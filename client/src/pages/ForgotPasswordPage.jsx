import { useState } from 'react'
import api from '../api/axios'
import { Button, Card, Icon, Input } from '../components/ui'
import { emailProblem } from '../utils/password'
import { Link } from '../router'

/**
 * Step 1 of password recovery: ask for the email and send a reset link.
 * The server answers the same way whether or not the address has an account,
 * so this page can't be used to find out who is registered.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [touched, setTouched] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState('')

  const problem = touched ? emailProblem(email) : ''

  const submit = async (e) => {
    e.preventDefault()
    setTouched(true)
    if (emailProblem(email)) return
    setSending(true)
    setError('')
    try {
      const res = await api.post('/auth/forgot-password', { email: email.trim() })
      setSent(res.data.message)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not send the reset link. Try again in a minute.')
    } finally {
      setSending(false)
    }
  }

  if (sent) {
    return (
      <Card title="Check your email">
        <div className="auth-notice auth-notice--success">
          <span className="auth-notice__icon" aria-hidden="true"><Icon name="mail" size={22} /></span>
          <p role="status">{sent}</p>
        </div>
        <p className="auth-switch">Didn't get it? Check spam, or <button type="button" className="auth-link-btn" onClick={() => setSent('')}>try again</button>.</p>
        <p className="auth-switch"><Link to="/login">Back to log in</Link></p>
      </Card>
    )
  }

  return (
    <Card title="Forgot your password?" subtitle="Enter your email and we'll send you a link to choose a new one.">
      <form onSubmit={submit} noValidate>
        {error && <p className="ds-field__error" role="alert">{error}</p>}
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => setTouched(true)}
          error={problem}
          required
        />
        <Button type="submit" fullWidth loading={sending} disabled={!email}>Send reset link</Button>
      </form>
      <p className="auth-switch">Remembered it? <Link to="/login">Back to log in</Link></p>
    </Card>
  )
}
