import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, ErrorState, Grid, Input, Modal, Select, Table, Textarea, useConfirm } from '../ui'
import { numberProblem } from './useEstimate'
import { formatDate, formatPKR, humanize } from '../../utils/format'

const EMPTY = { category: 'LABOR', description: '', amount: '', quantity: '', unit: '', date: new Date().toISOString().slice(0, 10), vendor: '', notes: '', phaseId: '', boqItemId: '' }

/**
 * Real spend other than logged material deliveries. Edits never change a
 * recorded row: the server voids it and records a replacement, so the full
 * history stays (toggle "Show history").
 */
export default function ActualExpensesPanel({ projectId, onChanged }) {
  const [data, setData] = useState(null)
  const [phases, setPhases] = useState([])
  const [lines, setLines] = useState([])
  const [showVoided, setShowVoided] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | expense
  const [form, setForm] = useState(EMPTY)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const { confirm, dialog } = useConfirm()

  const load = useCallback(async () => {
    setError('')
    try {
      const [ex, boq] = await Promise.all([
        api.get(`/projects/${projectId}/actuals`, { params: { includeVoided: showVoided ? 'true' : undefined } }),
        api.get(`/projects/${projectId}/boq`),
      ])
      setData(ex.data); setPhases(boq.data.phases); setLines(boq.data.items)
    } catch (err) { setError(err.response?.data?.error || 'Failed to load actual expenses') }
  }, [projectId, showVoided])
  useEffect(() => { load() }, [load])

  const open = (row) => {
    setFormError('')
    setEditing(row || 'new')
    setForm(row ? {
      category: row.category, description: row.description, amount: String(row.amount), quantity: row.quantity ?? '', unit: row.unit || '',
      date: new Date(row.date).toISOString().slice(0, 10), vendor: row.vendor || '', notes: row.notes || '', phaseId: row.phaseId || '', boqItemId: row.boqItemId || '',
    } : EMPTY)
  }
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const valid = form.description.trim() && form.amount !== '' && !numberProblem(form.amount) && !numberProblem(form.quantity) && form.date

  const save = async () => {
    setSaving(true); setFormError('')
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v === '' ? null : v]))
    try {
      if (editing === 'new') await api.post(`/projects/${projectId}/actuals`, body)
      else await api.put(`/projects/${projectId}/actuals/${editing.id}`, body)
      setEditing(null); await load(); onChanged?.()
    } catch (err) { setFormError(err.response?.data?.error || 'Could not save the expense') } finally { setSaving(false) }
  }
  const remove = async (row) => {
    if (!(await confirm({ title: 'Remove expense', message: `Remove "${row.description}" (${formatPKR(row.amount)})? It stays in the history as removed.`, confirmLabel: 'Remove' }))) return
    await api.delete(`/projects/${projectId}/actuals/${row.id}`, { data: { reason: 'Removed from the dashboard' } })
    await load(); onChanged?.()
  }

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  const canRecord = data?.capabilities?.recordActuals
  const phaseName = (id) => phases.find((p) => p.id === id)?.name || '—'

  return (
    <Card
      title="Actual expenses"
      icon="receipt"
      subtitle="Labor paid, equipment hire, transport and anything else. Material deliveries logged under Materials (received × unit cost) are already counted - don't record them again here."
      actions={
        <>
          <label className="catalog__inactive"><input type="checkbox" checked={showVoided} onChange={(e) => setShowVoided(e.target.checked)} /> Show history</label>
          {canRecord && <Button size="sm" icon="plus" onClick={() => open(null)}>Record expense</Button>}
        </>
      }
      flush
    >
      {dialog}
      <Table loading={!data} hover={false} rows={data?.expenses || []} empty="No expenses recorded yet"
        rowClassName={(r) => (r.voidedAt ? 'est-voided' : undefined)}
        columns={[
          { key: 'date', header: 'Date', render: (r) => formatDate(r.date) },
          { key: 'description', header: 'Expense', render: (r) => (
            <span className="materials__stack">
              <strong>{r.description}{r.voidedAt && <> <Badge>{r.voidReason || 'Void'}</Badge></>}{r.replacesId && !r.voidedAt && <> <Badge variant="info">Edited</Badge></>}</strong>
              <span className="ds-caption">{humanize(r.category)} · {phaseName(r.phaseId)}{r.boqItem ? ` · ${r.boqItem.name}` : ''}{r.vendor ? ` · ${r.vendor}` : ''}</span>
            </span>
          ) },
          { key: 'amount', header: 'Amount', align: 'right', render: (r) => <span className="ds-num">{formatPKR(r.amount)}</span> },
          { key: 'by', header: 'Recorded by', render: (r) => r.createdBy || '—' },
          { key: 'act', header: '', align: 'right', render: (r) => canRecord && !r.voidedAt && (
            <div className="materials__actions">
              <Button size="sm" variant="ghost" icon="pencil" onClick={() => open(r)}>Edit</Button>
              <Button size="sm" variant="ghost" icon="trash-2" onClick={() => remove(r)}>Remove</Button>
            </div>
          ) },
        ]} />

      <Modal open={Boolean(editing)} title={editing === 'new' ? 'Record actual expense' : 'Edit expense'} onClose={() => !saving && setEditing(null)}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)} disabled={saving}>Cancel</Button><Button loading={saving} disabled={!valid} onClick={save}>Save</Button></>}>
        {editing !== 'new' && <p className="ds-caption">Saving keeps the original as history and records the corrected expense.</p>}
        {formError && <p className="ds-field__error" role="alert">{formError}</p>}
        <Grid columns={2}>
          <Select label="Category" value={form.category} onChange={set('category')}>{(data?.categories || []).map((c) => <option key={c} value={c}>{humanize(c)}</option>)}</Select>
          <Input label="Date" type="date" required value={form.date} onChange={set('date')} />
        </Grid>
        {form.category === 'MATERIAL' && <p className="ds-caption">Only for materials not logged as a delivery in the Materials panel.</p>}
        <Input label="Description" required maxLength={200} value={form.description} onChange={set('description')} placeholder="e.g. Mason team wages, week 3" />
        <Grid columns={3}>
          <Input label="Amount (PKR)" type="number" min="0" step="any" required value={form.amount} onChange={set('amount')} error={numberProblem(form.amount)} />
          <Input label="Quantity (optional)" type="number" min="0" step="any" value={form.quantity} onChange={set('quantity')} error={numberProblem(form.quantity)} />
          <Input label="Unit" maxLength={20} value={form.unit} onChange={set('unit')} />
        </Grid>
        <Grid columns={2}>
          <Select label="Phase" value={form.phaseId} onChange={set('phaseId')}><option value="">Not linked</option>{phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
          <Select label="BOQ item (optional)" value={form.boqItemId} onChange={set('boqItemId')}><option value="">Not linked</option>{lines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
        </Grid>
        <Input label="Vendor" maxLength={120} value={form.vendor} onChange={set('vendor')} />
        <Textarea label="Notes" maxLength={1000} rows={2} value={form.notes} onChange={set('notes')} />
      </Modal>
    </Card>
  )
}
