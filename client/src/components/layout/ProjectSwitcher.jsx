import { Badge, Icon, statusVariant } from '../ui'
import usePopover from './usePopover'

/** Jump between projects without going back to the list. */
export default function ProjectSwitcher({ projects, loading, error, currentProject, onOpenProject, onAllProjects, onRefresh }) {
  const pop = usePopover()

  const toggle = () => {
    if (!pop.open) onRefresh()
    pop.toggle()
  }

  const choose = (fn) => {
    pop.close()
    fn()
  }

  return (
    <div className="topbar-pop" ref={pop.ref}>
      <button
        type="button"
        className="project-switcher"
        data-popover-trigger
        aria-haspopup="true"
        aria-expanded={pop.open}
        onClick={toggle}
      >
        <span className="project-switcher__icon" aria-hidden="true"><Icon name="building-2" size={16} /></span>
        <span className="project-switcher__text">
          <span className="project-switcher__label">Project</span>
          <span className="project-switcher__name">{currentProject?.name || 'All projects'}</span>
        </span>
        <Icon name="chevrons-up-down" size={16} className="project-switcher__chevron" />
      </button>

      {pop.open && (
        <div className="topbar-menu topbar-menu--left topbar-menu--wide">
          <div className="topbar-menu__header">Switch project</div>
          <ul className="topbar-menu__list">
            <li>
              <button type="button" className="topbar-menu__item" onClick={() => choose(onAllProjects)}>
                <Icon name="folder-kanban" size={16} />
                <span className="topbar-menu__item-main">All projects</span>
                {!currentProject && <Icon name="circle-check" size={16} className="topbar-menu__check" />}
              </button>
            </li>
            {projects.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="topbar-menu__item"
                  aria-current={currentProject?.id === p.id ? 'true' : undefined}
                  onClick={() => choose(() => onOpenProject(p.id))}
                >
                  <span className="topbar-menu__item-main">
                    <span className="topbar-menu__item-title">{p.name}</span>
                    <span className="topbar-menu__item-sub">{p.address}</span>
                  </span>
                  <Badge variant={statusVariant(p.status)} dot>{p.status.replace('_', ' ')}</Badge>
                  {currentProject?.id === p.id && <Icon name="circle-check" size={16} className="topbar-menu__check" />}
                </button>
              </li>
            ))}
          </ul>
          {loading && projects.length === 0 && <p className="topbar-menu__note">Loading projects…</p>}
          {!loading && error && <p className="topbar-menu__note topbar-menu__note--error" role="alert">{error}</p>}
          {!loading && !error && projects.length === 0 && <p className="topbar-menu__note">No projects yet.</p>}
        </div>
      )}
    </div>
  )
}
