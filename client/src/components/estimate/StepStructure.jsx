import { useState } from 'react'
import { Button, Card, EmptyState, Icon, useConfirm } from '../ui'
import { ApproxBadge, Metric, NumField, SaveStatus, SelectField, TextField } from './fields'
import { toBody, toForm, useAutosave } from './useEstimate'
import { humanize } from '../../utils/format'

const TYPES = ['EXCAVATION', 'FOUNDATION', 'FOOTING', 'COLUMN', 'BEAM', 'SLAB', 'ROOF', 'STAIRCASE', 'OTHER']
const FIELDS = ['type', 'name', 'count', 'lengthFt', 'widthFt', 'depthFt', 'reinforcementKg', 'notes']
const DEPTH_LABEL = { SLAB: 'Thickness', ROOF: 'Thickness', COLUMN: 'Height', EXCAVATION: 'Depth', FOOTING: 'Depth', FOUNDATION: 'Depth' }

function ComponentRow({ c, update, onDelete, canEdit }) {
  const [form, setForm] = useState(() => toForm(c, FIELDS))
  const [saved, setSaved] = useState(c)
  const { status, error } = useAutosave(form, async (f) => setSaved(await update(c.id, { ...toBody(f), count: f.count === '' ? 1 : Number(f.count) })), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <div className="est-item">
      <div className="est-item__grid est-item__grid--structure">
        <SelectField label="Type" value={form.type} onChange={set('type')} options={TYPES.map((t) => ({ value: t, label: humanize(t) }))} disabled={!canEdit} />
        <TextField label="Name" value={form.name} maxLength={80} onChange={set('name')} disabled={!canEdit} />
        <NumField label="Count" integer min={1} max={10000} value={form.count} onChange={set('count')} disabled={!canEdit} />
        <NumField label="Length" unit="ft" value={form.lengthFt} onChange={set('lengthFt')} disabled={!canEdit} />
        <NumField label="Width" unit="ft" value={form.widthFt} onChange={set('widthFt')} disabled={!canEdit} />
        <NumField label={DEPTH_LABEL[form.type] || 'Depth'} unit="ft" value={form.depthFt} onChange={set('depthFt')} disabled={!canEdit} />
        {form.type !== 'EXCAVATION' && (
          <NumField label="Reinforcement" unit="kg" value={form.reinforcementKg} onChange={set('reinforcementKg')} disabled={!canEdit} hint="From drawings, if known" />
        )}
        <TextField label="Notes" value={form.notes} maxLength={1000} onChange={set('notes')} disabled={!canEdit} />
      </div>
      <div className="est-item__foot">
        <Metric label={form.type === 'EXCAVATION' ? 'Excavation volume' : 'Concrete volume'} value={saved.volumeCft} unit="cft" />
        <SaveStatus status={status} error={error} />
        {canEdit && <Button size="sm" variant="ghost" icon="trash-2" onClick={() => onDelete(c)}>Delete</Button>}
      </div>
    </div>
  )
}

export default function StepStructure({ est, canEdit }) {
  const { data } = est
  const { confirm, dialog } = useConfirm()
  const [type, setType] = useState('FOOTING')
  const [error, setError] = useState('')

  const add = async () => {
    setError('')
    const n = data.structure.filter((c) => c.type === type).length + 1
    try {
      await est.create('structure', 'structure', { type, name: `${humanize(type)} ${n}`, count: 1 })
    } catch (err) {
      setError(err.response?.data?.error || 'Could not add the component')
    }
  }
  const remove = async (c) => {
    if (!(await confirm({ title: 'Delete component', message: `Delete ${c.name}?`, confirmLabel: 'Delete' }))) return
    await est.remove('structure', 'structure', c.id)
  }

  return (
    <div className="est-step">
      {dialog}
      <Card
        title="Architecture & structural details"
        icon="ruler"
        subtitle="Enter structural measurements from drawings. Suggested concrete and steel quantities are approximate - a structural engineer's BOQ always wins."
        actions={canEdit && (
          <div className="est-add">
            <select className="ds-select est-add__select" aria-label="Component type" value={type} onChange={(e) => setType(e.target.value)}>
              {TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </select>
            <Button size="sm" icon="plus" onClick={add}>Add component</Button>
          </div>
        )}
      >
        <div className="est-note"><ApproxBadge /> <span className="ds-caption">Steel is estimated from volume only when you leave reinforcement blank.</span></div>
        {error && <p className="ds-field__error" role="alert"><Icon name="circle-alert" size={14} />{error}</p>}
        {data.structure.length === 0 ? (
          <EmptyState compact icon="ruler" title="No structural components" message="Optional. Add excavation, footings, columns, beams, slabs, roof and staircase, or skip straight to the BOQ and enter quantities directly." />
        ) : (
          data.structure.map((c) => <ComponentRow key={c.id} c={c} update={(id, body) => est.update('structure', 'structure', id, body)} onDelete={remove} canEdit={canEdit} />)
        )}
      </Card>
    </div>
  )
}
