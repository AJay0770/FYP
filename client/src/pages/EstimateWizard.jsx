import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Badge, Button, Card, ErrorState, Icon, Skeleton, ToastRegion, useToasts } from '../components/ui'
import NewProjectPage from './NewProjectPage'
import ProjectActions from '../components/ProjectActions'
import StepLand from '../components/estimate/StepLand'
import StepStructure from '../components/estimate/StepStructure'
import StepRooms from '../components/estimate/StepRooms'
import StepBoq from '../components/estimate/StepBoq'
import StepCosts from '../components/estimate/StepCosts'
import StepEstimate from '../components/estimate/StepEstimate'
import { StepClientBudget, StepSummary } from '../components/estimate/StepBudget'
import { AutosaveProvider, useAutosaveRegistry, useEstimateInputs } from '../components/estimate/useEstimate'
import { SaveStatus } from '../components/estimate/fields'
import { formatDate, humanize } from '../utils/format'
import '../components/estimate/estimate.css'

// ▼ EDIT: wizard steps (labels shown in the progress indicator)
export const STEPS = [
  { n: 1, label: 'Basics', title: 'Basic project information' },
  { n: 2, label: 'Land & building', title: 'Land and building details' },
  { n: 3, label: 'Structure', title: 'Architecture and structural details' },
  { n: 4, label: 'Rooms & walls', title: 'Room and space configuration' },
  { n: 5, label: 'BOQ', title: 'BOQ: materials, quantities and prices' },
  { n: 6, label: 'Labor & costs', title: 'Labor, machinery and other expenses' },
  { n: 7, label: 'Estimate', title: 'Automatic estimate' },
  { n: 8, label: 'Client budget', title: 'Client-assigned budget' },
  { n: 9, label: 'Summary', title: 'Final budget summary' },
]

function StepBasics({ project, onQuickEstimate, onUpdated, canEdit }) {
  return (
    <div className="est-step">
      <Card title="Project" icon="building-2" actions={canEdit && <ProjectActions project={project} onUpdated={onUpdated} onDeleted={() => window.location.assign('/app/projects')} />}>
        <dl className="est-facts">
          <div><dt>Name</dt><dd>{project.name}</dd></div>
          <div><dt>Address</dt><dd>{project.address}</dd></div>
          <div><dt>Schedule</dt><dd>{formatDate(project.startDate)} – {formatDate(project.expectedCompletionDate)}</dd></div>
          <div><dt>Client</dt><dd>{project.client?.name || '—'}</dd></div>
        </dl>
      </Card>
      {canEdit && (
        <Card variant="dark" className="est-quick">
          <div className="est-quick__text">
            <h3>Only have a rough idea?</h3>
            <p>Use the quick estimate: skip land, structure and rooms and enter BOQ quantities directly. You can come back and add detail later.</p>
          </div>
          <Button icon="calculator" onClick={onQuickEstimate}>Quick estimate</Button>
        </Card>
      )}
    </div>
  )
}

function stepDone(n, data) {
  if (!data) return false
  switch (n) {
    case 1: return true
    case 2: return Boolean(data.land || data.building || data.floors.length)
    case 3: return data.structure.length > 0
    case 4: return data.rooms.length > 0 || data.walls.length > 0
    default: return false
  }
}

