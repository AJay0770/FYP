import { useContext, useEffect, useState } from 'react'
import api from '../../api/axios'
import { joinProjectRoom } from '../../api/socket'
import { AuthContext } from '../../context/AuthContext'
import { Icon } from '../ui'
import usePopover from './usePopover'
import { whoLabel } from '../../utils/alerts'

const RECENT_LIMIT = 8

const violationLabel = (t) => (t || '').replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())

/**
 * Bell for the open project's safety alerts: the latest few from the existing
 * alerts endpoint, plus any that arrive live over the project's socket room.
 *
 * "New" counts only alerts received live since this project was opened in
 * this tab and is cleared by opening the menu. The server keeps no read/unread
 * state, so nothing here pretends to remember it across reloads or devices.
 */
export default function NotificationsMenu({ projectId, projectName, onOpenAlerts }) {
  const { token } = useContext(AuthContext)
  const pop = usePopover()
  const [alerts, setAlerts] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unread, setUnread] = useState(0)

  const load = async (id) => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${id}/safety-alerts?limit=${RECENT_LIMIT}`)
      setAlerts(res.data.alerts)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load alerts')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setAlerts([])
    setUnread(0)
    if (projectId) load(projectId)
  }, [projectId])

  useEffect(() => {
    if (!token || !projectId) return undefined
    const { socket, stopRejoining } = joinProjectRoom(token, projectId)
    const onAlert = (alert) => {
      // The shared socket can still be in rooms of projects opened earlier.
      if (alert.projectId !== projectId) return
      setAlerts((prev) => [alert, ...prev].slice(0, RECENT_LIMIT))
      setUnread((n) => n + 1)
    }
    socket.on('safety:alert', onAlert)
    return () => {
      stopRejoining()
      socket.off('safety:alert', onAlert)
    }
  }, [projectId, token])

  const toggle = () => {
    if (!pop.open) {
      setUnread(0)
      if (projectId) load(projectId)
    }
    pop.toggle()
  }

  const openAlerts = () => {
    pop.close()
    onOpenAlerts()
  }

  return (
    <div className="topbar-pop" ref={pop.ref}>
      <button
        type="button"
        className="topbar-icon-btn"
        data-popover-trigger
        aria-haspopup="true"
        aria-expanded={pop.open}
        aria-label={unread ? `Safety alerts, ${unread} new` : 'Safety alerts'}
        title="Safety alerts"
        onClick={toggle}
      >
        <Icon name="bell" size={18} />
        {unread > 0 && <span className="topbar-icon-btn__count" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {pop.open && (
        <div className="topbar-menu topbar-menu--wide">
          <div className="topbar-menu__header">
            Safety alerts
            {projectName && <span className="topbar-menu__header-sub">{projectName}</span>}
          </div>

          {!projectId && <p className="topbar-menu__note">Open a project to see its safety alerts here.</p>}

          {projectId && (
            <>
              {error && <p className="topbar-menu__note topbar-menu__note--error" role="alert">{error}</p>}
              {!error && loading && alerts.length === 0 && <p className="topbar-menu__note">Loading alerts…</p>}
              {!error && !loading && alerts.length === 0 && <p className="topbar-menu__note">No safety alerts recorded for this project.</p>}
              {alerts.length > 0 && (
                <ul className="topbar-menu__list">
                  {alerts.map((a) => (
                    <li key={a.id}>
                      <button type="button" className="topbar-menu__item topbar-menu__item--alert" onClick={openAlerts}>
                        <span className="topbar-menu__alert-icon" aria-hidden="true"><Icon name="shield-alert" size={16} /></span>
                        <span className="topbar-menu__item-main">
                          <span className="topbar-menu__item-title">
                            {violationLabel(a.violationType)} · {whoLabel(a)}
                          </span>
                          <span className="topbar-menu__item-sub">
                            {[a.camera?.name, new Date(a.createdAt).toLocaleString()].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="topbar-menu__actions">
                <button type="button" className="topbar-menu__link" onClick={openAlerts}>
                  Open live monitoring <Icon name="chevron-right" size={14} />
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
