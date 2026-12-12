import { useCallback, useEffect, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, Collapsible, EmptyState, ErrorState, Icon, Skeleton, useConfirm } from '../ui'
import { SaveStatus } from './fields'
import { TotalsPanel } from './StepBoq'
import { numberProblem, useAutosave } from './useEstimate'
import { formatPKR, humanize } from '../../utils/format'

/**
 * One editable row in a cost table. `fields` describe the inputs; the total
 * shown is always the server's (preview while typing is not needed: totals
 * are simple and the save is quick).
 */
function CostRow({ row, fields, path, projectId, canEdit, phases, onSaved, onDelete, totalLabel = 'Total' }) {
  const init = () => Object.fromEntries(fields.map((f) => [f.key, row[f.key] === null || row[f.key] === undefined ? '' : String(row[f.key])]))
  const [form, setForm] = useState(init)
  const [saved, setSaved] = useState(row)
  const invalid = fields.some((f) => (f.type === 'number' && numberProblem(form[f.key], { max: f.max, integer: f.integer })) || (f.required && form[f.key] === ''))
  const { status, error } = useAutosave(form, async (f) => {
    const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === '' ? null : fields.find((x) => x.key === k)?.integer ? Number(v) : v]))
    const res = await api.patch(`/projects/${projectId}/costs/${path}/${row.id}`, body)
    setSaved(res.data.item)
    onSaved(res.data.item, res.data.totals)
  }, { enabled: canEdit && !invalid })
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const show = (f) => (f.hidden ? f.hidden(form) : false)
  return (
    <tr>
      {fields.map((f) => (
        <td key={f.key} className={f.type === 'number' ? 'boq-num' : undefined}>
          {show(f) ? <span className="ds-muted">—</span> : !canEdit ? (
            <span>{f.options ? (f.options.find((o) => o.value === form[f.key])?.label || '—') : form[f.key] || '—'}</span>
          ) : f.options ? (
            <select className="ds-select boq-input" aria-label={f.label} value={form[f.key]} onChange={set(f.key)}>
              {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ) : (
            <input className={`ds-input boq-input${f.type === 'number' && numberProblem(form[f.key], { max: f.max, integer: f.integer }) ? ' ds-input--error' : ''}`}
              aria-label={f.label} type={f.type === 'number' ? 'number' : 'text'} min={f.type === 'number' ? 0 : undefined} step={f.integer ? 1 : 'any'}
              maxLength={f.maxLength} value={form[f.key]} onChange={set(f.key)} />
          )}
        </td>
      ))}
      <td className="boq-num ds-num boq-amount">{formatPKR(saved.total ?? saved.amount)}</td>
      <td className="boq-col-actions">
        {canEdit && <Button size="sm" variant="ghost" icon="trash-2" aria-label={`Delete ${totalLabel}`} onClick={() => onDelete(row)} />}
        <SaveStatus status={invalid && canEdit ? 'error' : status} error={invalid && canEdit ? 'Check the values' : error} />
      </td>
    </tr>
  )
}

function CostTable({ title, icon, subtitle, path, rows, fields, projectId, canEdit, phases, onChanged, newRow, emptyText, total }) {
  const { confirm, dialog } = useConfirm()
  const [error, setError] = useState('')
  const add = async () => {
    setError('')
    try {
      const res = await api.post(`/projects/${projectId}/costs/${path}`, newRow())
      onChanged(path, res.data.item, res.data.totals)
    } catch (err) { setError(err.response?.data?.error || 'Could not add the row') }
  }
  const remove = async (row) => {
    if (!(await confirm({ title: `Delete ${title.toLowerCase()} row`, message: `Delete this row (${formatPKR(row.total ?? row.amount)})?`, confirmLabel: 'Delete' }))) return
    const res = await api.delete(`/projects/${projectId}/costs/${path}/${row.id}`)
    onChanged(path, { id: row.id, _deleted: true }, res.data.totals)
  }
  return (
    <Collapsible title={title} icon={icon} subtitle={`${subtitle} · ${rows.length} row(s) · ${formatPKR(total)}`}
      actions={canEdit && <Button size="sm" variant="secondary" icon="plus" onClick={add}>Add</Button>}>
      {dialog}
      {error && <p className="ds-field__error" role="alert"><Icon name="circle-alert" size={14} />{error}</p>}
      {rows.length === 0 ? <EmptyState compact icon={icon} title="Nothing added" message={emptyText} /> : (
        <div className="ds-table-wrap boq-wrap">
          <table className="ds-table boq-table">
            <thead><tr>{fields.map((f) => <th key={f.key} scope="col" className={f.type === 'number' ? 'ds-align-right' : undefined}>{f.label}</th>)}<th scope="col" className="ds-align-right">Total</th><th scope="col"><span className="ds-visually-hidden">Actions</span></th></tr></thead>
            <tbody>
              {rows.map((r) => <CostRow key={r.id} row={r} fields={fields} path={path} projectId={projectId} canEdit={canEdit} phases={phases} onSaved={(item, totals) => onChanged(path, item, totals)} onDelete={remove} totalLabel={title} />)}
            </tbody>
            <tfoot><tr className="boq-subtotal"><td colSpan={fields.length}>Total · {title}</td><td className="boq-num ds-num">{formatPKR(total)}</td><td /></tr></tfoot>
          </table>
        </div>
      )}
    </Collapsible>
  )
}

