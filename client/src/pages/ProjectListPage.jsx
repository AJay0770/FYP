import { useEffect, useMemo, useState, useContext } from 'react'
import { AuthContext } from '../context/AuthContext'
import api from '../api/axios'
import { Badge, Button, EmptyState, ErrorState, Icon, SegmentedControl, Skeleton, statusVariant } from '../components/ui'
import MediaBanner from '../components/MediaBanner'
import { HERO_POSTER, HERO_VIDEO, projectCover, scheduleProgress } from '../utils/projectMedia'

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PLANNING', label: 'Planning' },
  { value: 'ON_HOLD', label: 'On hold' },
  { value: 'COMPLETED', label: 'Completed' },
]

const formatDate = (d) => new Date(d).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
const statusLabel = (s) => s.replace('_', ' ')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function ProjectCard({ project, onOpen, index }) {
  const cover = projectCover(project)
  const progress = scheduleProgress(project.startDate, project.expectedCompletionDate)
  const engineers = project.engineers?.length || 0

  return (
    <article className="project-card ds-enter" style={{ '--i': index }}>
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
        <p className="project-card__meta"><Icon name="map-pin" size={14} />{project.address}</p>
        <p className="project-card__meta"><Icon name="building-2" size={14} />{project.client?.name || project.client?.email || 'No client'}</p>

        {progress !== null && (
          <div className="project-card__schedule">
            <div className="project-card__schedule-row">
              <span>{formatDate(project.startDate)} – {formatDate(project.expectedCompletionDate)}</span>
              <span className="ds-num">{Math.round(progress * 100)}%</span>
            </div>
            <span
              className="project-card__track"
              role="meter"
              aria-label="Share of planned schedule elapsed"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
            >
              <span style={{ width: `${progress * 100}%` }} />
            </span>
          </div>
        )}

        <div className="project-card__footer">
          <span><Icon name="cctv" size={14} />{plural(project._count?.cameras ?? 0, 'camera')}</span>
          <span><Icon name="hard-hat" size={14} />{plural(project._count?.workers ?? 0, 'worker')}</span>
          <span><Icon name="users" size={14} />{plural(engineers, 'engineer')}</span>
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
        <Skeleton width="70%" height={22} />
        <Skeleton lines={2} />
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

  const stats = useMemo(() => ({
    total: projects.length,
    active: projects.filter((p) => p.status === 'ACTIVE').length,
    cameras: projects.reduce((sum, p) => sum + (p._count?.cameras || 0), 0),
    workers: projects.reduce((sum, p) => sum + (p._count?.workers || 0), 0),
  }), [projects])

  const visible = filter === 'ALL' ? projects : projects.filter((p) => p.status === filter)
  const canCreate = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  // ▼ EDIT: Projects page: banner text, stats, filter and the project cards. Styles: App.css "Projects page"
  return (
    <div className="projects-page">
      <MediaBanner videoSrc={HERO_VIDEO} poster={HERO_POSTER} className="projects-hero">
        <div className="ds-eyebrow">BuildSite 360 · {user?.role === 'ADMIN' ? 'All projects' : 'Your projects'}</div>
        <h1 className="projects-hero__title">Every site, one view.</h1>
        <p className="projects-hero__subtitle">
          Live safety monitoring, materials, attendance and progress for every site you run, in one place.
        </p>
        <div className="projects-hero__stats">
          {[
            ['Projects', stats.total],
            ['Active', stats.active],
            ['Cameras', stats.cameras],
            ['Workers', stats.workers],
          ].map(([label, value]) => (
            <div key={label} className="projects-hero__stat">
              <span className="projects-hero__stat-value ds-num">{loading ? '—' : value}</span>
              <span className="projects-hero__stat-label">{label}</span>
            </div>
          ))}
        </div>
        {/* Admins and engineers create projects (limit set by the plan - the
            create page shows the upgrade notice when it is reached). */}
        {canCreate && (
          <div className="projects-hero__actions">
            <Button size="lg" icon="plus" onClick={onCreateProject}>New project</Button>
          </div>
        )}
      </MediaBanner>

      <div className="projects-toolbar">
        <h2 className="projects-toolbar__title">Projects</h2>
        <SegmentedControl label="Filter projects by status" options={STATUS_FILTERS} value={filter} onChange={setFilter} />
      </div>

      {error && !loading && <ErrorState message={error} onRetry={fetchProjects} />}

      {!error && (
        <div className="project-grid">
          {loading && Array.from({ length: 3 }, (_, i) => <ProjectCardSkeleton key={i} />)}
          {!loading && visible.map((p, i) => (
            <ProjectCard key={p.id} project={p} index={i} onOpen={onSelectProject} />
          ))}
        </div>
      )}

      {!loading && !error && visible.length === 0 && (
        <EmptyState
          icon="construction"
          title={projects.length === 0 ? 'No projects yet' : `No ${statusLabel(filter).toLowerCase()} projects`}
          message={projects.length === 0 && canCreate ? 'Create your first project to start monitoring a site.' : undefined}
          action={projects.length === 0 && canCreate ? <Button icon="plus" onClick={onCreateProject}>New project</Button> : undefined}
        />
      )}
    </div>
  )
}
