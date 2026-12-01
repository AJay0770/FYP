import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, EmptyState, ErrorState, StatCard } from '../ui'
import { formatDate, formatPKR, formatPKRCompact, humanize } from '../../utils/format'
import { STEPS } from '../../pages/EstimateWizard'
import './estimate.css'

/**
 * Project page section: where the estimate stands, the two budgets side by
 * side, and a way into the wizard (resuming at the last step reached).
 */
export default function EstimateOverview({ projectId, project, onOpenEstimate, refreshKey }) {
  const [budget, setBudget] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/budget`)
      setBudget(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load the budget')
    }
  }, [projectId])

  useEffect(() => { load() }, [load, refreshKey])

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  const loading = !budget
  const caps = budget?.capabilities || {}
  const resumeStep = project?.wizardStep || 1

  return (
    <div className="est-overview">
      <div className="dash-kpis">
        <StatCard icon="calculator" label="Estimated budget" loading={loading}
          value={budget?.hasEstimate ? formatPKRCompact(budget.estimatedTotal) : 'None yet'}
          sub={budget?.hasEstimate ? `${formatPKR(budget.estimatedTotal)}${budget.estimateIsDraft ? ' · draft' : ''}` : 'Built from the BOQ'} />
        <StatCard icon="banknote" label="Client budget" loading={loading}
          value={budget?.clientBudget != null ? formatPKRCompact(budget.clientBudget) : 'Not set'}
          sub={budget?.clientBudget != null ? formatPKR(budget.clientBudget) : 'Set by the client or an admin'} />
        <StatCard icon="receipt" label="Actual spend" loading={loading} value={formatPKRCompact(budget?.actualTotal)} sub="Materials received + recorded expenses" />
        <StatCard icon="wallet" label="Remaining" loading={loading}
          tone={budget?.remaining != null && Number(budget.remaining) < 0 ? 'danger' : undefined}
          value={budget?.remaining != null ? formatPKRCompact(budget.remaining) : '—'}
          sub={budget?.utilizationPct != null ? `${budget.utilizationPct}% of client budget used` : 'Needs a client budget'} />
      </div>

      <Card
        title="Estimate"
        icon="calculator"
        actions={budget && <Badge variant={budget.estimationStatus === 'FINALIZED' ? 'success' : budget.estimationStatus === 'DRAFT' ? 'info' : 'neutral'} dot>{humanize(budget.estimationStatus)}</Badge>}
      >
        {budget && budget.estimationStatus === 'NOT_STARTED' ? (
          <EmptyState
            icon="calculator"
            title="No estimate yet"
            message={caps.editEstimate ? 'Create one: describe the property and the work, review the suggested BOQ, and generate the estimated budget.' : 'The project team has not started the estimate yet.'}
            action={caps.editEstimate && <Button icon="plus" onClick={() => onOpenEstimate(1)}>Create estimate</Button>}
          />
        ) : (
          <div className="est-overview__body">
            <dl className="est-facts">
              <div><dt>Wizard progress</dt><dd>Step {resumeStep}: {STEPS[resumeStep - 1]?.label}</dd></div>
              <div><dt>Finalized version</dt><dd>{budget?.finalizedVersion ? `v${budget.finalizedVersion.versionNumber} · ${formatDate(budget.finalizedVersion.finalizedAt)}` : 'None yet'}</dd></div>
              <div><dt>Draft version</dt><dd>{budget?.draftVersion ? `v${budget.draftVersion.versionNumber} · ${formatPKR(budget.draftVersion.estimatedTotal)}` : 'None'}</dd></div>
            </dl>
            <div className="ds-row">
              <Button icon="arrow-right" onClick={() => onOpenEstimate(resumeStep)}>{caps.editEstimate ? 'Resume estimate' : 'View estimate'}</Button>
              <Button variant="secondary" onClick={() => onOpenEstimate(1)}>Start from step 1</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
