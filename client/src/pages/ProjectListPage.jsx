import { useEffect, useMemo, useState, useContext } from 'react'
import { AuthContext } from '../context/AuthContext'
import api from '../api/axios'
import {
  Badge, Button, EmptyState, ErrorState, Icon, PageHeader, ProgressBar, SegmentedControl, Skeleton, Table, statusVariant,
} from '../components/ui'
import { projectCover, scheduleProgress } from '../utils/projectMedia'
import { describeDaysLeft, daysUntil, estimateText, formatDate, formatInt, formatPKR, statusLabel } from '../utils/format'
import './ProjectListPage.css'

const STATUSES = ['ACTIVE', 'PLANNING', 'ON_HOLD', 'COMPLETED']
const SORTS = [
  { value: 'newest', label: 'Newest first' },
  { value: 'name', label: 'Name (A–Z)' },
  { value: 'completion', label: 'Planned completion' },
]
const VIEW_KEY = 'bs360.projectsView'

const plural = (n, word) => `${formatInt(n)} ${word}${n === 1 ? '' : 's'}`

// A layout preference only, so a blocked storage just falls back to cards.
function readView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'cards'
  } catch {
    return 'cards'
  }
}

function isLate(p) {
  const days = daysUntil(p.expectedCompletionDate)
  return p.status !== 'COMPLETED' && days !== null && days < 0
}

function ProjectCard({ project, onOpen, index }) {
  const cover = projectCover(project)
  const progress = scheduleProgress(project.startDate, project.expectedCompletionDate)
  const late = isLate(project)

  return (
    <article className="project-card ds-enter" style={{ '--i': Math.min(index, 8) }}>
      <div className="project-card__cover">
        <img src={cover.url} alt="" loading="lazy" />
        <span className="project-card__status">
          <Badge variant={statusVariant(project.status)} dot>{statusLabel(project.status)}</Badge>
        </span>
        {/* Placeholders are labelled so nobody mistakes stock imagery for their own site. */}
        {cover.isStock && <span className="project-card__stock">Sample image</span>}
      </div>

      <div className="project-card__body">
        <h3 className="project-card__title">
          {/* The title button is stretched over the whole card (see CSS), so the
              card is clickable while there is one clear, labelled control. */}
          <button type="button" onClick={() => onOpen(project.id)}>{project.name}</button>
        </h3>
        <p className="project-card__meta"><Icon name="map-pin" size={14} /><span>{project.address}</span></p>
        <p className="project-card__meta"><Icon name="building-2" size={14} /><span>{project.client?.name || project.client?.email || 'No client'}</span></p>

        <dl className="project-card__facts">
          <div>
            <dt>Estimate</dt>
            <dd className={project.estimatedBudget == null ? 'ds-muted' : 'ds-num'}>{estimateText(project)}</dd>
          </div>
          <div>
            <dt>Client budget</dt>
            <dd className="ds-num">{formatPKR(project.clientBudget)}</dd>
          </div>
          <div>
            <dt>Planned completion</dt>
            <dd>{formatDate(project.expectedCompletionDate)}</dd>
          </div>
        </dl>

        {progress !== null && (
          <div className="project-card__schedule">
            <div className="project-card__schedule-row">
              <span className={late ? 'project-card__late' : undefined}>
                {project.status === 'COMPLETED' ? 'Completed project' : describeDaysLeft(daysUntil(project.expectedCompletionDate))}
              </span>
              <span className="ds-num" title="Share of the planned schedule (start to planned completion) that has elapsed">{Math.round(progress * 100)}% elapsed</span>
            </div>
            <ProgressBar value={progress} variant={late ? 'danger' : 'accent'} label={`Share of planned schedule elapsed for ${project.name}`} />
          </div>
        )}

        <div className="project-card__footer">
          <span><Icon name="cctv" size={14} />{plural(project._count?.cameras ?? 0, 'camera')}</span>
          <span><Icon name="hard-hat" size={14} />{plural(project._count?.workers ?? 0, 'worker')}</span>
          <span><Icon name="users" size={14} />{plural(project.engineers?.length || 0, 'engineer')}</span>
        </div>
      </div>
    </article>
  )
}

function ProjectCardSkeleton() {
  return (
    <div className="project-card project-card--skeleton" aria-hidden="true">
      <Skeleton height="100%" radius={0} className="project-card__cover" />
      <div className="project-card__body">
        <Skeleton width="70%" height={20} />
        <Skeleton lines={3} />
      </div>
    </div>
  )
}

