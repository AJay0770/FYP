import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import {
  Badge, Button, Card, EmptyState, ErrorState, Icon, PageHeader, ProgressBar, StatCard, Table, statusVariant,
} from '../components/ui'
import { ChartTable, HBarChart } from '../components/charts/chartKit'
import { scheduleProgress } from '../utils/projectMedia'
import {
  describeDaysLeft, daysUntil, estimateText, formatDate, formatInt, formatPKR, formatPKRCompact, statusLabel, toNumber,
} from '../utils/format'
import '../styles/dashboard.css'

// Per-project activity uses the same analytics endpoint as each project's
// Overview, one request per project. Capped so a large portfolio doesn't fire
// dozens of requests on every visit; open projects are fetched first.
const ACTIVITY_LIMIT = 12
const RECENT_ALERTS = 8
const STATUS_ORDER = ['ACTIVE', 'PLANNING', 'ON_HOLD', 'COMPLETED']

const plural = (n, word) => `${formatInt(n)} ${word}${n === 1 ? '' : 's'}`

/**
 * Portfolio dashboard: everything here comes from GET /projects (role-scoped,
 * like the Projects page) plus each project's existing analytics and
 * safety-alert endpoints. Figures are counts, sums and dates of that data -
 * no estimates or invented metrics.
 */
