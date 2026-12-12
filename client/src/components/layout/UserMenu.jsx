import { useState } from 'react'
import { Avatar, Badge, Icon, statusVariant } from '../ui'
import ChangePasswordModal from '../auth/ChangePasswordModal'
import usePopover from './usePopover'

/** Signed-in user and Log out (the same logout the header button used). */
export default function UserMenu({ user, onLogout }) {
  const pop = usePopover()
  const [changing, setChanging] = useState(false)
  const display = user.name || user.email

  return (
    <div className="topbar-pop" ref={pop.ref}>
      <button
        type="button"
        className="user-menu__trigger"
        data-popover-trigger
        aria-haspopup="true"
        aria-expanded={pop.open}
        aria-label={`Account: ${display}`}
        onClick={pop.toggle}
      >
        <Avatar name={display} size={32} variant="dark" />
        <span className="user-menu__text">
          <span className="user-menu__name">{display}</span>
          <span className="user-menu__role">{user.role.toLowerCase()}</span>
        </span>
        <Icon name="chevron-down" size={14} className="user-menu__chevron" />
      </button>

      {pop.open && (
        <div className="topbar-menu">
          <div className="user-menu__card">
            <Avatar name={display} size={40} variant="dark" />
            <div className="user-menu__card-text">
              {user.name && <strong>{user.name}</strong>}
              <span className="ds-caption">{user.email}</span>
              <span><Badge variant={statusVariant(user.role)}>{user.role}</Badge></span>
            </div>
          </div>
          <div className="topbar-menu__actions">
            <button
              type="button"
              className="topbar-menu__item"
              onClick={() => {
                pop.close()
                setChanging(true)
              }}
            >
              <Icon name="lock" size={16} />
              <span className="topbar-menu__item-main">Change password</span>
            </button>
            <button
              type="button"
              className="topbar-menu__item"
              onClick={() => {
                pop.close()
                onLogout()
              }}
            >
              <Icon name="log-out" size={16} />
              <span className="topbar-menu__item-main">Log out</span>
            </button>
          </div>
        </div>
      )}
      <ChangePasswordModal open={changing} onClose={() => setChanging(false)} />
    </div>
  )
}