function PhaseTasks({ phase, projectId, canEdit, onChange }) {
  const [name, setName] = useState('')
  const toggle = async (t) => { const r = await api.patch(`/projects/${projectId}/costs/phases/${phase.id}/tasks/${t.id}`, { isDone: !t.isDone }); onChange(phase.id, phase.tasks.map((x) => (x.id === t.id ? r.data : x))) }
  const add = async (e) => {
    e.preventDefault()
    if (!name.trim()) return
    const r = await api.post(`/projects/${projectId}/costs/phases/${phase.id}/tasks`, { name })
    setName(''); onChange(phase.id, [...phase.tasks, r.data])
  }
  const remove = async (t) => { await api.delete(`/projects/${projectId}/costs/phases/${phase.id}/tasks/${t.id}`); onChange(phase.id, phase.tasks.filter((x) => x.id !== t.id)) }
  const done = phase.tasks.filter((t) => t.isDone).length
  return (
    <Collapsible title={phase.name} subtitle={`${done} of ${phase.tasks.length} tasks done · ${humanize(phase.status)}`} icon="clipboard-list" defaultOpen={false}>
      <ul className="est-tasks">
        {phase.tasks.map((t) => (
          <li key={t.id}>
            <label><input type="checkbox" checked={t.isDone} disabled={!canEdit} onChange={() => toggle(t)} /> <span className={t.isDone ? 'est-tasks__done' : undefined}>{t.name}</span></label>
            {t.isCustom && <Badge>Custom</Badge>}
            {canEdit && t.isCustom && <Button size="sm" variant="ghost" icon="x" aria-label={`Remove ${t.name}`} onClick={() => remove(t)} />}
          </li>
        ))}
      </ul>
      {canEdit && (
        <form className="est-tasks__add" onSubmit={add}>
          <input className="ds-input" aria-label={`New task for ${phase.name}`} placeholder="Add a custom task" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" size="sm" variant="secondary" icon="plus" disabled={!name.trim()}>Add task</Button>
        </form>
      )}
    </Collapsible>
  )
}