function Wizard({ projectId, step, onStepChange, onExit, onProjectChange, onOpenDashboard }) {
  const est = useEstimateInputs(projectId)
  // Keep the app shell's project label/sidebar in step when opened directly.
  const loadedProject = est.data?.project
  useEffect(() => { if (loadedProject) onProjectChange?.(loadedProject) }, [loadedProject, onProjectChange])
  const { flushAll } = useAutosaveRegistry()
  const { toasts, push, dismiss } = useToasts()
  const [saving, setSaving] = useState(false)
  const { data } = est
  const canEdit = Boolean(data?.capabilities?.editEstimate)

  const go = useCallback(async (next, { draft = false } = {}) => {
    setSaving(true)
    try {
      await flushAll()
      if (canEdit) await est.saveSettings({ wizardStep: next })
      if (draft) push({ variant: 'success', title: 'Draft saved', message: 'Resume any time from the project\'s Estimate section.' })
      onStepChange(next)
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Could not save' })
    } finally {
      setSaving(false)
    }
  }, [flushAll, canEdit, est, onStepChange, push])

  if (est.loading && !data) {
    return <div className="est-wizard"><Skeleton height={64} radius={12} /><Skeleton height={320} radius={12} /></div>
  }
  if (est.error) return <Card><ErrorState message={est.error} onRetry={est.reload} /></Card>
  if (!data) return null

  const current = STEPS[step - 1]
  const body = {
    1: <StepBasics project={data.project} canEdit={canEdit} onQuickEstimate={() => go(5)} onUpdated={(p) => est.setData((d) => ({ ...d, project: { ...d.project, ...p } }))} />,
    2: <StepLand est={est} canEdit={canEdit} />,
    3: <StepStructure est={est} canEdit={canEdit} />,
    4: <StepRooms est={est} canEdit={canEdit} />,
    5: <StepBoq projectId={projectId} saveSettings={est.saveSettings} />,
    6: <StepCosts projectId={projectId} />,
    7: <StepEstimate projectId={projectId} saveSettings={est.saveSettings} onChanged={est.reload} />,
    8: <StepClientBudget projectId={projectId} />,
    9: <StepSummary projectId={projectId} onOpenDashboard={onOpenDashboard || onExit} />,
  }[step]

  return (
    <div className="est-wizard">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      <header className="est-wizard__head">
        <div>
          <div className="ds-eyebrow">Estimate · Step {step} of {STEPS.length}</div>
          <h1 className="est-wizard__title">{data.project.name}</h1>
          <div className="est-wizard__meta">
            <Badge variant={data.project.estimationStatus === 'FINALIZED' ? 'success' : data.project.estimationStatus === 'DRAFT' ? 'info' : 'neutral'} dot>
              Estimate {humanize(data.project.estimationStatus)}
            </Badge>
            {!canEdit && <Badge icon="eye">View only</Badge>}
            <WizardSaveStatus />
          </div>
        </div>
        <Button variant="ghost" icon="arrow-left" onClick={onExit}>Back to project</Button>
      </header>

      <nav className="est-stepper" aria-label="Estimate steps">
        <ol>
          {STEPS.map((s) => {
            const done = stepDone(s.n, data)
            return (
              <li key={s.n}>
                <button
                  type="button"
                  className={`est-stepper__step${s.n === step ? ' is-current' : ''}${done ? ' is-done' : ''}`}
                  aria-current={s.n === step ? 'step' : undefined}
                  onClick={() => go(s.n)}
                >
                  <span className="est-stepper__num" aria-hidden="true">{done && s.n !== step ? <Icon name="check" size={14} /> : s.n}</span>
                  <span className="est-stepper__label">{s.label}</span>
                  {done && <span className="ds-visually-hidden"> (has data)</span>}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      <h2 className="est-wizard__step-title">{current.title}</h2>
      {body}

      <footer className="est-wizard__foot">
        <Button variant="ghost" icon="arrow-left" disabled={step === 1 || saving} onClick={() => go(step - 1)}>Back</Button>
        <div className="est-wizard__foot-right">
          {canEdit && <Button variant="secondary" icon="save" loading={saving} onClick={() => go(step, { draft: true })}>Save as draft</Button>}
          {step < STEPS.length
            ? <Button iconRight="arrow-right" disabled={saving} onClick={() => go(step + 1)}>Next: {STEPS[step].label}</Button>
            : <Button icon="check" onClick={onExit}>Done</Button>}
        </div>
      </footer>
    </div>
  )
}

function WizardSaveStatus() {
  const { status } = useAutosaveStatus()
  return <SaveStatus status={status === 'saving' ? 'saving' : status} />
}

// The provider reports aggregated status; a tiny context relays it to the header.
const StatusContext = createContext({ status: 'idle' })
const useAutosaveStatus = () => useContext(StatusContext)

/**
 * The estimate wizard. Without a projectId it starts at step 1 by creating
 * the project (the existing create form, minus any budget); afterwards every
 * step autosaves and the user can move freely between steps.
 */
export default function EstimateWizard({ projectId, step = 1, onStepChange, onProjectCreated, onExit, onOpenBilling, onProjectChange, onOpenDashboard }) {
  const [status, setStatus] = useState('idle')
  useEffect(() => { window.scrollTo(0, 0) }, [step])

  if (!projectId) {
    return (
      <div className="est-wizard">
        <nav className="est-stepper" aria-label="Estimate steps">
          <ol>
            {STEPS.map((s) => (
              <li key={s.n}>
                <span className={`est-stepper__step${s.n === 1 ? ' is-current' : ' is-locked'}`} aria-current={s.n === 1 ? 'step' : undefined}>
                  <span className="est-stepper__num" aria-hidden="true">{s.n}</span>
                  <span className="est-stepper__label">{s.label}</span>
                </span>
              </li>
            ))}
          </ol>
        </nav>
        <NewProjectPage wizard onCancel={onExit} onCreated={onProjectCreated} onOpenBilling={onOpenBilling} />
      </div>
    )
  }

  return (
    <StatusContext.Provider value={{ status }}>
      <AutosaveProvider onStatus={setStatus}>
        <Wizard projectId={projectId} step={Math.min(Math.max(1, step), STEPS.length)} onStepChange={onStepChange} onExit={onExit} onProjectChange={onProjectChange} onOpenDashboard={onOpenDashboard} />
      </AutosaveProvider>
    </StatusContext.Provider>
  )
}
