import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import {
  Badge, Button, Card, EmptyState, ErrorState, Grid, Icon, Input, Modal, PageHeader, Select, Table, ToastRegion, useToasts,
} from '../components/ui'
import { formatDate, formatPKR, formatPKR2, formatPct, formatSignedPKR, humanize, toNumber } from '../utils/format'

const EMPTY_ITEM = { name: '', category: '', customCategory: '', unit: '', currentPrice: '', supplier: '' }
const priceValid = (v) => v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0

/** Previous vs new price and what it did to each project's estimate. */
function PriceChangeResult({ result }) {
  const prev = toNumber(result.previousPrice)
  const next = toNumber(result.newPrice)
  const pct = prev ? ((next - prev) / prev) * 100 : null
  return (
    <div className="catalog-result">
      <p className="catalog-result__headline">
        <span className="ds-num">{formatPKR2(prev)}</span>
        <Icon name="arrow-right" size={16} />
        <strong className="ds-num">{formatPKR2(next)}</strong>
        {pct !== null && <Badge variant={pct > 0 ? 'warning' : 'success'}>{formatPct(pct, { signed: true })}</Badge>}
      </p>
      {result.projects.length === 0 ? (
        <p className="ds-muted">No project's BOQ uses this material yet, so no estimate changed.</p>
      ) : (
        <Table
          columns={[
            { key: 'name', header: 'Project', render: (p) => <strong>{p.name}</strong> },
            {
              key: 'draft', header: 'Draft estimate', align: 'right',
              render: (p) => (p.draft
                ? <span className="ds-num">{formatPKR(p.draft.previousTotal)} → {formatPKR(p.draft.newTotal)} <span className="ds-caption">({formatSignedPKR(p.draft.delta)})</span></span>
                : <span className="ds-muted">{p.linesChanged} BOQ line(s) re-priced, no draft version</span>),
            },
            {
              key: 'final', header: 'Finalized estimate', align: 'right',
              render: (p) => (p.finalizedImpact
                ? <span className="ds-num">Unchanged at {formatPKR(p.finalizedImpact.finalizedTotal)}; at today's prices {formatSignedPKR(p.finalizedImpact.delta)}</span>
                : <span className="ds-muted">None finalized</span>),
            },
          ]}
          rows={result.projects}
          getRowKey={(p) => p.projectId}
          hover={false}
        />
      )}
      <p className="ds-caption">Finalized estimate versions and recorded actual expenses are never changed by a price edit. A project with a finalized estimate can create a revision at current prices from its Estimate page.</p>
    </div>
  )
}

