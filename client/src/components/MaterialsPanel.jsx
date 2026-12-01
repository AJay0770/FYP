import { useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import {
  Badge, Button, Card, ErrorState, Icon, Input, Modal, SegmentedControl, Select, StatCard, Table, ToastRegion, useConfirm, useToasts,
} from '../components/ui'
import { formatPKR2 } from '../utils/format'

const ENTRY_TYPE_OPTIONS = [
  { value: 'RECEIVED', label: 'Received' },
  { value: 'CONSUMED', label: 'Consumed' },
]

const EMPTY_FORM = { name: '', category: '', entryType: 'RECEIVED', quantity: '', unitCost: '', date: '', boqItemId: '' }

// Display filters on the loaded entries (no extra requests).
const ENTRY_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'RECEIVED', label: 'Received' },
  { value: 'CONSUMED', label: 'Consumed' },
]

export default function MaterialsPanel({ projectId }) {
  const { user } = useContext(AuthContext)
  const canManage = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  const [summary, setSummary] = useState([])
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { toasts, push, dismiss } = useToasts()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null) // the entry being edited, or null when adding
  const [form, setForm] = useState(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [typeFilter, setTypeFilter] = useState('ALL')
  const [query, setQuery] = useState('')
  // BOQ lines to link an entry to (estimate vs received vs consumed).
  const [boqLines, setBoqLines] = useState([])

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const [summaryRes, entriesRes] = await Promise.all([
        api.get(`/projects/${projectId}/materials/summary`),
        api.get(`/projects/${projectId}/materials`),
      ])
      setSummary(summaryRes.data)
      setEntries(entriesRes.data)
      // Optional; the panel works without it (e.g. no estimate yet).
      api.get(`/projects/${projectId}/boq`).then((r) => setBoqLines(r.data.items.filter((i) => !['LABOR', 'MACHINERY', 'TRANSPORT', 'OTHER', 'EARTHWORK'].includes(i.category)))).catch(() => setBoqLines([]))
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load materials')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (projectId) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const openAddForm = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setFormError('')
    setFormOpen(true)
  }

  const openEditForm = (entry) => {
    setEditing(entry)
    setForm({
      name: entry.name,
      category: entry.category,
      entryType: entry.entryType,
      quantity: String(entry.quantity),
      unitCost: String(entry.unitCost),
      date: new Date(entry.date).toISOString().slice(0, 10),
      boqItemId: entry.boqItemId || '',
    })
    setFormError('')
    setFormOpen(true)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setFormError('')

    if (!form.name || !form.category || !form.quantity || !form.unitCost || !form.date) {
      setFormError('All fields are required')
      return
    }

    const payload = {
      name: form.name,
      category: form.category,
      entryType: form.entryType,
      quantity: Number(form.quantity),
      unitCost: Number(form.unitCost),
      date: form.date,
      boqItemId: form.boqItemId || null,
    }

    setSaving(true)
    try {
      if (editing) {
        await api.put(`/projects/${projectId}/materials/${editing.id}`, payload)
        push({ variant: 'success', title: 'Material updated' })
      } else {
        await api.post(`/projects/${projectId}/materials`, payload)
        push({ variant: 'success', title: 'Material added' })
      }
      setFormOpen(false)
      await load()
    } catch (err) {
      setFormError(err.response?.data?.error || 'Failed to save material entry')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (entry) => {
    const ok = await confirm({
      title: 'Delete material entry',
      message: `Delete "${entry.name}" (${entry.entryType.toLowerCase()}, ${entry.quantity})?`,
      confirmLabel: 'Delete entry',
    })
    if (!ok) return

    setDeletingId(entry.id)
    try {
      await api.delete(`/projects/${projectId}/materials/${entry.id}`)
      push({ variant: 'success', title: 'Material deleted' })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Failed to delete material entry' })
    } finally {
      setDeletingId(null)
    }
  }

  const discrepancies = summary.filter((row) => row.discrepancy).length
  const visibleEntries = entries.filter((r) =>
    (typeFilter === 'ALL' || r.entryType === typeFilter) &&
    (!query.trim() || [r.name, r.category].some((v) => v && v.toLowerCase().includes(query.trim().toLowerCase())))
  )

  const summaryColumns = [
    {
      key: 'name',
      header: 'Material',
      render: (r) => (
        <span className="materials__name">
          {r.discrepancy && <Icon name="triangle-alert" size={15} className="materials__warn" />}
          <strong>{r.name}</strong>
        </span>
      ),
    },
    { key: 'totalReceived', header: 'Received', align: 'right', render: (r) => r.totalReceived.toLocaleString() },
    { key: 'totalConsumed', header: 'Consumed', align: 'right', render: (r) => r.totalConsumed.toLocaleString() },
    {
      key: 'difference',
      header: 'Remaining',
      align: 'right',
      render: (r) => (
        <span className={r.difference < 0 ? 'materials__negative' : 'materials__remaining'}>
          {r.difference.toLocaleString()}
        </span>
      ),
    },
    {
      key: 'discrepancy',
      header: 'Status',
      render: (r) =>
        r.discrepancy ? (
          <Badge variant="danger" icon="triangle-alert">Discrepancy</Badge>
        ) : (
          <Badge variant="success" icon="circle-check">Balanced</Badge>
        ),
    },
  ]

  const entryColumns = [
    { key: 'date', header: 'Date', render: (r) => new Date(r.date).toLocaleDateString() },
    {
      key: 'name',
      header: 'Material',
      render: (r) => (
        <span className="materials__stack">
          <strong>{r.name}</strong>
          <span className="ds-caption">{r.category}</span>
        </span>
      ),
    },
    {
      key: 'entryType',
      header: 'Type',
      render: (r) => (
        <Badge variant={r.entryType === 'RECEIVED' ? 'success' : 'warning'} icon={r.entryType === 'RECEIVED' ? 'download' : 'upload'}>
          {r.entryType === 'RECEIVED' ? 'Received' : 'Consumed'}
        </Badge>
      ),
    },
    { key: 'quantity', header: 'Qty', align: 'right', render: (r) => Number(r.quantity).toLocaleString() },
    { key: 'unitCost', header: 'Unit cost (PKR)', align: 'right', render: (r) => formatPKR2(r.unitCost) },
    { key: 'loggedBy', header: 'Logged by', render: (r) => r.loggedBy?.name || r.loggedBy?.email || <span className="ds-muted">—</span> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: '',
            align: 'right',
            render: (r) => (
              <div className="materials__actions">
                <Button size="sm" variant="ghost" icon="pencil" onClick={() => openEditForm(r)}>
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="trash-2"
                  disabled={deletingId === r.id}
                  onClick={() => handleDelete(r)}
                >
                  {deletingId === r.id ? 'Deleting…' : 'Delete'}
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ]

  return (
    <div className="materials">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      {confirmDialog}

      {/* ▼ EDIT: materials summary tiles (counts of the loaded summary / entries) */}
      <div className="materials__kpis">
        <StatCard icon="package" label="Materials tracked" value={loading ? null : summary.length} loading={loading} sub="Distinct material names" />
        <StatCard icon="clipboard-list" label="Entries logged" value={loading ? null : entries.length} loading={loading} sub="Deliveries and consumption" />
        <StatCard
          icon="triangle-alert"
          label="Discrepancies"
          value={loading ? null : discrepancies}
          loading={loading}
          tone={discrepancies > 0 ? 'danger' : undefined}
          sub={discrepancies > 0 ? 'Consumed more than received' : 'All balanced'}
        />
      </div>

      {!loading && error && <Card><ErrorState message={error} onRetry={load} compact /></Card>}

      {!error && (
        <>
          {/* ▼ EDIT: materials summary table - columns in "const summaryColumns" above */}
          <Card
            title="Stock balance"
            icon="package"
            subtitle={discrepancies > 0 ? `${discrepancies} item(s) consumed more than was received` : 'Received vs consumed totals'}
            actions={
              <>
                {discrepancies > 0 && <Badge variant="danger">{discrepancies} discrepancy</Badge>}
                {canManage && (
                  <Button size="sm" icon="plus" onClick={openAddForm}>
                    Add material
                  </Button>
                )}
              </>
            }
            flush
          >
            <Table
              columns={summaryColumns}
              rows={summary}
              loading={loading}
              empty="No material entries"
              hover={false}
              rowClassName={(r) => (r.discrepancy ? 'ds-row-danger' : undefined)}
            />
          </Card>

          <Card
            title="Entries"
            icon="clipboard-list"
            subtitle={loading ? undefined : `${visibleEntries.length} of ${entries.length} shown`}
            actions={
              <div className="materials__filters">
                <label className="materials__search">
                  <Icon name="search" size={15} />
                  <span className="ds-visually-hidden">Search entries</span>
                  <input type="search" placeholder="Material or category" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <SegmentedControl label="Entry type" value={typeFilter} onChange={setTypeFilter} options={ENTRY_FILTERS} />
              </div>
            }
            flush
          >
            <Table
              columns={entryColumns}
              rows={visibleEntries}
              loading={loading}
              empty={entries.length ? 'No entries match these filters' : 'No entries logged'}
              hover={false}
            />
          </Card>
        </>
      )}

      <Modal
        open={formOpen}
        title={editing ? 'Edit material entry' : 'Add material entry'}
        onClose={() => setFormOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSubmit} disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add entry'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleSubmit} noValidate>
          {formError && <p className="ds-field__error" role="alert">{formError}</p>}
          <Input
            label="Material name"
            placeholder="Cement"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <Input
            label="Category"
            placeholder="Construction materials"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            required
          />
          <Select
            label="Type"
            options={ENTRY_TYPE_OPTIONS}
            value={form.entryType}
            onChange={(e) => setForm({ ...form, entryType: e.target.value })}
            required
          />
          <Input
            label="Quantity"
            type="number"
            step="any"
            min="0"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            required
          />
          <Input
            label="Unit cost (PKR)"
            type="number"
            step="any"
            min="0"
            value={form.unitCost}
            onChange={(e) => setForm({ ...form, unitCost: e.target.value })}
            required
          />
          <Input
            label="Date"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
            required
          />
          {boqLines.length > 0 && (
            <Select
              label="BOQ line (optional)"
              value={form.boqItemId}
              onChange={(e) => setForm({ ...form, boqItemId: e.target.value })}
              hint="Links this entry to the estimate for estimated vs received vs consumed."
            >
              <option value="">Not linked (matched by name)</option>
              {boqLines.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          )}
          <p className="ds-caption">Received entries (quantity × unit cost) count as actual material spend on the budget dashboard - don't also record them as an expense.</p>
        </form>
      </Modal>
    </div>
  )
}
