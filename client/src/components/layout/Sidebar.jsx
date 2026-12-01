import { useEffect, useState } from 'react'
import { Badge, Icon, statusVariant } from '../ui'
import { PROJECT_SECTIONS, SECTION_GROUPS, canCreateProject, isAdmin } from './navigation'

const cx = (...parts) => parts.filter(Boolean).join(' ')

function NavItem({ icon, label, active, onClick, collapsed }) {
  return (
    <li>
      <button
        type="button"
        className={cx('nav-item', active && 'nav-item--active')}
        aria-current={active ? 'page' : undefined}
        // In the icon rail the label is visually hidden; title gives sighted
        // mouse users the name, the hidden label keeps it for screen readers.
        title={collapsed ? label : undefined}
        onClick={onClick}
      >
        <Icon name={icon} size={18} />
        <span className="nav-item__label">{label}</span>
      </button>
    </li>
  )
}

function NavHeading({ children }) {
  return <div className="nav-heading">{children}</div>
}

/**
 * Left navigation. Items call `onNavigate` with the same destinations the old
 * header buttons and project tabs used; role gating mirrors the checks those
 * pages already make.
 */
export default function Sidebar({ user, view, section, project, collapsed, onToggleCollapsed, onNavigate, isDrawer }) {
  const [openGroups, setOpenGroups] = useState(() => Object.fromEntries(SECTION_GROUPS.map((g) => [g.id, true])))
  const inProject = view === 'detail'
  const activeGroup = PROJECT_SECTIONS.find((s) => s.id === section)?.group

  // Never leave the active section folded away out of sight.
  useEffect(() => {
    if (inProject && activeGroup) setOpenGroups((g) => (g[activeGroup] ? g : { ...g, [activeGroup]: true }))
  }, [inProject, activeGroup])

  const rail = collapsed && !isDrawer
  const go = (dest) => onNavigate(dest)

  return (
    <div className={cx('sidebar', rail && 'sidebar--rail')}>
      <div className="sidebar__brand">
        <span className="sidebar__logo" aria-hidden="true"><Icon name="hard-hat" size={20} /></span>
        <span className="sidebar__brand-text">
          <span className="sidebar__brand-name">BuildSite 360</span>
          <span className="sidebar__brand-tag">Site intelligence</span>
        </span>
      </div>

      <nav className="sidebar__nav" aria-label="Main">
        <NavHeading>Workspace</NavHeading>
        <ul className="nav-list">
          <NavItem icon="layout-dashboard" label="Dashboard" collapsed={rail} active={view === 'dashboard'} onClick={() => go({ view: 'dashboard' })} />
          <NavItem icon="folder-kanban" label="Projects" collapsed={rail} active={view === 'list'} onClick={() => go({ view: 'list' })} />
          {canCreateProject(user) && (
            <NavItem icon="plus" label="New project" collapsed={rail} active={view === 'create'} onClick={() => go({ view: 'create' })} />
          )}
          {canCreateProject(user) && (
            <NavItem icon="tag" label="Material catalog" collapsed={rail} active={view === 'catalog'} onClick={() => go({ view: 'catalog' })} />
          )}
        </ul>

        {project && (
          <div className="sidebar__project">
            <div className="sidebar__project-card" title={rail ? project.name : undefined}>
              <span className="sidebar__project-eyebrow">Current project</span>
              <span className="sidebar__project-name">{project.name}</span>
              {project.status && (
                <span className="sidebar__project-status">
                  <Badge variant={statusVariant(project.status)} dot>{project.status.replace('_', ' ')}</Badge>
                </span>
              )}
            </div>

            <ul className="nav-list">
              {PROJECT_SECTIONS.filter((s) => !s.group).map((s) => (
                <NavItem key={s.id} icon={s.icon} label={s.label} collapsed={rail} active={inProject && section === s.id} onClick={() => go({ view: 'detail', section: s.id })} />
              ))}
            </ul>

            {SECTION_GROUPS.map((g) => {
              const items = PROJECT_SECTIONS.filter((s) => s.group === g.id)
              const expanded = rail || openGroups[g.id]
              const listId = `nav-group-${g.id}`
              return (
                <div key={g.id} className="nav-group">
                  <button
                    type="button"
                    className="nav-group__toggle"
                    aria-expanded={expanded}
                    aria-controls={listId}
                    onClick={() => setOpenGroups((o) => ({ ...o, [g.id]: !o[g.id] }))}
                  >
                    <span>{g.label}</span>
                    <Icon name="chevron-down" size={14} className="nav-group__chevron" />
                  </button>
                  <ul id={listId} className="nav-list" hidden={!expanded}>
                    {items.map((s) => (
                      <NavItem key={s.id} icon={s.icon} label={s.label} collapsed={rail} active={inProject && section === s.id} onClick={() => go({ view: 'detail', section: s.id })} />
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}

        {isAdmin(user) && (
          <>
            <NavHeading>Administration</NavHeading>
            <ul className="nav-list">
              <NavItem icon="users" label="Team" collapsed={rail} active={view === 'users'} onClick={() => go({ view: 'users' })} />
              <NavItem icon="sliders-horizontal" label="Estimation rules" collapsed={rail} active={view === 'rules'} onClick={() => go({ view: 'rules' })} />
              <NavItem icon="credit-card" label="Billing & plan" collapsed={rail} active={view === 'billing'} onClick={() => go({ view: 'billing' })} />
              {/* Design system: ADMIN only (the route is guarded by RoleRoute too). */}
              <NavItem icon="palette" label="Design system" collapsed={rail} active={view === 'gallery'} onClick={() => go({ view: 'gallery' })} />
            </ul>
          </>
        )}
      </nav>

      <div className="sidebar__footer">
        {!isDrawer && (
          <button
            type="button"
            className="sidebar__collapse"
            onClick={onToggleCollapsed}
            aria-pressed={collapsed}
            title={collapsed ? 'Expand sidebar' : undefined}
          >
            <Icon name={collapsed ? 'chevron-right' : 'chevron-left'} size={16} />
            <span className="nav-item__label">{collapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
          </button>
        )}
      </div>
    </div>
  )
}
