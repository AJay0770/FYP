import { useEffect, useState, useContext } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import { Badge, Button, Card, Icon, Skeleton, statusVariant } from '../components/ui'
import { projectCover } from '../utils/projectMedia'
import { formatDate } from '../utils/format'
import ChatPanel from '../components/ChatPanel'
import SafetyAlertsPanel from '../components/SafetyAlertsPanel'
import SiteUpdatesPanel from '../components/SiteUpdatesPanel'
import MaterialsPanel from '../components/MaterialsPanel'
import MediaPanel from '../components/MediaPanel'
import LiveMonitoringPage from './LiveMonitoringPage'
import LiveMonitoring from './LiveMonitoring'
import AttendancePage from './AttendancePage'
import AnalyticsDashboard from './AnalyticsDashboard'
import ReportsPage from './ReportsPage'
import ProjectStatusControl from '../components/ProjectStatusControl'
import ProjectEngineers from '../components/ProjectEngineers'
import ProjectActions from '../components/ProjectActions'
import EstimateOverview from '../components/estimate/EstimateOverview'
import BudgetDashboard from '../components/estimate/BudgetDashboard'
import { groupLabel, sectionMeta } from '../components/layout/navigation'

/**
 * One project, shown one section at a time (chosen in the sidebar).
 *
 * Every section's panels are mounted when the project opens and only HIDDEN
 * while another section is shown - exactly as they were all mounted together
 * on the old single long page. That keeps live monitoring and attendance
 * working across sections: camera MJPEG streams, the 2s detection poll, the
 * webcam-assignment poll, socket listeners (alerts, check-ins, chat) and
 * half-filled forms all carry on, and alert toasts (portalled to <body>)
 * still appear whichever section is open.
 */