export default function StepCosts({ projectId }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const load = useCallback(async () => {
    setError('')
    try { setData((await api.get(`/projects/${projectId}/costs`)).data) } catch (err) { setError(err.response?.data?.error || 'Failed to load costs') }
  }, [projectId])
  useEffect(() => { load() }, [load])

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!data) return <Card><Skeleton lines={6} height={22} /></Card>
  const canEdit = Boolean(data.capabilities?.editEstimate)
  const phaseOptions = data.phases.map((p) => ({ value: p.id, label: p.name }))
  const grey = data.phases.find((p) => p.type === 'GREY_STRUCTURE')?.id || data.phases[0]?.id
  const arch = data.phases.find((p) => p.type === 'ARCHITECTURE_PLANNING')?.id || grey
  const onChanged = (path, item, totals) => setData((d) => {
    const key = { labor: 'labor', equipment: 'equipment', expenses: 'expenses' }[path]
    const list = item._deleted ? d[key].filter((r) => r.id !== item.id) : d[key].some((r) => r.id === item.id) ? d[key].map((r) => (r.id === item.id ? item : r)) : [...d[key], item]
    return { ...d, [key]: list, totals }
  })
  const sum = (rows, k) => rows.reduce((s, r) => s + Number(r[k] || 0), 0)

  return (
    <div className="est-step">
      <div className="boq-layout">
        <div className="boq-main">
          <CostTable
            title="Labor" icon="hammer" subtitle="Workers × daily wage × days" path="labor" rows={data.labor} projectId={projectId} canEdit={canEdit} phases={data.phases} onChanged={onChanged}
            total={sum(data.labor, 'total')} emptyText="Masons, helpers, carpenters, electricians, plumbers, painters, steel fixers, tile installers…"
            newRow={() => ({ phaseId: grey, trade: 'MASON', workers: 1, dailyWage: 0, days: 1 })}
            fields={[
              { key: 'trade', label: 'Trade', options: data.trades.map((t) => ({ value: t, label: humanize(t) })) },
              { key: 'description', label: 'Description', maxLength: 200 },
              { key: 'workers', label: 'Workers', type: 'number', integer: true, required: true, max: 100000 },
              { key: 'dailyWage', label: 'Daily wage (PKR)', type: 'number', required: true },
              { key: 'days', label: 'Days', type: 'number', required: true, max: 100000 },
              { key: 'phaseId', label: 'Phase', options: phaseOptions },
            ]}
          />
          <CostTable
            title="Machinery & equipment" icon="truck" subtitle="Rental: qty × days × daily rate · Purchase: qty × price" path="equipment" rows={data.equipment} projectId={projectId} canEdit={canEdit} phases={data.phases} onChanged={onChanged}
            total={sum(data.equipment, 'total')} emptyText="Excavator, concrete mixer, scaffolding, shuttering, water pump…"
            newRow={() => ({ phaseId: grey, name: 'Concrete mixer', mode: 'RENTAL', quantity: 1, durationDays: 1, dailyRate: 0 })}
            fields={[
              { key: 'name', label: 'Equipment', maxLength: 120, required: true },
              { key: 'mode', label: 'Type', options: [{ value: 'RENTAL', label: 'Rental' }, { value: 'PURCHASE', label: 'Purchase' }] },
              { key: 'quantity', label: 'Qty', type: 'number', max: 100000 },
              { key: 'durationDays', label: 'Days', type: 'number', max: 100000, hidden: (f) => f.mode === 'PURCHASE' },
              { key: 'dailyRate', label: 'Daily rate', type: 'number', hidden: (f) => f.mode === 'PURCHASE' },
              { key: 'fixedPrice', label: 'Price', type: 'number', hidden: (f) => f.mode !== 'PURCHASE' },
              { key: 'phaseId', label: 'Phase', options: phaseOptions },
            ]}
          />
          <CostTable
            title="Other expenses" icon="receipt" subtitle="Transport, site preparation, utilities, design…" path="expenses" rows={data.expenses} projectId={projectId} canEdit={canEdit} phases={data.phases} onChanged={onChanged}
            total={sum(data.expenses, 'amount')} emptyText="Transportation, loading/unloading, delivery, site preparation, utilities, waste disposal, drawings, soil testing, survey, consultation…"
            newRow={() => ({ phaseId: arch, category: 'DRAWINGS', description: 'Architectural drawings', amount: 0 })}
            fields={[
              { key: 'category', label: 'Category', options: data.expenseCategories.map((c) => ({ value: c, label: humanize(c) })) },
              { key: 'description', label: 'Description', maxLength: 200, required: true },
              { key: 'amount', label: 'Amount (PKR)', type: 'number', required: true },
              { key: 'phaseId', label: 'Phase', options: phaseOptions },
            ]}
          />
          <Card title="Phase tasks" icon="clipboard-list" subtitle="Default work items per phase (no prices). Tick them off as work completes and add your own.">
            {data.phases.map((p) => <PhaseTasks key={p.id} phase={p} projectId={projectId} canEdit={canEdit} onChange={(id, tasks) => setData((d) => ({ ...d, phases: d.phases.map((x) => (x.id === id ? { ...x, tasks } : x)) }))} />)}
          </Card>
        </div>
        <aside className="boq-aside"><TotalsPanel totals={data.totals} /></aside>
      </div>
    </div>
  )
}
