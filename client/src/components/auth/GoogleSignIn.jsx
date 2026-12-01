import { useContext, useState } from 'react'
import { GoogleOAuthProvider, GoogleLogin } from '@react-oauth/google'
import { AuthContext } from '../../context/AuthContext'

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID

export const googleEnabled = Boolean(CLIENT_ID)

/**
 * "Continue with Google" + the "or" divider. Renders nothing when
 * VITE_GOOGLE_CLIENT_ID isn't set, so a dev setup without Google still works.
 *
 * Google Identity Services hands back an ID token (`credential`); it goes to
 * the server untouched, and the server verifies it and decides who the user
 * is. Nothing about the user is taken from the browser.
 */
export default function GoogleSignIn({ text = 'continue_with', onSignedIn }) {
  const { loginWithGoogle } = useContext(AuthContext)
  const [error, setError] = useState('')

  if (!googleEnabled) return null

  return (
    <div className="auth-google">
      <GoogleOAuthProvider clientId={CLIENT_ID}>
        <div className="auth-google__button">
          <GoogleLogin
            text={text}
            width="360"
            shape="rectangular"
            onSuccess={async ({ credential }) => {
              setError('')
              try {
                await loginWithGoogle(credential)
                onSignedIn?.()
              } catch (err) {
                setError(err.response?.data?.error || 'Google sign-in failed')
              }
            }}
            onError={() => setError('Google sign-in was cancelled or failed')}
          />
        </div>
      </GoogleOAuthProvider>
      {error && <p className="ds-field__error" role="alert">{error}</p>}
      <div className="auth-divider" role="separator"><span>or</span></div>
    </div>
  )
}
