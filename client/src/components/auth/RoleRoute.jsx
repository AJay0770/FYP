import { useContext } from 'react'
import { AuthContext } from '../../context/AuthContext'
import { Button, EmptyState } from '../ui'

export function NotAuthorized({ onBack }) {
  return (
    <div className="not-authorized">
      <EmptyState
        icon="lock"
        title="Not authorized"
        message="You don't have permission to view this page."
        action={onBack && <Button icon="arrow-left" onClick={onBack}>Back to dashboard</Button>}
      />
    </div>
  )
}

/**
 * Renders `children` only for the listed roles; everyone else gets the
 * "Not authorized" page. This hides UI only - the server re-checks every
 * request, so the guard is a convenience, not the security boundary.
 */
export default function RoleRoute({ allowedRoles, onBack, children }) {
  const { user } = useContext(AuthContext)
  if (!user || !allowedRoles.includes(user.role)) return <NotAuthorized onBack={onBack} />
  return children
}
