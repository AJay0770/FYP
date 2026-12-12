import { useEffect, useState } from 'react'
import api from '../../api/axios'
import { Button } from '../ui'

const COOLDOWN_S = 60

/**
 * "Resend verification email" with a 60s cooldown (the server also limits
 * this per address). The server answers the same whether or not the address
 * exists, so the message here never confirms that either.
 */
export default function ResendVerification({ email, startCoolingDown = false, variant = 'secondary' }) {
  const [remaining, setRemaining] = useState(startCoolingDown ? COOLDOWN_S : 0)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (remaining <= 0) return undefined
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000)
    return () => clearTimeout(t)
  }, [remaining])

  const resend = async () => {
    setSending(true)
    setError('')
    setMessage('')
    try {
      const res = await api.post('/auth/resend-verification', { email })
      setMessage(res.data.message)
      setRemaining(COOLDOWN_S)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not send the email. Try again shortly.')
      if (err.response?.status === 429) setRemaining(COOLDOWN_S)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="auth-resend">
      <Button variant={variant} icon="mail" fullWidth loading={sending} disabled={!email || remaining > 0} onClick={resend}>
        {remaining > 0 ? `Resend verification email (${remaining}s)` : 'Resend verification email'}
      </Button>
      {message && <p className="ds-field__hint" role="status">{message}</p>}
      {error && <p className="ds-field__error" role="alert">{error}</p>}
    </div>
  )
}
