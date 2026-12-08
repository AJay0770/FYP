import { useState, useContext } from 'react'
import { AuthContext } from '../context/AuthContext'
import { Button, Card, Icon, Input, PasswordInput } from '../components/ui'
import GoogleSignIn from '../components/auth/GoogleSignIn'
import ResendVerification from '../components/auth/ResendVerification'
import { PASSWORD_HINT, confirmProblem, emailProblem, isPasswordValid, passwordProblem } from '../utils/password'
import { Link } from '../router'

/**
 * Shown after sign-up: the account exists but can't log in until verified.
 * Only claims an email was sent when the server says it actually was.
 */
function CheckEmail({ email, sent, message, onBack }) {
  return (
    <Card title={sent ? 'Check your email' : 'Account created'}>
      <div className="auth-notice">
        <span className="auth-notice__icon" aria-hidden="true"><Icon name={sent ? 'mail' : 'triangle-alert'} size={22} /></span>
        {sent ? (
          <p>
            We sent a verification link to <strong>{email}</strong>. Open it to activate your account, then log in.
            The link expires in 24 hours.
          </p>
        ) : (
          <p role="alert">{message || `We couldn't send the verification email to ${email}.`}</p>
        )}
      </div>
      <ResendVerification email={email} startCoolingDown={sent} />
      <p className="auth-switch">
        Wrong address? <button type="button" className="auth-link-button" onClick={onBack}>Start again</button>
        {' · '}<Link to="/login">Back to log in</Link>
      </p>
    </Card>
  )
}

export default function RegisterPage({ onSignedIn }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [outcome, setOutcome] = useState({ sent: true, message: '' })
  const { register, loading } = useContext(AuthContext)

  const context = { name, email }
  const mismatch = confirmProblem(password, confirm)
  const nameError = name.trim().length > 120 ? 'Use 120 characters or fewer' : ''
  const emailError = emailProblem(email)
  const canSubmit = name.trim() && !nameError && email.trim() && !emailError && isPasswordValid(password, context) && confirm === password && !loading

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    // The button is disabled too; this guards Enter-key submits.
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    if (!canSubmit) {
      setError(nameError || emailError || passwordProblem(password, context) || 'Fill in every field')
      return
    }
    try {
      const res = await register(name.trim(), email.trim(), password, confirm)
      setOutcome({ sent: res.emailSent !== false, message: res.message })
      setSentTo(res.email || email)
      setPassword('')
      setConfirm('')
    } catch (err) {
      setError(err.response?.data?.error || 'Registration failed')
    }
  }

  if (sentTo) return <CheckEmail email={sentTo} sent={outcome.sent} message={outcome.message} onBack={() => setSentTo('')} />

  // ▼ EDIT: the "Create an account" card: title, subtitle, fields and button text below
  return (
    <Card title="Create an account" subtitle="For clients following their projects. Engineers are invited by an admin.">
      <GoogleSignIn text="signup_with" onSignedIn={onSignedIn} />
      <form onSubmit={handleSubmit} noValidate>
        {error && <p className="ds-field__error" role="alert">{error}</p>}
        <Input
          label="Full name"
          autoComplete="name"
          placeholder="Jane Doe"
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
          maxLength={120}
          required
        />
        <Input
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={emailError}
          maxLength={254}
          required
        />
        <PasswordInput
          label="Password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={PASSWORD_HINT}
          error={passwordProblem(password, context)}
          required
        />
        <PasswordInput
          label="Confirm password"
          autoComplete="new-password"
          placeholder="••••••••"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={mismatch}
          required
        />
        <Button type="submit" variant="secondary" disabled={!canSubmit} fullWidth>
          {loading ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
      <p className="auth-switch">Already have an account? <Link to="/login">Log in</Link></p>
    </Card>
  )
}
