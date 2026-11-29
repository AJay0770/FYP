import { Icon } from '../ui'
import ProjectSwitcher from './ProjectSwitcher'
import ProjectSearch from './ProjectSearch'
import NotificationsMenu from './NotificationsMenu'
import UserMenu from './UserMenu'

/** crumbs: [{ label, onClick? }] - the last one is the current page. */
function Breadcrumbs({ crumbs }) {
  if (!crumbs?.length) return null
  return (
    <nav className="topbar-crumbs" aria-label="Breadcrumb">
      <ol>
        {crumbs.map((c, i) => {
          const last = i === crumbs.length - 1
          return (
            <li key={`${c.label}-${i}`}>
              {i > 0 && <Icon name="chevron-right" size={14} className="topbar-crumbs__sep" />}
              {!last && c.onClick ? (
                <button type="button" onClick={c.onClick}>{c.label}</button>
              ) : (
                <span aria-current={last ? 'page' : undefined}>{c.label}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function ApiStatus({ status }) {
  const label = status === 'connected' ? 'API connected' : status === 'checking' ? 'Checking API…' : 'API disconnected'
  return (
    <span className={`api-status api-status--${status}`} role="status" title={label}>
      <span className="api-status__dot" aria-hidden="true" />
      <span className="api-status__label">{label}</span>
    </span>
  )
}

export default function TopBar({
  user, apiStatus, crumbs, projectList, currentProject,
  onOpenNav, navOpen, onOpenProject, onAllProjects, onOpenAlerts, onLogout,
}) {
  return (
    <header className="topbar">
      <button
        type="button"
        className="topbar-icon-btn topbar__menu"
        onClick={onOpenNav}
        aria-label="Open navigation"
        aria-expanded={navOpen}
        aria-controls="app-sidebar"
      >
        <Icon name="menu" size={20} />
      </button>

      <ProjectSwitcher
        projects={projectList.projects}
        loading={projectList.loading}
        error={projectList.error}
        currentProject={currentProject}
        onOpenProject={onOpenProject}
        onAllProjects={onAllProjects}
        onRefresh={projectList.refresh}
      />

      <Breadcrumbs crumbs={crumbs} />

      <div className="topbar__actions">
        <ProjectSearch
          projects={projectList.projects}
          loading={projectList.loading}
          onOpenProject={onOpenProject}
          onRefresh={projectList.refresh}
        />
        <ApiStatus status={apiStatus} />
        <NotificationsMenu
          projectId={currentProject?.id || null}
          projectName={currentProject?.name}
          onOpenAlerts={onOpenAlerts}
        />
        <UserMenu user={user} onLogout={onLogout} />
      </div>
    </header>
  )
}