export default function CatalogPage() {
  const { user } = useContext(AuthContext)
  const canEdit = user?.role === 'ADMIN' || user?.role === 'ENGINEER'
  const [items, setItems] = useState([])
  const [categories, setCategories] = useState({ standard: [], custom: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const { toasts, push, dismiss } = useToasts()

  const [addOpen, setAddOpen] = useState(false)
  const [newItem, setNewItem] = useState(EMPTY_ITEM)
  const [priceItem, setPriceItem] = useState(null)
  const [priceForm, setPriceForm] = useState({ price: '', reason: '' })
  const [priceResult, setPriceResult] = useState(null)
  const [historyFor, setHistoryFor] = useState(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [itemsRes, catRes] = await Promise.all([
        api.get('/catalog', { params: { includeInactive: showInactive ? 'true' : undefined } }),
        api.get('/catalog/categories'),
      ])
      setItems(itemsRes.data)
      setCategories(catRes.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load the catalog')
    } finally {
      setLoading(false)
    }
  }, [showInactive])

  useEffect(() => { load() }, [load])

  const allCategories = useMemo(() => [...categories.standard, ...categories.custom], [categories])
  const visible = items.filter((i) =>
    (!category || i.category === category) &&
    (!query.trim() || `${i.name} ${i.supplier || ''}`.toLowerCase().includes(query.trim().toLowerCase())))

  const openPrice = (item) => {
    setPriceItem(item)
    setPriceForm({ price: String(item.currentPrice), reason: '' })
    setPriceResult(null)
    setFormError('')
  }

  const savePrice = async () => {
    setSaving(true)
    setFormError('')
    try {
      const res = await api.put(`/catalog/${priceItem.id}/price`, priceForm)
      if (res.data.unchanged) {
        setFormError('That is already the current price.')
      } else {
        setPriceResult(res.data)
        await load()
      }
    } catch (err) {
      setFormError(err.response?.data?.error || 'Could not change the price')
    } finally {
      setSaving(false)
    }
  }

  const addItem = async () => {
    setSaving(true)
    setFormError('')
    try {
      const cat = newItem.category === '__custom' ? newItem.customCategory : newItem.category
      await api.post('/catalog', { name: newItem.name, category: cat, unit: newItem.unit, currentPrice: newItem.currentPrice, supplier: newItem.supplier || undefined })
      setAddOpen(false)
      setNewItem(EMPTY_ITEM)
      push({ variant: 'success', title: 'Material added' })
      await load()
    } catch (err) {
      setFormError(err.response?.data?.error || 'Could not add the material')
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (item) => {
    try {
      await api.patch(`/catalog/${item.id}`, { isActive: !item.isActive })
      push({ variant: 'success', title: item.isActive ? 'Material hidden from new BOQ lines' : 'Material reactivated' })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Could not update the material' })
    }
  }

  const columns = [
    {
      key: 'name', header: 'Material',
      render: (i) => (
        <span className="materials__stack">
          <strong>{i.name}{i.isCustom && <Badge variant="info">Custom</Badge>}{!i.isActive && <Badge>Inactive</Badge>}</strong>
          {i.supplier && <span className="ds-caption">{i.supplier}</span>}
        </span>
      ),
    },
    { key: 'category', header: 'Category', render: (i) => humanize(i.category) },
    { key: 'unit', header: 'Unit' },
    { key: 'price', header: 'Current price', align: 'right', render: (i) => <span className="ds-num">{formatPKR2(i.currentPrice)}</span> },
    { key: 'updatedAt', header: 'Updated', render: (i) => formatDate(i.updatedAt) },
    {
      key: 'actions', header: '', align: 'right',
      render: (i) => (
        <div className="materials__actions">
          <Button size="sm" variant="ghost" icon="history" onClick={() => setHistoryFor(i)}>History</Button>
          {canEdit && <Button size="sm" variant="secondary" icon="pencil" onClick={() => openPrice(i)}>Change price</Button>}
          {canEdit && <Button size="sm" variant="ghost" onClick={() => toggleActive(i)}>{i.isActive ? 'Deactivate' : 'Activate'}</Button>}
        </div>
      ),
    },
  ]

  return (
    <div className="catalog">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      <PageHeader
        eyebrow="Estimation"
        title="Material catalog"
        subtitle="Company-wide unit prices used to price BOQ lines. Sample prices are seeded for demonstration - update them to current market rates."
        actions={canEdit && <Button icon="plus" onClick={() => { setFormError(''); setAddOpen(true) }}>Add custom material</Button>}
      />

      <Card
        title="Materials"
        icon="tag"
        subtitle={loading ? undefined : `${visible.length} of ${items.length} shown`}
        actions={
          <div className="materials__filters">
            <label className="materials__search">
              <Icon name="search" size={15} />
              <span className="ds-visually-hidden">Search materials</span>
              <input type="search" placeholder="Material or supplier" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <select className="ds-select catalog__filter" aria-label="Filter by category" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {allCategories.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
            </select>
            <label className="catalog__inactive"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> Show inactive</label>
          </div>
        }
        flush
      >
        {error ? <ErrorState message={error} onRetry={load} /> : (
          <Table
            columns={columns}
            rows={visible}
            loading={loading}
            hover={false}
            emptyState={<EmptyState compact icon="tag" title="No materials match" message="Try another search or category." />}
          />
        )}
      </Card>

      <Modal
        open={Boolean(priceItem)}
        title={priceItem ? `Change price: ${priceItem.name}` : ''}
        onClose={() => !saving && setPriceItem(null)}
        footer={priceResult
          ? <Button onClick={() => setPriceItem(null)}>Done</Button>
          : (
            <>
              <Button variant="ghost" onClick={() => setPriceItem(null)} disabled={saving}>Cancel</Button>
              <Button loading={saving} disabled={!priceValid(priceForm.price)} onClick={savePrice}>Save price</Button>
            </>
          )}
      >
        {priceItem && (priceResult ? <PriceChangeResult result={priceResult} /> : (
          <>
            <p>Current price: <strong className="ds-num">{formatPKR2(priceItem.currentPrice)}</strong> per {priceItem.unit}</p>
            {formError && <p className="ds-field__error" role="alert">{formError}</p>}
            <Input label={`New price (PKR per ${priceItem.unit})`} type="number" min="0" step="0.01" required value={priceForm.price} onChange={(e) => setPriceForm((f) => ({ ...f, price: e.target.value }))}
              error={priceForm.price !== '' && !priceValid(priceForm.price) ? 'Enter a price of 0 or more' : ''} />
            <Input label="Reason (optional)" maxLength={300} value={priceForm.reason} onChange={(e) => setPriceForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Supplier rate list, December" />
            <p className="ds-caption">Draft estimates that use this material are re-priced at once. Finalized estimates and recorded actual expenses are not changed.</p>
          </>
        ))}
      </Modal>

      <Modal
        open={addOpen}
        title="Add custom material"
        onClose={() => !saving && setAddOpen(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setAddOpen(false)} disabled={saving}>Cancel</Button>
            <Button loading={saving} onClick={addItem}
              disabled={!newItem.name.trim() || !newItem.unit.trim() || !priceValid(newItem.currentPrice) || !(newItem.category && (newItem.category !== '__custom' || newItem.customCategory.trim()))}>
              Add material
            </Button>
          </>
        }
      >
        {formError && <p className="ds-field__error" role="alert">{formError}</p>}
        <Input label="Name" required maxLength={120} value={newItem.name} onChange={(e) => setNewItem((f) => ({ ...f, name: e.target.value }))} />
        <Grid columns={2}>
          <Select label="Category" required value={newItem.category} onChange={(e) => setNewItem((f) => ({ ...f, category: e.target.value }))}>
            <option value="">Choose…</option>
            {allCategories.map((c) => <option key={c} value={c}>{humanize(c)}</option>)}
            <option value="__custom">Custom category…</option>
          </Select>
          {newItem.category === '__custom'
            ? <Input label="Custom category" required maxLength={40} value={newItem.customCategory} onChange={(e) => setNewItem((f) => ({ ...f, customCategory: e.target.value }))} placeholder="e.g. Marble" />
            : <Input label="Unit" required maxLength={20} value={newItem.unit} onChange={(e) => setNewItem((f) => ({ ...f, unit: e.target.value }))} placeholder="bag, cft, kg, nos…" />}
        </Grid>
        {newItem.category === '__custom' && <Input label="Unit" required maxLength={20} value={newItem.unit} onChange={(e) => setNewItem((f) => ({ ...f, unit: e.target.value }))} placeholder="bag, cft, kg, nos…" />}
        <Grid columns={2}>
          <Input label="Unit price (PKR)" type="number" min="0" step="0.01" required value={newItem.currentPrice} onChange={(e) => setNewItem((f) => ({ ...f, currentPrice: e.target.value }))} />
          <Input label="Supplier (optional)" maxLength={120} value={newItem.supplier} onChange={(e) => setNewItem((f) => ({ ...f, supplier: e.target.value }))} />
        </Grid>
      </Modal>

      <PriceHistoryModal item={historyFor} onClose={() => setHistoryFor(null)} />
    </div>
  )
}

export function PriceHistoryModal({ item, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!item) return
    setData(null)
    setError('')
    api.get(`/catalog/${item.id}/history`).then((res) => setData(res.data)).catch((err) => setError(err.response?.data?.error || 'Could not load history'))
  }, [item])
  return (
    <Modal open={Boolean(item)} title={item ? `Price history: ${item.name}` : ''} onClose={onClose} footer={<Button onClick={onClose}>Close</Button>}>
      {error && <ErrorState compact message={error} />}
      {!error && (
        <Table
          loading={!data}
          rows={data?.history || []}
          hover={false}
          emptyState={<EmptyState compact icon="history" title="No price changes yet" message={item ? `Still at ${formatPKR2(item.currentPrice)}.` : ''} />}
          columns={[
            { key: 'changedAt', header: 'Date', render: (h) => formatDate(h.changedAt) },
            { key: 'change', header: 'Previous → new', align: 'right', render: (h) => <span className="ds-num">{formatPKR2(h.oldPrice)} → {formatPKR2(h.newPrice)}</span> },
            { key: 'pct', header: 'Change', align: 'right', render: (h) => formatPct(Number(h.oldPrice) ? ((Number(h.newPrice) - Number(h.oldPrice)) / Number(h.oldPrice)) * 100 : null, { signed: true }) },
            { key: 'by', header: 'By', render: (h) => h.changedBy || <span className="ds-muted">—</span> },
            { key: 'reason', header: 'Reason', render: (h) => h.reason || <span className="ds-muted">—</span> },
          ]}
        />
      )}
    </Modal>
  )
}
