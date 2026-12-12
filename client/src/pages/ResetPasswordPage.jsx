import { useState } from 'react'
import api from '../api/axios'
import { Button, Card, Icon, PasswordInput } from '../components/ui'
import { PASSWORD_HINT, confirmProblem, isPasswordValid, passwordProblem } from '../utils/password'
import { Link, navigate } from '../router'

/** Step 2 of password recovery: the emailed /reset-password?token=... link. */
export default function ResetPasswordPage({ token }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(token ? '' : 'This link is missing its reset token. Request a new one.')
  const [expired, setExpired] = useState(false)
  const [done, setDone] = useState(null)

  const canSubmit = token && isPasswordValid(password) && confirm === password && !saving

  const submit = async (e) => {
    e.preventDefault()
    if (password !== confirm) return setError('Passwords do not match')
    setSaving(true)
    setError('')
    try {
      const res = await api.post('/auth/reset-password', { token, password, confirmPassword: confirm })
      setDone(res.data)
    } catch (err) {
      const data = err.response?.data
      setExpired(data?.code === 'TOKEN_EXPIRED' || data?.code === 'TOKEN_INVALID')
      setError(data?.error || 'Could not reset your password')
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <Card title="Password updated">
        <div className="auth-notice auth-notice--success">
          <span className="auth-notice__icon" aria-hidden="true"><Icon name="circle-check" size={22} /></span>
          <p role="status">{done.message} For your security, every device has been signed out.</p>
        </div>
        <Button fullWidth icon="arrow-right" onClick={() => navigate('/login')}>Go to log in</Button>
      </Card>
    )
  }

  return (
    <Card title="Choose a new password" subtitle="Pick something you haven't used here before.">
      <form onSubmit={submit} noValidate>
        {error && <p className="ds-field__error" role="alert">{error}</p>}
        {(expired || !token) && <p className="auth-switch"><Link to="/forgot-password">Request a new reset link</Link></p>}
        <PasswordInput
          label="New password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={PASSWORD_HINT}
          error={passwordProblem(password)}
          required
          disabled={!token}
        />
        <PasswordInput
          label="Confirm new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={confirmProblem(password, confirm)}
          required
          disabled={!token}
        />
        <Button type="submit" fullWidth loading={saving} disabled={!canSubmit}>Update password</Button>
      </form>
    </Card>
  )
}
