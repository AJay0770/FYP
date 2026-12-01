import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, ErrorState, Grid, Icon, Input, ProgressBar, Skeleton, StatCard, Table, Textarea } from '../ui'
import { VersionTimeline } from './versions'
import { numberProblem } from './useEstimate'
import { formatDate, formatPKR, formatPKRCompact, formatPct, formatSignedPKR, toNumber } from '../../utils/format'

/** The two budgets side by side - never synced, only compared. */
export function BudgetComparison({ b }) {
  if (!b) return null
  const diff = toNumber(b.difference)
  const over = toNumber(b.potentialOverBudget)
  return (
    <div className="dash-kpis">
      <StatCard icon="calculator" label="Estimated budget" value={b.hasEstimate ? formatPKRCompact(b.estimatedTotal) : 'None yet'}
        sub={b.hasEstimate ? `${formatPKR(b.estimatedTotal)}${b.estimateIsDraft ? ' · draft' : ' · finalized'}` : 'Generate it in step 7'} />
      <StatCard icon="banknote" label="Client budget" value={b.clientBudget != null ? formatPKRCompact(b.clientBudget) : 'Not set'} sub={b.clientBudget != null ? formatPKR(b.clientBudget) : 'Set in step 8'} />
      <StatCard icon="git-compare" label="Difference" tone={diff !== null && diff < 0 ? 'danger' : undefined}
        value={diff === null ? '—' : formatSignedPKR(diff)} sub={diff === null ? 'Needs both budgets' : diff < 0 ? 'Client budget is below the estimate' : 'Client budget covers the estimate'} />
      <StatCard icon="gauge" label="Budget utilization" value={b.utilizationPct != null ? `${b.utilizationPct}%` : '—'} sub={`Actual ${formatPKR(b.actualTotal)} of client budget`} />
      <StatCard icon="wallet" label="Remaining available" tone={toNumber(b.remaining) < 0 ? 'danger' : undefined} value={b.remaining != null ? formatPKRCompact(b.remaining) : '—'} sub={b.remaining != null ? formatPKR(b.remaining) : 'Needs a client budget'} />
      <StatCard icon="triangle-alert" label="Potential over-budget" tone={over > 0 ? 'warning' : undefined} value={over === null ? '—' : formatPKRCompact(over)} sub={over > 0 ? 'Estimate exceeds the client budget' : 'Within the client budget'} />
    </div>
  )
}

/** Step 8: the client-assigned budget (ADMIN or the project's CLIENT), with history. */
export function StepClientBudget({ projectId }) {
  const [budget, setBudget] = useState(null)
  const [history, setHistory] = useState([])
  const [error, setError] = useState('')
  const [form, setForm] = useState({ amount: '', notes: '' })
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  const load = useCallback(async () => {
    setError('')
    try {
      const [b, h] = await Promise.all([api.get(`/projects/${projectId}/budget`), api.get(`/projects/${projectId}/budget/client/history`)])
      setBudget(b.data); setHistory(h.data)
      setForm({ amount: b.data.clientBudget ?? '', notes: '' })
    } catch (err) { setError(err.response?.data?.error || 'Failed to load the budget') }
  }, [projectId])
  useEffect(() => { load() }, [load])

  const save = async (e) => {
    e.preventDefault()
    setSaving(true); setSaveError(''); setSavedMsg('')
    try {
      await api.put(`/projects/${projectId}/budget/client`, { amount: form.amount === '' ? null : form.amount, notes: form.notes || null })
      setSavedMsg('Client budget saved.')
      await load()
    } catch (err) { setSaveError(err.response?.data?.error || 'Could not save the client budget') } finally { setSaving(false) }
  }

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!budget) return <Card><Skeleton lines={6} height={20} /></Card>
  const canSet = budget.capabilities.setClientBudget

  return (
    <div className="est-step">
      <BudgetComparison b={budget} />
      <Grid columns={2}>
        <Card title="Client-assigned budget" icon="banknote" subtitle="Entered by the client (or an admin). The system estimate never changes it.">
          {canSet ? (
            <form onSubmit={save} noValidate>
              {saveError && <p className="ds-field__error" role="alert">{saveError}</p>}
              {savedMsg && <p className="ds-field__hint" role="status">{savedMsg}</p>}
              <Input label="Budget (PKR)" type="number" min="0" step="1000" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                error={numberProblem(form.amount)} hint={budget.hasEstimate ? `Estimate: ${formatPKR(budget.estimatedTotal)}` : 'No estimate yet - you can still set a budget.'} />
              <Textarea label="Notes (optional)" maxLength={500} rows={2} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} placeholder="e.g. Approved by the client on site visit" />
              <Button type="submit" icon="save" loading={saving} disabled={!!numberProblem(form.amount) || String(form.amount) === String(budget.clientBudget ?? '')}>Save client budget</Button>
            </form>
          ) : (
            <>
              <p className="est-bigfig ds-num">{budget.clientBudget != null ? formatPKR(budget.clientBudget) : 'Not set'}</p>
              <p className="ds-caption"><Icon name="lock" size={13} /> Only the client or an admin can set the client budget.</p>
            </>
          )}
        </Card>
        <Card title="History" icon="history" flush>
          <Table hover={false} rows={history} empty="No changes yet"
            columns={[
              { key: 'createdAt', header: 'Date', render: (h) => formatDate(h.createdAt) },
              { key: 'amount', header: 'Amount', align: 'right', render: (h) => <span className="ds-num">{h.amount != null ? formatPKR(h.amount) : 'Cleared'}</span> },
              { key: 'prev', header: 'Was', align: 'right', render: (h) => (h.previousAmount != null ? formatPKR(h.previousAmount) : '—') },
              { key: 'by', header: 'By', render: (h) => (h.setBy ? <span>{h.setBy.name} <Badge>{h.setBy.role}</Badge></span> : '—') },
              { key: 'notes', header: 'Notes', render: (h) => h.notes || <span className="ds-muted">—</span> },
            ]} />
        </Card>
      </Grid>
    </div>
  )
}

