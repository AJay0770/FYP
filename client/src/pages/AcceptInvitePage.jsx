import { useState } from 'react'
import api from '../api/axios'
import { Button, Card, Icon, PasswordInput } from '../components/ui'
import { PASSWORD_HINT, confirmProblem, isPasswordValid, passwordProblem } from '../utils/password'
import { navigate } from '../router'

/** Landing page for an engineer's emailed /accept-invite?token=... link. */
export default function AcceptInvitePage({ token }) {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(token ? '' : 'This link is missing its invitation token.')
  const [done, setDone] = useState(null)

  const canSubmit = token && isPasswordValid(password) && confirm === password && !saving

  const submit = async (e) => {
    e.preventDefault()
    if (password !== confirm) return setError('Passwords do not match')
    setSaving(true)
    setError('')
    try {
      const res = await api.post('/auth/accept-invite', { token, password, confirmPassword: confirm })
      setDone(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not set your password')
    } finally {
      setSaving(false)
    }
  }

  if (done) {
    return (
      <Card title="You're all set">
        <div className="auth-notice auth-notice--success">
          <span className="auth-notice__icon" aria-hidden="true"><Icon name="circle-check" size={22} /></span>
          <p role="status">{done.message} Log in with <strong>{done.email}</strong>.</p>
        </div>
        <Button fullWidth icon="arrow-right" onClick={() => navigate('/login')}>Go to log in</Button>
      </Card>
    )
  }

  return (
    <Card title="Set your password" subtitle="Finish setting up your BuildSite 360 engineer account.">
      <form onSubmit={submit} noValidate>
        {error && <p className="ds-field__error" role="alert">{error}</p>}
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
          label="Confirm password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          error={confirmProblem(password, confirm)}
          required
          disabled={!token}
        />
        <Button type="submit" fullWidth loading={saving} disabled={!canSubmit}>Set password</Button>
      </form>
    </Card>
  )
}
