import { useState, useContext } from 'react'
import { AuthContext } from '../context/AuthContext'
import { Button, Card, Input, PasswordInput } from '../components/ui'
import GoogleSignIn from '../components/auth/GoogleSignIn'
import ResendVerification from '../components/auth/ResendVerification'
import { Link } from '../router'

export default function LoginPage({ onSignedIn }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  // Set when the server says the email isn't verified yet (403 EMAIL_NOT_VERIFIED).
  const [unverifiedEmail, setUnverifiedEmail] = useState('')
  const { login, loading, sessionNotice } = useContext(AuthContext)

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    setUnverifiedEmail('')
    try {
      await login(email, password)
      onSignedIn?.()
    } catch (err) {
      const data = err.response?.data
      if (data?.code === 'EMAIL_NOT_VERIFIED') setUnverifiedEmail(data.email || email)
      setError(data?.error || 'Login failed')
    }
  }

  // ▼ EDIT: the "Log in" card: title, fields and button text below
  return (
    <Card title="Log in" subtitle="Welcome back to BuildSite 360">
      <GoogleSignIn text="signin_with" onSignedIn={onSignedIn} />
      <form onSubmit={handleSubmit} noValidate>
        {/* Why the previous session ended (expired, revoked or deactivated). */}
        {sessionNotice && !error && <p className="ds-field__error" role="status">{sessionNotice}</p>}
        {error && (
          <p className="ds-field__error" role="alert">{error}</p>
        )}
        {unverifiedEmail && <ResendVerification email={unverifiedEmail} />}
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <PasswordInput
          label="Password"
          autoComplete="current-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <p className="auth-forgot"><Link to="/forgot-password">Forgot password?</Link></p>
        <Button type="submit" disabled={loading || !email || !password} fullWidth>
          {loading ? 'Logging in…' : 'Log in'}
        </Button>
      </form>
      <p className="auth-switch">New to BuildSite 360? <Link to="/register">Create an account</Link></p>
    </Card>
  )
}