export default function DashboardPage({ onOpenProject, onCreateProject }) {
  const { user } = useContext(AuthContext)
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activity, setActivity] = useState({}) // projectId -> analytics summary | { error }
  const [alerts, setAlerts] = useState([])
  const [activityLoading, setActivityLoading] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(null)

  const canCreate = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    let list = []
    try {
      const res = await api.get('/projects')
      list = res.data
      setProjects(list)
      setUpdatedAt(new Date())
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load projects')
      setLoading(false)
      return
    }
    setLoading(false)

    const sample = [...list.filter((p) => p.status !== 'COMPLETED'), ...list.filter((p) => p.status === 'COMPLETED')].slice(0, ACTIVITY_LIMIT)
    if (!sample.length) {
      setActivity({})
      setAlerts([])
      return
    }
    setActivityLoading(true)
    const [summaries, alertLists] = await Promise.all([
      Promise.allSettled(sample.map((p) => api.get(`/projects/${p.id}/analytics`))),
      Promise.allSettled(sample.map((p) => api.get(`/projects/${p.id}/safety-alerts?limit=${RECENT_ALERTS}`))),
    ])
    const next = {}
    sample.forEach((p, i) => {
      const r = summaries[i]
      next[p.id] = r.status === 'fulfilled' ? r.value.data : { error: true }
    })
    const merged = sample
      .flatMap((p, i) => (alertLists[i].status === 'fulfilled' ? alertLists[i].value.data.alerts.map((a) => ({ ...a, projectName: p.name })) : []))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, RECENT_ALERTS)
    setActivity(next)
    setAlerts(merged)
    setActivityLoading(false)
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const stats = useMemo(() => {
    const byStatus = Object.fromEntries(STATUS_ORDER.map((s) => [s, 0]))
    let budget = 0
    let estimated = 0
    let cameras = 0
    let workers = 0
    projects.forEach((p) => {
      byStatus[p.status] = (byStatus[p.status] || 0) + 1
      budget += toNumber(p.clientBudget) || 0
      if (p.estimatedBudget != null) estimated += 1
      cameras += p._count?.cameras || 0
      workers += p._count?.workers || 0
    })
    const summaries = Object.values(activity).filter((s) => !s.error)
    const violations = summaries.reduce((sum, s) => sum + s.safety.totalViolations, 0)
    return { byStatus, budget, estimated, cameras, workers, violations, sampled: Object.keys(activity).length }
  }, [projects, activity])

  // Real conditions in the data, each linked to where it is dealt with.
  const attention = useMemo(() => {
    const items = []
    projects.forEach((p) => {
      const days = daysUntil(p.expectedCompletionDate)
      if (p.status !== 'COMPLETED' && days !== null && days < 0) {
        items.push({ key: `${p.id}-late`, project: p, tone: 'warning', icon: 'clock', text: describeDaysLeft(days), section: 'overview' })
      }
      const s = activity[p.id]
      if (s && !s.error && s.safety.totalViolations > 0) {
        items.push({ key: `${p.id}-safety`, project: p, tone: 'danger', icon: 'shield-alert', text: `${plural(s.safety.totalViolations, 'safety violation')} in the last 30 days`, section: 'monitoring' })
      }
      if (s && !s.error && s.materials.discrepancyCount > 0) {
        items.push({ key: `${p.id}-materials`, project: p, tone: 'warning', icon: 'package', text: `${plural(s.materials.discrepancyCount, 'material')} consumed more than received`, section: 'materials' })
      }
      if (p.status === 'ON_HOLD') {
        items.push({ key: `${p.id}-hold`, project: p, tone: 'neutral', icon: 'pause', text: 'Project is on hold', section: 'overview' })
      }
    })
    const rank = { danger: 0, warning: 1, neutral: 2 }
    return items.sort((a, b) => rank[a.tone] - rank[b.tone])
  }, [projects, activity])

  const statusData = STATUS_ORDER.map((s) => ({ name: statusLabel(s), value: stats.byStatus[s] || 0 }))

  const portfolioColumns = [
    {
      key: 'name',
      header: 'Project',
      render: (p) => (
        <span className="dash-project-cell">
          <strong>{p.name}</strong>
          <span className="ds-caption">{p.client?.name || p.client?.email || 'No client'}</span>
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (p) => <Badge variant={statusVariant(p.status)} dot>{statusLabel(p.status)}</Badge> },
    {
      key: 'schedule',
      header: 'Planned time elapsed',
      width: '18%',
      render: (p) => {
        const progress = scheduleProgress(p.startDate, p.expectedCompletionDate)
        if (progress === null) return '—'
        const late = p.status !== 'COMPLETED' && daysUntil(p.expectedCompletionDate) < 0
        return (
          <span className="dash-progress-cell">
            <ProgressBar value={progress} variant={late ? 'danger' : 'accent'} label={`Planned time elapsed for ${p.name}`} />
            <span className="ds-num">{Math.round(progress * 100)}%</span>
          </span>
        )
      },
    },
    {
      key: 'completion',
      header: 'Planned completion',
      render: (p) => {
        const days = daysUntil(p.expectedCompletionDate)
        const late = p.status !== 'COMPLETED' && days !== null && days < 0
        return (
          <span className="dash-project-cell">
            <span>{formatDate(p.expectedCompletionDate)}</span>
            {p.status !== 'COMPLETED' && <span className={`ds-caption${late ? ' summary-overdue' : ''}`}>{describeDaysLeft(days)}</span>}
          </span>
        )
      },
    },
    { key: 'estimate', header: 'Estimate', align: 'right', render: (p) => <span className={p.estimatedBudget == null ? 'ds-muted' : 'ds-num'}>{estimateText(p)}</span> },
    { key: 'budget', header: 'Client budget', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.clientBudget)}</span> },
    { key: 'cameras', header: 'Cameras', align: 'right', render: (p) => formatInt(p._count?.cameras ?? 0) },
    { key: 'workers', header: 'Workers', align: 'right', render: (p) => formatInt(p._count?.workers ?? 0) },
  ]

  const activityRows = projects.filter((p) => activity[p.id])
  const activityColumns = [
    { key: 'name', header: 'Project', render: (p) => <strong>{p.name}</strong> },
    ...[
      ['updates', 'Site updates', (s) => formatInt(s.siteUpdates.total)],
      ['checkins', 'Check-ins', (s) => formatInt(s.attendance.totalCheckins)],
      ['violations', 'Violations', (s) => (s.safety.totalViolations > 0 ? <Badge variant="danger">{formatInt(s.safety.totalViolations)}</Badge> : '0')],
      ['discrepancies', 'Discrepancies', (s) => (s.materials.discrepancyCount > 0 ? <Badge variant="warning">{formatInt(s.materials.discrepancyCount)}</Badge> : '0')],
      ['received', 'Materials received', (s) => <span className="ds-num">{formatPKR(s.materials.items.reduce((sum, m) => sum + (toNumber(m.totalCost) || 0), 0))}</span>],
    ].map(([key, header, cell]) => ({
      key,
      header,
      align: 'right',
      render: (p) => (activity[p.id].error ? <span className="ds-muted">Unavailable</span> : cell(activity[p.id])),
    })),
  ]

  return (
    <div className="dashboard">
      <PageHeader
        eyebrow={user?.role === 'ADMIN' ? 'Portfolio · all projects' : 'Portfolio · your projects'}
        title="Dashboard"
        subtitle={updatedAt ? `${plural(projects.length, 'project')} · updated ${updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Loading your projects…'}
        actions={
          <>
            <Button variant="secondary" icon="refresh-cw" onClick={load} loading={loading || activityLoading}>Refresh</Button>
            {canCreate && <Button icon="plus" onClick={onCreateProject}>New project</Button>}
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={load} />}

      {!error && (
        <>
          {/* ▼ EDIT: portfolio KPI tiles */}
          <div className="dash-kpis">
            <StatCard
              icon="folder-kanban"
              label="Projects"
              value={projects.length}
              loading={loading}
              sub={`${formatInt(stats.byStatus.ACTIVE)} active · ${formatInt(stats.byStatus.PLANNING)} planning`}
            />
            <StatCard icon="credit-card" label="Client budgets" value={formatPKRCompact(stats.budget)} loading={loading} sub={`${formatInt(stats.estimated)} of ${formatInt(projects.length)} projects estimated`} />
            <StatCard icon="cctv" label="Cameras" value={stats.cameras} loading={loading} sub="Registered across sites" />
            <StatCard icon="hard-hat" label="Enrolled workers" value={stats.workers} loading={loading} sub="With face enrolment" />
            <StatCard
              icon="shield-alert"
              label="Safety violations"
              value={stats.violations}
              loading={loading || activityLoading}
              tone={stats.violations > 0 ? 'danger' : undefined}
              sub={stats.sampled < projects.length ? `Last 30 days · ${stats.sampled} of ${projects.length} projects` : 'Last 30 days'}
            />
          </div>

          {!loading && projects.length === 0 ? (
            <Card>
              <EmptyState
                icon="construction"
                title="No projects yet"
                message={canCreate ? 'Create your first project to start monitoring a site.' : 'Projects you are added to will appear here.'}
                action={canCreate ? <Button icon="plus" onClick={onCreateProject}>New project</Button> : undefined}
              />
            </Card>
          ) : (
            <>
              {/* ▼ EDIT: portfolio table */}
              <Card title="Portfolio" icon="folder-kanban" subtitle="Schedule and budget by project — select a row to open it" flush>
                <Table
                  columns={portfolioColumns}
                  rows={projects}
                  loading={loading}
                  onRowClick={(p) => onOpenProject(p.id)}
                  empty="No projects"
                />
              </Card>

              <div className="dash-grid dash-grid--3">
                  {/* ▼ EDIT: needs-attention list */}
                  <Card title="Needs attention" icon="triangle-alert" subtitle={activityLoading ? 'Checking sites…' : undefined} flush>
                    {!loading && !activityLoading && attention.length === 0 ? (
                      <EmptyState compact icon="circle-check" title="All clear" message="No overdue projects, recent violations or material discrepancies." />
                    ) : (
                      <ul className="dash-list">
                        {attention.map((a) => (
                          <li key={a.key}>
                            <button type="button" className="dash-list__item" onClick={() => onOpenProject(a.project.id, a.section)}>
                              <span className={`dash-list__icon dash-list__icon--${a.tone}`} aria-hidden="true"><Icon name={a.icon} size={16} /></span>
                              <span className="dash-list__text">
                                <strong>{a.project.name}</strong>
                                <span>{a.text}</span>
                              </span>
                              <Icon name="chevron-right" size={16} className="dash-list__chevron" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>

                  {/* ▼ EDIT: status breakdown chart */}
                  <Card title="Projects by status" icon="chart-column">
                    <div aria-hidden="true"><HBarChart data={statusData} valueLabel="Projects" labelWidth={84} /></div>
                    <ChartTable caption="Projects by status" columns={[{ key: 'name', header: 'Status' }, { key: 'value', header: 'Projects' }]} rows={statusData} />
                  </Card>

                {/* ▼ EDIT: recent safety alerts feed */}
                <Card title="Recent safety alerts" icon="shield-alert" flush>
                  {!activityLoading && alerts.length === 0 ? (
                    <EmptyState compact icon="circle-check" title="No alerts" message="No safety alerts recorded on these projects." />
                  ) : (
                    <ul className="dash-list">
                      {alerts.map((a) => (
                        <li key={a.id}>
                          <button type="button" className="dash-list__item" onClick={() => onOpenProject(a.projectId, 'monitoring')}>
                            <span className="dash-list__icon dash-list__icon--danger" aria-hidden="true"><Icon name="shield-alert" size={16} /></span>
                            <span className="dash-list__text">
                              <strong>{statusLabel(a.violationType)} · {a.worker?.name || 'Unidentified person'}</strong>
                              <span>{[a.projectName, a.camera?.name, new Date(a.createdAt).toLocaleString()].filter(Boolean).join(' · ')}</span>
                            </span>
                            <Icon name="chevron-right" size={16} className="dash-list__chevron" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>

              {/* ▼ EDIT: per-project activity table */}
              <Card
                title="Site activity"
                icon="activity"
                subtitle={stats.sampled < projects.length ? `Last 30 days · first ${stats.sampled} projects, open ones first` : 'Last 30 days, from each project’s analytics'}
                flush
              >
                <Table
                  columns={activityColumns}
                  rows={activityRows}
                  loading={activityLoading && activityRows.length === 0}
                  onRowClick={(p) => onOpenProject(p.id)}
                  empty="No activity data"
                />
              </Card>
            </>
          )}
        </>
      )}
    </div>
  )
}
