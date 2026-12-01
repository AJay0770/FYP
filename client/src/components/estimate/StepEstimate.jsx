import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, EmptyState, ErrorState, Grid, Icon, Input, Modal, Skeleton, Textarea, useConfirm } from '../ui'
import { EstimateBreakdown, PriceImpactBanner, STATUS_VARIANT, VersionTimeline } from './versions'
import { numberProblem } from './useEstimate'
import { formatDate, formatPKR, formatSignedPKR, humanize, toNumber } from '../../utils/format'

/**
 * Step 7: generate a DRAFT estimate version from the BOQ, labor, machinery
 * and expenses; review it; ADMIN finalizes (freezes) it. After that every
 * change is a new revision with a reason, diffable against the previous one.
 */
export default function StepEstimate({ projectId, saveSettings, onChanged }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null) // version shown in the review
  const [busy, setBusy] = useState('')
  const [actionError, setActionError] = useState('')
  const [reasonOpen, setReasonOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [pct, setPct] = useState({ contingencyPct: '', taxPct: '' })
  const { confirm, dialog } = useConfirm()

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/versions`)
      setData(res.data)
      setPct({ contingencyPct: String(res.data.project.contingencyPct), taxPct: String(res.data.project.taxPct) })
      const v = res.data.versions.find((x) => x.status === 'DRAFT') || res.data.versions.find((x) => x.status === 'FINALIZED') || res.data.versions[0]
      setSelected(v ? (await api.get(`/projects/${projectId}/versions/${v.id}`)).data : null)
    } catch (err) { setError(err.response?.data?.error || 'Failed to load the estimate') }
  }, [projectId])
  useEffect(() => { load() }, [load])

  const run = async (key, fn) => {
    setBusy(key); setActionError('')
    try { await fn(); await load(); onChanged?.() } catch (err) { setActionError(err.response?.data?.error || 'Something went wrong') } finally { setBusy('') }
  }

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!data) return <Card><Skeleton lines={8} height={20} /></Card>

  const caps = data.capabilities
  const draft = data.versions.find((v) => v.status === 'DRAFT')
  const finalized = data.versions.find((v) => v.status === 'FINALIZED')
  const drift = data.workingVsFinalized && toNumber(data.workingVsFinalized.delta) !== 0 && !draft ? data.workingVsFinalized : null

  const generate = () => {
    if (finalized && !draft) { setReason(''); setReasonOpen(true); return }
    run('generate', () => api.post(`/projects/${projectId}/versions/generate`, {}))
  }
  const finalizeDraft = async () => {
    if (!(await confirm({
      title: `Finalize v${draft.versionNumber}`,
      message: `Freeze this estimate at ${formatPKR(draft.estimatedTotal)}? A finalized version can never be edited; later changes become a new revision.${finalized ? ` v${finalized.versionNumber} will be marked superseded.` : ''}`,
      confirmLabel: 'Finalize estimate',
      icon: 'check',
    }))) return
    run('finalize', () => api.post(`/projects/${projectId}/versions/${draft.id}/finalize`))
  }
  const discard = async () => {
    if (!(await confirm({ title: 'Discard draft', message: `Discard draft v${draft.versionNumber}? Your BOQ and inputs are kept.`, confirmLabel: 'Discard draft' }))) return
    run('discard', () => api.delete(`/projects/${projectId}/versions/${draft.id}`))
  }
  const savePct = async () => {
    if (numberProblem(pct.contingencyPct, { max: 100 }) || numberProblem(pct.taxPct, { max: 100 })) return
    await run('pct', () => saveSettings({ contingencyPct: pct.contingencyPct || 0, taxPct: pct.taxPct || 0 }))
  }

  return (
    <div className="est-step">
      {dialog}
      <PriceImpactBanner impact={data.priceImpact} canRevise={caps.generateEstimate && !draft} busy={busy === 'revise'}
        onRevise={() => run('revise', () => api.post(`/projects/${projectId}/versions/revision-current-prices`))} />
      {drift && (
        <div className="est-banner est-banner--info" role="status">
          <Icon name="info" size={20} />
          <div className="est-banner__text">
            <strong>Inputs changed since v{finalized.versionNumber} was finalized.</strong>
            <span> The working estimate is {formatPKR(drift.workingTotal)} ({formatSignedPKR(drift.delta)}). The finalized version is unchanged; create a revision to capture the changes.</span>
          </div>
        </div>
      )}
      {actionError && <p className="ds-field__error" role="alert"><Icon name="circle-alert" size={14} />{actionError}</p>}

      <Card
        title="Estimate"
        icon="calculator"
        subtitle={draft ? `Draft v${draft.versionNumber} follows your BOQ and inputs until it is finalized.` : finalized ? `v${finalized.versionNumber} finalized ${formatDate(finalized.finalizedAt)}.` : 'No estimate generated yet.'}
        actions={
          <div className="boq-toolbar">
            {caps.generateEstimate && (
              <Button icon={draft ? 'refresh-cw' : finalized ? 'git-compare' : 'calculator'} loading={busy === 'generate'} onClick={generate}>
                {draft ? 'Update draft' : finalized ? 'Create revision' : 'Generate estimate'}
              </Button>
            )}
            {draft && caps.finalizeEstimate && <Button variant="dark" icon="check" loading={busy === 'finalize'} onClick={finalizeDraft}>Finalize v{draft.versionNumber}</Button>}
            {draft && caps.generateEstimate && <Button variant="ghost" icon="trash-2" loading={busy === 'discard'} onClick={discard}>Discard draft</Button>}
          </div>
        }
      >
        {draft && !caps.finalizeEstimate && <p className="ds-caption"><Icon name="lock" size={13} /> Only an admin can finalize (approve) an estimate.</p>}
        <Grid columns={3}>
          <Input label="Contingency %" type="number" min="0" max="100" step="any" value={pct.contingencyPct} disabled={!caps.editEstimate}
            onChange={(e) => setPct((p) => ({ ...p, contingencyPct: e.target.value }))} onBlur={savePct} error={numberProblem(pct.contingencyPct, { max: 100 })} hint="Applied once to the subtotal" />
          <Input label="Tax % (optional)" type="number" min="0" max="100" step="any" value={pct.taxPct} disabled={!caps.editEstimate}
            onChange={(e) => setPct((p) => ({ ...p, taxPct: e.target.value }))} onBlur={savePct} error={numberProblem(pct.taxPct, { max: 100 })} hint="Applied once, after contingency" />
          <div className="est-fig">
            <span className="ds-caption">Working estimate (if generated now)</span>
            <strong className="ds-num">{formatPKR(data.working?.grandTotal)}</strong>
          </div>
        </Grid>
      </Card>

      {selected ? (
        <Card
          title={`Review: v${selected.versionNumber}`}
          icon="clipboard-list"
          actions={<Badge variant={STATUS_VARIANT[selected.status]} dot>{humanize(selected.status)}</Badge>}
          subtitle={selected.reason ? `Reason: ${selected.reason}` : undefined}
        >
          <EstimateBreakdown totals={{ ...selected.totals, grandTotal: selected.estimatedTotal, contingencyAmount: selected.contingencyAmount, taxAmount: selected.taxAmount, contingencyPct: selected.contingencyPct, taxPct: selected.taxPct }} snapshot={selected.snapshot} />
        </Card>
      ) : (
        <Card>
          <EmptyState icon="calculator" title="No estimate yet" message={caps.generateEstimate ? 'Generate the estimate to review the totals by phase, category, labor and expenses.' : 'The project team has not generated an estimate yet.'} />
        </Card>
      )}

      <Card title="Version history" icon="history" subtitle="Finalized versions are permanent; revisions record why they changed.">
        <VersionTimeline projectId={projectId} versions={data.versions} />
      </Card>

      <Modal open={reasonOpen} title="Create a revision" onClose={() => setReasonOpen(false)}
        footer={<><Button variant="ghost" onClick={() => setReasonOpen(false)}>Cancel</Button><Button disabled={!reason.trim()} loading={busy === 'generate'} onClick={() => { setReasonOpen(false); run('generate', () => api.post(`/projects/${projectId}/versions/generate`, { reason })) }}>Create revision</Button></>}>
        <p>v{finalized?.versionNumber} stays frozen at {formatPKR(finalized?.estimatedTotal)}. The revision is a new draft from your current inputs and prices.</p>
        <Textarea label="Reason for the revision" required maxLength={500} rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Client added a basement; cement price increase" />
      </Modal>
    </div>
  )
}