export default function ProjectListPage({ onSelectProject, onCreateProject }) {
  const { user } = useContext(AuthContext)
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('ALL')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('newest')
  const [view, setView] = useState(readView)

  const fetchProjects = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get('/projects')
      setProjects(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load projects')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchProjects()
  }, [])

  const changeView = (next) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* preference just won't persist */
    }
  }

  const stats = useMemo(() => ({
    total: projects.length,
    byStatus: Object.fromEntries(STATUSES.map((s) => [s, projects.filter((p) => p.status === s).length])),
    cameras: projects.reduce((sum, p) => sum + (p._count?.cameras || 0), 0),
    workers: projects.reduce((sum, p) => sum + (p._count?.workers || 0), 0),
  }), [projects])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    const rows = projects.filter((p) =>
      (filter === 'ALL' || p.status === filter) &&
      (!q || [p.name, p.address, p.client?.name, p.client?.email].some((v) => v && v.toLowerCase().includes(q)))
    )
    if (sort === 'name') return [...rows].sort((a, b) => a.name.localeCompare(b.name))
    if (sort === 'completion') return [...rows].sort((a, b) => new Date(a.expectedCompletionDate) - new Date(b.expectedCompletionDate))
    return rows // API order: newest first
  }, [projects, filter, query, sort])

  const canCreate = user?.role === 'ADMIN' || user?.role === 'ENGINEER'
  const filterOptions = [
    { value: 'ALL', label: `All (${stats.total})` },
    ...STATUSES.map((s) => ({ value: s, label: `${statusLabel(s)} (${stats.byStatus[s]})` })),
  ]

  const columns = [
    {
      key: 'name',
      header: 'Project',
      render: (p) => {
        const cover = projectCover(p)
        return (
          <span className="projects-table__project">
            <img src={cover.url} alt="" loading="lazy" />
            <span>
              <strong>{p.name}</strong>
              <span className="ds-caption">{p.address}</span>
            </span>
          </span>
        )
      },
    },
    { key: 'client', header: 'Client', render: (p) => p.client?.name || p.client?.email || <span className="ds-muted">No client</span> },
    { key: 'status', header: 'Status', render: (p) => <Badge variant={statusVariant(p.status)} dot>{statusLabel(p.status)}</Badge> },
    {
      key: 'completion',
      header: 'Planned completion',
      render: (p) => (
        <span className="projects-table__stack">
          <span>{formatDate(p.expectedCompletionDate)}</span>
          {p.status !== 'COMPLETED' && (
            <span className={`ds-caption${isLate(p) ? ' project-card__late' : ''}`}>{describeDaysLeft(daysUntil(p.expectedCompletionDate))}</span>
          )}
        </span>
      ),
    },
    { key: 'estimate', header: 'Estimate', align: 'right', render: (p) => <span className={p.estimatedBudget == null ? 'ds-muted' : 'ds-num'}>{estimateText(p)}</span> },
    { key: 'budget', header: 'Client budget', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.clientBudget)}</span> },
    { key: 'cameras', header: 'Cameras', align: 'right', render: (p) => formatInt(p._count?.cameras ?? 0) },
    { key: 'workers', header: 'Workers', align: 'right', render: (p) => formatInt(p._count?.workers ?? 0) },
    { key: 'engineers', header: 'Engineers', align: 'right', render: (p) => formatInt(p.engineers?.length || 0) },
  ]

  const filtered = filter !== 'ALL' || query.trim()

  // ▼ EDIT: Projects page: header, summary strip, toolbar, cards/table. Styles: ProjectListPage.css
  return (
    <div className="projects-page">
      <PageHeader
        eyebrow={user?.role === 'ADMIN' ? 'All projects' : 'Your projects'}
        title="Projects"
        subtitle="Every site you can access. Open one to see its live monitoring, attendance, materials and reports."
        // Admins and engineers create projects (limit set by the plan - the
        // create page shows the upgrade notice when it is reached).
        actions={canCreate ? <Button icon="plus" onClick={onCreateProject}>New project</Button> : null}
      />

      <dl className="projects-summary" aria-label="Project totals">
        {[
          ['Projects', stats.total, 'folder-kanban'],
          ['Active', stats.byStatus.ACTIVE, 'activity'],
          ['Cameras', stats.cameras, 'cctv'],
          ['Workers', stats.workers, 'hard-hat'],
        ].map(([label, value, icon]) => (
          <div key={label} className="projects-summary__item">
            <dt><Icon name={icon} size={15} />{label}</dt>
            <dd className="ds-num">{loading ? '—' : formatInt(value)}</dd>
          </div>
        ))}
      </dl>

      <div className="projects-toolbar">
        <label className="projects-search">
          <Icon name="search" size={16} />
          <span className="ds-visually-hidden">Search projects</span>
          <input
            type="search"
            placeholder="Search by name, address or client"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <SegmentedControl label="Filter projects by status" options={filterOptions} value={filter} onChange={setFilter} />
        <div className="projects-toolbar__end">
          <label className="projects-sort">
            <span>Sort</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
            <Icon name="chevron-down" size={14} />
          </label>
          <div className="projects-view" role="group" aria-label="Layout">
            <button type="button" aria-pressed={view === 'cards'} onClick={() => changeView('cards')} title="Cards">
              <Icon name="layout-grid" size={16} /><span className="ds-visually-hidden">Cards</span>
            </button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => changeView('table')} title="Table">
              <Icon name="list" size={16} /><span className="ds-visually-hidden">Table</span>
            </button>
          </div>
        </div>
      </div>

      {error && !loading && <ErrorState message={error} onRetry={fetchProjects} />}

      {!error && (loading || visible.length > 0) && (
        view === 'cards' ? (
          <div className="project-grid">
            {loading && Array.from({ length: 3 }, (_, i) => <ProjectCardSkeleton key={i} />)}
            {!loading && visible.map((p, i) => (
              <ProjectCard key={p.id} project={p} index={i} onOpen={onSelectProject} />
            ))}
          </div>
        ) : (
          <div className="ds-card projects-table">
            <Table columns={columns} rows={visible} loading={loading} onRowClick={(p) => onSelectProject(p.id)} />
          </div>
        )
      )}

      {!loading && !error && visible.length === 0 && (
        <EmptyState
          icon={projects.length === 0 ? 'construction' : 'search'}
          title={projects.length === 0 ? 'No projects yet' : 'No matching projects'}
          message={
            projects.length === 0
              ? canCreate ? 'Create your first project to start monitoring a site.' : undefined
              : 'Try a different search or status filter.'
          }
          action={
            projects.length === 0 && canCreate
              ? <Button icon="plus" onClick={onCreateProject}>New project</Button>
              : filtered
                ? <Button variant="secondary" onClick={() => { setQuery(''); setFilter('ALL') }}>Clear filters</Button>
                : undefined
          }
        />
      )}
    </div>
  )
}
