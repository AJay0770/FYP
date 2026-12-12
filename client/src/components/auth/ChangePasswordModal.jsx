import { useContext, useState } from 'react'
import api from '../../api/axios'
import { AuthContext } from '../../context/AuthContext'
import { Button, Icon, Modal, PasswordInput } from '../ui'
import { PASSWORD_HINT, confirmProblem, isPasswordValid, passwordProblem } from '../../utils/password'

/**
 * Change password while signed in. The server signs out every other session
 * and returns a fresh one for this device, which is applied here so the user
 * stays signed in.
 */
export default function ChangePasswordModal({ open, onClose }) {
  const { user, applySession } = useContext(AuthContext)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const context = { name: user?.name, email: user?.email }
  const canSubmit = current && isPasswordValid(next, context) && confirm === next && !saving

  const close = () => {
    setCurrent(''); setNext(''); setConfirm(''); setError(''); setDone('')
    onClose()
  }

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const res = await api.post('/auth/change-password', { currentPassword: current, newPassword: next, confirmPassword: confirm })
      applySession(res.data)
      setDone(res.data.message)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not change your password')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      title="Change password"
      onClose={close}
      footer={done
        ? <Button onClick={close}>Done</Button>
        : <><Button variant="secondary" onClick={close}>Cancel</Button><Button type="submit" form="change-password-form" loading={saving} disabled={!canSubmit}>Change password</Button></>}
    >
      {done ? (
        <div className="auth-notice auth-notice--success">
          <span className="auth-notice__icon" aria-hidden="true"><Icon name="circle-check" size={22} /></span>
          <p role="status">{done}</p>
        </div>
      ) : (
        <form id="change-password-form" onSubmit={submit} noValidate>
          {error && <p className="ds-field__error" role="alert">{error}</p>}
          <PasswordInput label="Current password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          <PasswordInput label="New password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} hint={PASSWORD_HINT} error={passwordProblem(next, context)} required />
          <PasswordInput label="Confirm new password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={confirmProblem(next, confirm)} required />
          <p className="ds-caption">Changing your password signs out your other devices.</p>
        </form>
      )}
    </Modal>
  )
}
