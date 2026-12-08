import { useCallback, useEffect, useMemo, useState } from 'react'
import api from '../../api/axios'
import { Badge, Button, Card, Collapsible, EmptyState, ErrorState, Icon, Input, Modal, Select, Skeleton, Table, useConfirm } from '../ui'
import { SaveStatus } from './fields'
import { numberProblem, useAutosave } from './useEstimate'
import { formatPKR, formatPKR2, formatPct, formatQty, humanize, toNumber } from '../../utils/format'

const SOURCE_BADGE = { RULE_GENERATED: { label: 'Suggested', variant: 'info' }, IMPORTED: { label: 'Imported', variant: 'neutral' } }
// Instant preview while typing; the saved figure always comes back from the server.
const preview = (q, w, r) => {
  const qty = toNumber(q) || 0
  const total = qty * (1 + (toNumber(w) || 0) / 100)
  return { total, amount: total * (toNumber(r) || 0) }
}

const formOf = (item) => ({
  name: item.name, category: item.category, unit: item.unit, quantity: String(item.quantity), wastagePct: String(item.wastagePct),
  rate: String(item.rate), supplier: item.supplier || '', notes: item.notes || '', phaseId: item.phaseId,
})

function BoqRow({ item, phases, categories, canEdit, onSaved, onDuplicate, onDelete, projectId }) {
  const [form, setForm] = useState(() => formOf(item))
  const [saved, setSaved] = useState(item)
  const invalid = numberProblem(form.quantity) || numberProblem(form.wastagePct, { max: 100 }) || numberProblem(form.rate) || !form.name.trim() || !form.unit.trim() || form.quantity === '' || form.rate === ''
  const save = async (f) => {
    const body = { ...f, supplier: f.supplier || null, notes: f.notes || null }
    // Only send the rate when it was actually edited, so a catalog line stays unlocked.
    if (String(f.rate) === String(saved.rate)) delete body.rate
    const res = await api.patch(`/projects/${projectId}/boq/${item.id}`, body)
    setSaved(res.data.item)
    setForm((cur) => ({ ...cur, rate: String(res.data.item.rate) }))
    onSaved(res.data.item, res.data.totals)
  }
  const { status, error, markSaved } = useAutosave(form, save, { enabled: canEdit && !invalid })
  // The server changed this line elsewhere (re-priced, suggestions applied):
  // take its values without saving them back.
  useEffect(() => {
    if (item.updatedAt !== saved.updatedAt) {
      const next = formOf(item)
      markSaved(next)
      setForm(next)
      setSaved(item)
    }
  }, [item]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const p = preview(form.quantity, form.wastagePct, form.rate)
  const useCatalogPrice = async () => {
    const res = await api.patch(`/projects/${projectId}/boq/${item.id}`, { rateLocked: false })
    setSaved(res.data.item)
    setForm((cur) => ({ ...cur, rate: String(res.data.item.rate) }))
    onSaved(res.data.item, res.data.totals)
  }
  const src = SOURCE_BADGE[saved.source]
  const cell = (k, { label, ...props } = {}) => (canEdit
    ? <input className="ds-input boq-input" aria-label={`${label || k} for ${form.name}`} value={form[k]} onChange={set(k)} {...props} />
    : <span>{form[k] || '—'}</span>)

  return (
    <tr className={invalid ? 'boq-row--invalid' : undefined}>
      <td className="boq-col-item">
        {cell('name', { label: 'Item', maxLength: 160 })}
        <div className="boq-badges">
          {src && <Badge variant={src.variant}>{src.label}</Badge>}
          {saved.isOverridden && <Badge variant="warning" icon="pencil">Edited</Badge>}
          {saved.isApproximate && <Badge variant="warning" icon="triangle-alert">Approximate</Badge>}
          {saved.catalogItemId && (saved.rateLocked
            ? <Badge icon="lock">Custom rate</Badge>
            : <Badge variant="success" icon="tag">Catalog price</Badge>)}
          {canEdit && saved.catalogItemId && saved.rateLocked && <button type="button" className="auth-link-button boq-link" onClick={useCatalogPrice}>Use catalog price</button>}
        </div>
      </td>
      <td className="boq-col-cat">{canEdit
        ? <input className="ds-input boq-input" list="boq-categories" aria-label={`Category for ${form.name}`} value={form.category} onChange={set('category')} />
        : humanize(form.category)}</td>
      <td className="boq-col-unit">{cell('unit', { label: 'Unit', maxLength: 20 })}</td>
      <td className="boq-num">{cell('quantity', { label: 'Required quantity', type: 'number', min: 0, step: 'any', inputMode: 'decimal' })}</td>
      <td className="boq-num boq-col-pct">{cell('wastagePct', { label: 'Wastage %', type: 'number', min: 0, max: 100, step: 'any', inputMode: 'decimal' })}</td>
      <td className="boq-num ds-num">{formatQty(status === 'idle' || status === 'saved' ? saved.totalQuantity : p.total)}</td>
      <td className="boq-num">{cell('rate', { label: 'Rate', type: 'number', min: 0, step: 'any', inputMode: 'decimal' })}</td>
      <td className="boq-num ds-num boq-amount">{formatPKR(status === 'idle' || status === 'saved' ? saved.amount : p.amount)}</td>
      <td>{cell('supplier', { label: 'Supplier', maxLength: 120 })}</td>
      <td>{cell('notes', { label: 'Notes', maxLength: 2000, title: form.notes })}</td>
      <td className="boq-col-actions">
        {canEdit && (
          <div className="boq-actions">
            <select className="ds-select boq-phase" aria-label={`Phase for ${form.name}`} value={form.phaseId} onChange={set('phaseId')}>
              {phases.map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
            </select>
            <Button size="sm" variant="ghost" icon="copy" aria-label={`Duplicate ${form.name}`} onClick={() => onDuplicate(item)} />
            <Button size="sm" variant="ghost" icon="trash-2" aria-label={`Delete ${form.name}`} onClick={() => onDelete(item)} />
          </div>
        )}
        <SaveStatus status={invalid && canEdit ? 'error' : status} error={invalid && canEdit ? 'Check the highlighted values' : error} />
      </td>
    </tr>
  )
}

function CatalogPicker({ open, onClose, projectId, phases, onAdded }) {
  const [items, setItems] = useState(null)
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState(null)
  const [form, setForm] = useState({ quantity: '', wastagePct: '0', phaseId: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setChosen(null); setQuery(''); setError('')
    api.get(`/projects/${projectId}/prices`).then((r) => setItems(r.data)).catch(() => setItems([]))
  }, [open, projectId])
  const visible = (items || []).filter((i) => !query.trim() || `${i.name} ${i.category}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 40)
  const pick = (i) => {
    setChosen(i)
    const grey = phases.find((p) => p.type === 'GREY_STRUCTURE')
    const finishing = phases.find((p) => p.type === 'FINISHING')
    const finishCats = ['TILES', 'PAINT', 'DOORS', 'WINDOWS', 'GLASS', 'ALUMINUM', 'SWITCHES_SOCKETS', 'FIXTURES', 'WOOD']
    setForm({ quantity: '', wastagePct: '0', phaseId: (finishCats.includes(i.category) ? finishing : grey)?.id || phases[0]?.id })
  }
  const add = async () => {
    setSaving(true); setError('')
    try {
      const res = await api.post(`/projects/${projectId}/boq`, { catalogItemId: chosen.id, name: chosen.name, category: chosen.category, unit: chosen.unit, ...form })
      onAdded(res.data.item, res.data.totals)
      onClose()
    } catch (err) {
      setError(err.response?.data?.error || 'Could not add the line')
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal open={open} title={chosen ? `Add ${chosen.name}` : 'Add material from the catalog'} onClose={onClose}
      footer={chosen
        ? <><Button variant="ghost" onClick={() => setChosen(null)}>Back</Button><Button loading={saving} disabled={form.quantity === '' || !!numberProblem(form.quantity) || !!numberProblem(form.wastagePct, { max: 100 })} onClick={add}>Add line</Button></>
        : <Button variant="ghost" onClick={onClose}>Cancel</Button>}>
      {!chosen ? (
        <>
          <Input label="Search materials" icon="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="cement, steel, tiles…" autoFocus />
          {items === null ? <Skeleton lines={4} height={18} /> : visible.length === 0 ? <EmptyState compact icon="tag" title="No match" message="Add custom materials from the Material catalog page." /> : (
            <ul className="boq-picker">
              {visible.map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => pick(i)}>
                    <span><strong>{i.name}</strong><span className="ds-caption">{humanize(i.category)} · per {i.unit}</span></span>
                    <span className="ds-num">{formatPKR2(i.effectivePrice)}{i.priceSource === 'OVERRIDE' && <Badge>Project price</Badge>}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          {error && <p className="ds-field__error" role="alert">{error}</p>}
          <p>Rate: <strong className="ds-num">{formatPKR2(chosen.effectivePrice)}</strong> per {chosen.unit} ({chosen.priceSource === 'OVERRIDE' ? 'project price' : 'catalog price'}). It follows future price changes unless you type a different rate on the line.</p>
          <Input label={`Required quantity (${chosen.unit})`} type="number" min="0" step="any" required value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} error={numberProblem(form.quantity)} />
          <Input label="Wastage %" type="number" min="0" max="100" step="any" value={form.wastagePct} onChange={(e) => setForm((f) => ({ ...f, wastagePct: e.target.value }))} error={numberProblem(form.wastagePct, { max: 100 })} hint="Applied once to this line" />
          <Select label="Phase" value={form.phaseId} onChange={(e) => setForm((f) => ({ ...f, phaseId: e.target.value }))}>
            {phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </>
      )}
    </Modal>
  )
}

function CustomLineModal({ open, onClose, projectId, phases, categories, onAdded }) {
  const empty = { name: '', category: 'OTHER', unit: 'lot', quantity: '1', wastagePct: '0', rate: '', phaseId: '', supplier: '', notes: '' }
  const [form, setForm] = useState(empty)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (open) { setForm({ ...empty, phaseId: phases.find((p) => p.type === 'GREY_STRUCTURE')?.id || phases[0]?.id }); setError('') } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const valid = form.name.trim() && form.unit.trim() && form.category.trim() && form.rate !== '' && !numberProblem(form.rate) && !numberProblem(form.quantity) && form.quantity !== '' && !numberProblem(form.wastagePct, { max: 100 })
  const add = async () => {
    setSaving(true); setError('')
    try {
      const res = await api.post(`/projects/${projectId}/boq`, { ...form, supplier: form.supplier || null, notes: form.notes || null })
      onAdded(res.data.item, res.data.totals)
      onClose()
    } catch (err) { setError(err.response?.data?.error || 'Could not add the line') } finally { setSaving(false) }
  }
  return (
    <Modal open={open} title="Add custom BOQ line" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={saving} disabled={!valid} onClick={add}>Add line</Button></>}>
      {error && <p className="ds-field__error" role="alert">{error}</p>}
      <Input label="Item" required maxLength={160} value={form.name} onChange={set('name')} placeholder="e.g. Site boundary gate" />
      <div className="ds-grid ds-grid--2">
        <Input label="Category" required list="boq-categories" maxLength={40} value={form.category} onChange={set('category')} hint="Pick one or type a new category" />
        <Input label="Unit" required maxLength={20} value={form.unit} onChange={set('unit')} />
        <Input label="Required quantity" type="number" min="0" step="any" required value={form.quantity} onChange={set('quantity')} error={numberProblem(form.quantity)} />
        <Input label="Wastage %" type="number" min="0" max="100" step="any" value={form.wastagePct} onChange={set('wastagePct')} error={numberProblem(form.wastagePct, { max: 100 })} />
        <Input label="Rate (PKR per unit)" type="number" min="0" step="any" required value={form.rate} onChange={set('rate')} error={numberProblem(form.rate)} />
        <Select label="Phase" value={form.phaseId} onChange={set('phaseId')}>{phases.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
      </div>
      <Input label="Supplier (optional)" maxLength={120} value={form.supplier} onChange={set('supplier')} />
    </Modal>
  )
}

const ACTION_BADGE = { NEW: ['New', 'success'], UPDATE: ['Will update', 'info'], UNCHANGED: ['No change', 'neutral'], KEPT: ['Your edit kept', 'warning'], OBSOLETE: ['No longer produced', 'danger'] }

function SuggestionsModal({ open, onClose, projectId, onApplied }) {
  const [plan, setPlan] = useState(null)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState({}) // key -> { accept: bool, quantity }
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    setPlan(null); setError('')
    api.get(`/projects/${projectId}/boq/suggestions`).then((r) => {
      setPlan(r.data.plan)
      setChoice(Object.fromEntries(r.data.plan.map((p) => [p.generationKey, { accept: p.action === 'NEW' || p.action === 'UPDATE', quantity: p.quantity }])))
    }).catch((err) => setError(err.response?.data?.error || 'Could not build suggestions'))
  }, [open, projectId])
  const set = (key, patch) => setChoice((c) => ({ ...c, [key]: { ...c[key], ...patch } }))
  const apply = async () => {
    setSaving(true); setError('')
    try {
      const accept = plan.filter((p) => ['NEW', 'UPDATE', 'UNCHANGED'].includes(p.action) && choice[p.generationKey]?.accept)
        .map((p) => ({ generationKey: p.generationKey, quantity: choice[p.generationKey].quantity }))
      const removeObsolete = plan.filter((p) => p.action === 'OBSOLETE' && choice[p.generationKey]?.accept).map((p) => p.generationKey)
      const res = await api.post(`/projects/${projectId}/boq/suggestions/apply`, { accept, removeObsolete }, { timeout: 60000 })
      onApplied(res.data)
      onClose()
    } catch (err) { setError(err.response?.data?.error || 'Could not apply the suggestions') } finally { setSaving(false) }
  }
  const actionable = (plan || []).filter((p) => p.action !== 'KEPT')
  return (
    <Modal open={open} title="Suggested BOQ from rooms, walls and structure" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Discard</Button><Button icon="check" loading={saving} disabled={!plan || actionable.length === 0} onClick={apply}>Apply selected</Button></>}>
      <p className="ds-muted">Quantities come from your inputs and the editable Estimation rules. Review each line: untick to discard it, or change the quantity before accepting (it is then kept as your edit). Lines you already edited are never overwritten.</p>
      {error && <ErrorState compact message={error} />}
      {!plan && !error && <Skeleton lines={5} height={18} />}
      {plan && plan.length === 0 && <EmptyState compact icon="calculator" title="Nothing to suggest yet" message="Add rooms with dimensions, walls or structural components first - or enter BOQ lines directly." />}
      {plan && plan.length > 0 && (
        <div className="boq-suggest">
          {plan.map((p) => {
            const [label, variant] = ACTION_BADGE[p.action]
            const c = choice[p.generationKey] || {}
            return (
              <div key={p.generationKey} className={`boq-suggest__row${p.action === 'KEPT' ? ' is-kept' : ''}`}>
                <label className="boq-suggest__pick">
                  <input type="checkbox" disabled={p.action === 'KEPT'} checked={Boolean(c.accept)} onChange={(e) => set(p.generationKey, { accept: e.target.checked })} />
                  <span>
                    <strong>{p.name}</strong> <Badge variant={variant}>{p.action === 'OBSOLETE' ? 'Remove line' : label}</Badge>
                    {p.isApproximate && <Badge variant="warning" icon="triangle-alert">Approximate, verify with structural engineer</Badge>}
                    <span className="ds-caption boq-suggest__note">{p.notes}</span>
                  </span>
                </label>
                {p.action !== 'OBSOLETE' && p.action !== 'KEPT' && (
                  <div className="boq-suggest__qty">
                    <input className="ds-input boq-input" type="number" min="0" step="any" aria-label={`Quantity for ${p.name}`} value={c.quantity ?? ''} onChange={(e) => set(p.generationKey, { quantity: e.target.value })} />
                    <span className="ds-caption">{p.unit} · +{formatPct(p.wastagePct)} wastage · {p.catalogItemName ? `${formatPKR2(p.rate)}/${p.unit}` : 'no catalog price (rate 0)'}</span>
                    {p.currentQuantity !== null && <span className="ds-caption">Current: {formatQty(p.currentQuantity)}</span>}
                  </div>
                )}
                {p.action === 'KEPT' && <span className="ds-caption">Your quantity {formatQty(p.currentQuantity)} stays (suggested {formatQty(p.quantity)}).</span>}
              </div>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

function ProjectPricesModal({ open, onClose, projectId, canEdit, onChanged }) {
  const [items, setItems] = useState(null)
  const [query, setQuery] = useState('')
  const [drafts, setDrafts] = useState({})
  const [busy, setBusy] = useState(null)
  const load = useCallback(() => api.get(`/projects/${projectId}/prices`).then((r) => setItems(r.data)), [projectId])
  useEffect(() => { if (open) { setItems(null); setDrafts({}); load() } }, [open, load])
  const save = async (i, price) => {
    setBusy(i.id)
    try {
      if (price === null) await api.delete(`/projects/${projectId}/prices/${i.id}`)
      else await api.put(`/projects/${projectId}/prices/${i.id}`, { price })
      await load(); setDrafts((d) => ({ ...d, [i.id]: undefined })); onChanged()
    } finally { setBusy(null) }
  }
  const visible = (items || []).filter((i) => !query.trim() || i.name.toLowerCase().includes(query.trim().toLowerCase()))
  return (
    <Modal open={open} title="Project prices" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
      <p className="ds-muted">A project price applies to this project only and never changes the company catalog. Catalog-linked BOQ lines re-price at once.</p>
      <Input label="Search" icon="search" value={query} onChange={(e) => setQuery(e.target.value)} />
      {!items ? <Skeleton lines={4} height={18} /> : (
        <Table hover={false} rows={visible.slice(0, 60)} columns={[
          { key: 'name', header: 'Material', render: (i) => <span className="materials__stack"><strong>{i.name}</strong><span className="ds-caption">Catalog {formatPKR2(i.currentPrice)}/{i.unit}</span></span> },
          { key: 'price', header: 'Project price', align: 'right', render: (i) => (canEdit
            ? <input className="ds-input boq-input" type="number" min="0" step="any" aria-label={`Project price for ${i.name}`} value={drafts[i.id] ?? (i.priceSource === 'OVERRIDE' ? i.effectivePrice : '')} placeholder="Catalog" onChange={(e) => setDrafts((d) => ({ ...d, [i.id]: e.target.value }))} />
            : (i.priceSource === 'OVERRIDE' ? formatPKR2(i.effectivePrice) : <span className="ds-muted">Catalog</span>)) },
          { key: 'act', header: '', align: 'right', render: (i) => canEdit && (
            <div className="materials__actions">
              {drafts[i.id] !== undefined && drafts[i.id] !== '' && !numberProblem(drafts[i.id]) && <Button size="sm" loading={busy === i.id} onClick={() => save(i, drafts[i.id])}>Save</Button>}
              {i.priceSource === 'OVERRIDE' && <Button size="sm" variant="ghost" loading={busy === i.id} onClick={() => save(i, null)}>Use catalog</Button>}
            </div>
          ) },
        ]} />
      )}
    </Modal>
  )
}

/** Totals panel - every figure from the server's working totals. */
export function TotalsPanel({ totals, title = 'Working totals', children }) {
  if (!totals) return null
  const rows = [['Materials', totals.materialTotal], ['Labor', totals.laborTotal], ['Machinery', totals.machineryTotal], ['Transport', totals.transportTotal], ['Other', totals.otherTotal]]
  return (
    <Card title={title} icon="calculator" className="boq-totals">
      <dl className="boq-totals__list">
        {rows.map(([l, v]) => <div key={l}><dt>{l}</dt><dd className="ds-num">{formatPKR(v)}</dd></div>)}
        <div className="boq-totals__sub"><dt>Subtotal</dt><dd className="ds-num">{formatPKR(totals.subtotal)}</dd></div>
        <div><dt>Contingency ({formatPct(totals.contingencyPct)})</dt><dd className="ds-num">{formatPKR(totals.contingencyAmount)}</dd></div>
        <div><dt>Tax ({formatPct(totals.taxPct)})</dt><dd className="ds-num">{formatPKR(totals.taxAmount)}</dd></div>
        <div className="boq-totals__grand"><dt>Estimated total</dt><dd className="ds-num">{formatPKR(totals.grandTotal)}</dd></div>
      </dl>
      {children}
    </Card>
  )
}

export default function StepBoq({ projectId, saveSettings }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [modal, setModal] = useState(null) // catalog | custom | suggest | prices
  const [benchmark, setBenchmark] = useState('')
  const { confirm, dialog } = useConfirm()

  const load = useCallback(async () => {
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/boq`)
      setData(res.data)
      setBenchmark(res.data.settings.benchmarkCostPerSqft ?? '')
    } catch (err) { setError(err.response?.data?.error || 'Failed to load the BOQ') }
  }, [projectId])
  useEffect(() => { load() }, [load])

  const upsert = (item, totals) => setData((d) => ({ ...d, totals, items: item ? (d.items.some((i) => i.id === item.id) ? d.items.map((i) => (i.id === item.id ? item : i)) : [...d.items, item]) : d.items }))
  const duplicate = async (item) => { const r = await api.post(`/projects/${projectId}/boq/${item.id}/duplicate`); upsert(r.data.item, r.data.totals) }
  const remove = async (item) => {
    if (!(await confirm({ title: 'Delete BOQ line', message: `Delete "${item.name}" (${formatPKR(item.amount)})?`, confirmLabel: 'Delete line' }))) return
    const r = await api.delete(`/projects/${projectId}/boq/${item.id}`)
    setData((d) => ({ ...d, totals: r.data.totals, items: d.items.filter((i) => i.id !== item.id) }))
  }
  const saveBenchmark = async () => {
    if (numberProblem(benchmark)) return
    await saveSettings({ benchmarkCostPerSqft: benchmark === '' ? null : benchmark })
    await load()
  }

  const groups = useMemo(() => {
    if (!data) return []
    const q = query.trim().toLowerCase()
    const items = data.items.filter((i) => !q || `${i.name} ${i.category} ${i.supplier || ''}`.toLowerCase().includes(q))
    return data.phases.map((ph) => {
      const phaseItems = items.filter((i) => i.phaseId === ph.id)
      const cats = [...new Set(phaseItems.map((i) => i.category))].sort()
      return { phase: ph, cats: cats.map((c) => ({ category: c, items: phaseItems.filter((i) => i.category === c) })), count: phaseItems.length }
    })
  }, [data, query])

  if (error) return <Card><ErrorState message={error} onRetry={load} /></Card>
  if (!data) return <Card><Skeleton lines={6} height={22} /></Card>
  const canEdit = data.capabilities.editEstimate
  const t = data.totals
  const phaseTotal = (id) => t.byPhase.find((p) => p.phaseId === id)
  const catAmount = (items) => items.reduce((s, i) => s + (toNumber(i.amount) || 0), 0)

  return (
    <div className="est-step">
      {dialog}
      <datalist id="boq-categories">{data.categories.map((c) => <option key={c} value={c} />)}</datalist>
      <div className="boq-layout">
        <div className="boq-main">
          <Card
            title="Bill of Quantities"
            icon="clipboard-list"
            subtitle={`${data.items.length} line(s). Every cost in the estimate comes from a line: quantity × (1 + wastage%) × rate.`}
            actions={canEdit && (
              <div className="boq-toolbar">
                <Button size="sm" icon="calculator" onClick={() => setModal('suggest')}>Generate suggested BOQ</Button>
                <Button size="sm" variant="secondary" icon="tag" onClick={() => setModal('catalog')}>Add material</Button>
                <Button size="sm" variant="secondary" icon="plus" onClick={() => setModal('custom')}>Custom line</Button>
                <Button size="sm" variant="ghost" icon="banknote" onClick={() => setModal('prices')}>Project prices</Button>
              </div>
            )}
          >
            <label className="materials__search boq-search">
              <Icon name="search" size={15} />
              <span className="ds-visually-hidden">Search BOQ lines</span>
              <input type="search" placeholder="Search item, category or supplier" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            {data.items.length === 0 && (
              <EmptyState icon="clipboard-list" title="No BOQ lines yet" message="Generate suggestions from your rooms, walls and structure, add materials from the catalog, or add custom lines (labor, transport, anything)." />
            )}
          </Card>

          {data.items.length > 0 && groups.map(({ phase, cats, count }) => (
            <Collapsible
              key={phase.id}
              title={phase.name}
              subtitle={`${count} line(s) · ${formatPKR(phaseTotal(phase.id)?.total)}${phaseTotal(phase.id)?.sharePct ? ` · ${formatPct(phaseTotal(phase.id).sharePct)} of subtotal` : ''}`}
              icon="layers"
              defaultOpen={count > 0}
            >
              {count === 0 ? <p className="ds-muted">No lines in this phase{query ? ' match the search' : ''}.</p> : (
                <div className="ds-table-wrap boq-wrap">
                  <table className="ds-table boq-table">
                    <thead>
                      <tr>
                        <th scope="col">Item</th><th scope="col">Category</th><th scope="col">Unit</th>
                        <th scope="col" className="ds-align-right">Req. qty</th><th scope="col" className="ds-align-right">Wastage %</th>
                        <th scope="col" className="ds-align-right">Total qty</th><th scope="col" className="ds-align-right">Rate (PKR)</th>
                        <th scope="col" className="ds-align-right">Amount</th><th scope="col">Supplier</th><th scope="col">Notes</th><th scope="col"><span className="ds-visually-hidden">Actions</span></th>
                      </tr>
                    </thead>
                    {cats.map(({ category, items }) => (
                      <tbody key={category}>
                        <tr className="boq-cat"><th colSpan={11} scope="rowgroup">{humanize(category)}</th></tr>
                        {items.map((i) => (
                          <BoqRow key={i.id} item={i} phases={data.phases} categories={data.categories} canEdit={canEdit} projectId={projectId} onSaved={upsert} onDuplicate={duplicate} onDelete={remove} />
                        ))}
                        <tr className="boq-subtotal"><td colSpan={7}>Subtotal · {humanize(category)}</td><td className="boq-num ds-num">{formatPKR(catAmount(items))}</td><td colSpan={3} /></tr>
                      </tbody>
                    ))}
                  </table>
                </div>
              )}
            </Collapsible>
          ))}
        </div>

        <aside className="boq-aside">
          <TotalsPanel totals={t}>
            <div className="boq-benchmark">
              <Input label="Benchmark cost per sq ft (optional)" type="number" min="0" step="any" value={benchmark} disabled={!canEdit}
                onChange={(e) => setBenchmark(e.target.value)} onBlur={saveBenchmark} error={numberProblem(benchmark)}
                hint="A sanity check only - never used as the estimate." />
              {t.benchmark ? (
                <p className="ds-caption">
                  BOQ works out to <strong>{formatPKR(t.benchmark.boqCostPerSqft)}</strong>/sq ft vs {formatPKR(data.settings.benchmarkCostPerSqft)} benchmark
                  ({formatPct(t.benchmark.differencePct, { signed: true })}).
                </p>
              ) : benchmark !== '' && !data.settings.coveredAreaSqft ? <p className="ds-caption">Enter the covered area in step 2 to compare.</p> : null}
            </div>
          </TotalsPanel>
        </aside>
      </div>

      <CatalogPicker open={modal === 'catalog'} onClose={() => setModal(null)} projectId={projectId} phases={data.phases} onAdded={upsert} />
      <CustomLineModal open={modal === 'custom'} onClose={() => setModal(null)} projectId={projectId} phases={data.phases} categories={data.categories} onAdded={upsert} />
      <SuggestionsModal open={modal === 'suggest'} onClose={() => setModal(null)} projectId={projectId} onApplied={load} />
      <ProjectPricesModal open={modal === 'prices'} onClose={() => setModal(null)} projectId={projectId} canEdit={canEdit} onChanged={load} />
    </div>
  )
}