export default function ProjectDetailPage({ projectId, section = 'overview', onOpenSection, onProjectChange, onBack, onDeleted, onOpenEstimate }) {
  const { token } = useContext(AuthContext)
  const [project, setProject] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // Bumped when a camera's source changes, to remount LiveMonitoring: it keeps
  // its own camera list and an open MJPEG connection to the old source.
  const [camerasVersion, setCamerasVersion] = useState(0)

  useEffect(() => {
    const fetchProject = async () => {
      setLoading(true)
      setError('')
      try {
        const res = await api.get(`/projects/${projectId}`)
        setProject(res.data)
      } catch (err) {
        setError(
          err.response?.status === 404
            ? 'Project not found, or you do not have access to it.'
            : err.response?.data?.error || 'Failed to load project'
        )
      } finally {
        setLoading(false)
      }
    }
    if (projectId) fetchProject()
  }, [projectId])

  // Keeps the sidebar / top bar labels in step with loads and edits here.
  useEffect(() => {
    if (project) onProjectChange?.(project)
  }, [project, onProjectChange])

  if (loading) {
    return (
      <div className="project-loading" aria-busy="true" aria-label="Loading project">
        <Skeleton height={170} radius={12} />
        <div className="project-loading__row">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={96} radius={12} />)}
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <Card>
        <p className="ds-field__error" role="alert">{error}</p>
        <Button variant="secondary" onClick={onBack}>Back to projects</Button>
      </Card>
    )
  }

  if (!project) return null

  const cover = projectCover(project)
  const shows = (id) => section === id
  const meta = sectionMeta(section)

  return (
    <div className="project-workspace">
      <div hidden={!shows('overview')}>
        {/* ▼ EDIT: project header card (photo, name, address, dates, status, edit/delete, team). Styles: App.css "Project detail" */}
        <header className="project-head">
          <div className="project-head__main">
            <div className="project-head__cover">
              <img src={cover.url} alt="" />
              {/* Placeholders are labelled so nobody mistakes stock imagery for their own site. */}
              {cover.isStock && <span className="project-head__stock">Sample image</span>}
            </div>

            <div className="project-head__identity">
              <Button variant="ghost" size="sm" icon="arrow-left" className="project-head__back" onClick={onBack}>All projects</Button>
              <h1 className="project-head__title">{project.name}</h1>
              <div className="project-head__meta">
                <span><Icon name="map-pin" size={15} />{project.address}</span>
                <span>
                  <Icon name="calendar" size={15} />
                  {formatDate(project.startDate)} – {formatDate(project.expectedCompletionDate)}
                </span>
              </div>
            </div>

            <div className="project-head__controls">
              <ProjectStatusControl project={project} onChange={(status) => setProject((p) => ({ ...p, status }))} />
              <ProjectActions
                project={project}
                onUpdated={(updated) => setProject((p) => ({ ...p, ...updated }))}
                onDeleted={onDeleted || onBack}
              />
            </div>
          </div>

          <div className="project-head__team">
            <span className="project-head__client">
              <Icon name="building-2" size={15} />
              <span>Client</span>
              <strong>{project.client?.name || project.client?.email || '—'}</strong>
            </span>
            <span className="project-head__divider" aria-hidden="true" />
            <ProjectEngineers
              project={project}
              onAssigned={(row) => setProject((p) => ({ ...p, engineers: [...(p.engineers || []), row] }))}
              onRemoved={(engineerId) => setProject((p) => ({ ...p, engineers: (p.engineers || []).filter((e) => e.engineerId !== engineerId) }))}
            />
          </div>
        </header>

        <AnalyticsDashboard projectId={projectId} project={project} />
      </div>

      {/* Every other section: a compact context bar instead of the banner. */}
      {!shows('overview') && (
        <header className="project-context">
          <div>
            <div className="ds-eyebrow">{groupLabel(meta.group)}</div>
            <h1 className="project-context__title">{project.name}</h1>
            <div className="project-context__meta">
              <Badge variant={statusVariant(project.status)} dot>{project.status.replace('_', ' ')}</Badge>
              <span><Icon name="map-pin" size={14} />{project.address}</span>
              <span><Icon name="building-2" size={14} />{project.client?.name || project.client?.email || '—'}</span>
            </div>
          </div>
        </header>
      )}

      {/* ▼ EDIT: which panels belong to which sidebar section. Keep them mounted (hidden=), never conditionally rendered - see the note at the top. */}
      {/* Cameras, AI detection and the alert log share a page: detection follows the webcam assignment made on the camera tiles. */}
      <section hidden={!shows('monitoring')} aria-label="Live monitoring">
        <LiveMonitoringPage projectId={projectId} onCameraUpdated={() => setCamerasVersion((v) => v + 1)} />
        <LiveMonitoring key={camerasVersion} projectId={projectId} />
        <SafetyAlertsPanel projectId={projectId} />
      </section>

      <section hidden={!shows('attendance')} aria-label="Attendance">
        <AttendancePage projectId={projectId} onOpenMonitoring={() => onOpenSection?.('monitoring')} />
      </section>

      <section hidden={!shows('updates')} aria-label="Site updates">
        <SiteUpdatesPanel projectId={projectId} />
      </section>

      <section hidden={!shows('estimate')} aria-label="Estimate and budget">
        <EstimateOverview projectId={projectId} project={project} onOpenEstimate={onOpenEstimate} refreshKey={shows('estimate')} />
      </section>

      <section hidden={!shows('budget')} aria-label="Budget dashboard">
        <BudgetDashboard projectId={projectId} visible={shows('budget')} />
      </section>

      <section hidden={!shows('materials')} aria-label="Materials">
        <MaterialsPanel projectId={projectId} />
      </section>

      <section hidden={!shows('media')} aria-label="Media">
        <MediaPanel projectId={projectId} token={token} />
      </section>

      <section hidden={!shows('chat')} aria-label="Chat">
        <ChatPanel projectId={projectId} token={token} visible={shows('chat')} />
      </section>

      <section hidden={!shows('reports')} aria-label="Reports">
        <ReportsPage projectId={projectId} />
      </section>
    </div>
  )
}