const PHASE_LABEL = { ARCHITECTURE_PLANNING: 'Architecture & planning', GREY_STRUCTURE: 'Grey structure', FINISHING: 'Finishing' }

function PhaseCap({ phase, projectId, canEdit, onSaved }) {
  const [value, setValue] = useState(phase.allocatedBudget ?? '')
  const [saving, setSaving] = useState(false)
  if (!canEdit) return phase.allocatedBudget != null ? formatPKR(phase.allocatedBudget) : <span className="ds-muted">No cap</span>
  const save = async () => {
    if (numberProblem(value) || String(value) === String(phase.allocatedBudget ?? '')) return
    setSaving(true)
    try { await api.patch(`/projects/${projectId}/costs/phases/${phase.phaseId}`, { allocatedBudget: value === '' ? null : value }); onSaved() } finally { setSaving(false) }
  }
  return <input className="ds-input boq-input" type="number" min="0" step="1000" aria-label={`Budget cap for ${PHASE_LABEL[phase.type]}`} placeholder="No cap" disabled={saving} value={value} onChange={(e) => setValue(e.target.value)} onBlur={save} />
}

/** Step 9: everything at a glance. */
export function StepSummary({ projectId, onOpenDashboard }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try {
      const [b, v] = await Promise.all([api.get(`/projects/${projectId}/budget`), api.get(`/projects/${projectId}/versions`)])
      setState({ budget: b.data, versions: v.data })
    } catch (err) { setError(err.response?.data?.error || 'Failed to load the summary') }
  }, [projectId])
  useEffect(() => { load() }, [load])
  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!state) return <Card><Skeleton lines={6} height={20} /></Card>
  const { budget, versions } = state
  const finalized = versions.versions.find((v) => v.status === 'FINALIZED')
  const draft = versions.versions.find((v) => v.status === 'DRAFT')
  // Phase distribution from the estimate in force (finalized, else draft, else working).
  const source = finalized || draft
  const phases = (versions.working?.byPhase || [])
  const subtotal = toNumber(versions.working?.subtotal) || 0
  return (
    <div className="est-step">
      <BudgetComparison b={budget} />
      <Card title="Phase budget distribution" icon="layers" subtitle={`Each phase's share of the ${source ? 'estimate' : 'working estimate'}, derived from the BOQ, with an optional cap per phase.`} flush>
        <Table hover={false} rows={phases} getRowKey={(p) => p.phaseId}
          columns={[
            { key: 'name', header: 'Phase', render: (p) => PHASE_LABEL[p.type] || p.name },
            { key: 'total', header: 'Estimated', align: 'right', render: (p) => <span className="ds-num">{formatPKR(p.total)}</span> },
            { key: 'share', header: 'Share', render: (p) => <span className="est-share"><ProgressBar value={(toNumber(p.total) || 0) / (subtotal || 1)} label="Share" />{formatPct(p.sharePct ?? 0)}</span> },
            { key: 'cap', header: 'Cap (optional)', align: 'right', render: (p) => <PhaseCap phase={p} projectId={projectId} canEdit={versions.capabilities.editEstimate} onSaved={load} /> },
          ]} />
      </Card>
      <Grid columns={2}>
        <Card title="Estimate versions" icon="history"><VersionTimeline projectId={projectId} versions={versions.versions} compact /></Card>
        <Card title="Next" icon="arrow-right">
          <p>{finalized ? `v${finalized.versionNumber} is the approved estimate.` : draft ? 'The draft estimate still needs an admin to finalize it.' : 'Generate the estimate in step 7.'}</p>
          <p className="ds-muted">Record actual spend and watch it against both budgets on the budget dashboard.</p>
          {onOpenDashboard && <Button icon="gauge" onClick={onOpenDashboard}>Open budget dashboard</Button>}
        </Card>
      </Grid>
    </div>
  )
}

export default StepClientBudget
