import { useCallback, useEffect, useState, useContext } from 'react'
import api from '../api/axios'
import { joinProjectRoom } from '../api/socket'
import { AuthContext } from '../context/AuthContext'
import { Badge, Button, Card, Modal, Select, Table, ToastRegion, useToasts, statusVariant } from './ui'
import { violationText, whoLabel } from '../utils/alerts'
import FrameThumb from './FrameThumb'

// ▼ EDIT: filter choices for the alert log
const TYPE_OPTIONS = [
  { value: '', label: 'All violations' },
  { value: 'NO_HELMET', label: 'No helmet' },
  { value: 'NO_VEST', label: 'No vest' },
]
const WHO_OPTIONS = [
  { value: '', label: 'Everyone' },
  { value: 'false', label: 'Unidentified only' },
  { value: 'true', label: 'Identified only' },
]
const REVIEW_OPTIONS = [
  { value: '', label: 'Any status' },
  { value: 'false', label: 'Needs review' },
  { value: 'true', label: 'Reviewed' },
]

/**
 * The project's safety alert log: filters, live updates, and (for admins and
 * engineers) reviewing an alert or assigning an unidentified one to the
 * worker it really was. Clients see the log without worker identities.
 */
export default function SafetyAlertsPanel({ projectId }) {
  const { token, user } = useContext(AuthContext)
  const isStaff = user?.role === 'ADMIN' || user?.role === 'ENGINEER'
  const [alerts, setAlerts] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ violationType: '', identified: '', reviewed: '' })
  const [workers, setWorkers] = useState([])
  const [assigning, setAssigning] = useState(null) // alert being assigned
  const [assignTo, setAssignTo] = useState('')
  const [saving, setSaving] = useState(false)
  const { toasts, push, dismiss } = useToasts(8000)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams({ limit: '50' })
      Object.entries(filters).forEach(([k, v]) => v && params.set(k, v))
      const res = await api.get(`/projects/${projectId}/safety-alerts?${params}`)
      setAlerts(res.data.alerts)
      setTotal(res.data.total)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load alerts')
    } finally {
      setLoading(false)
    }
  }, [projectId, filters])

  useEffect(() => { if (projectId) load() }, [projectId, load])

  // Workers to assign alerts to (staff only - clients can't list workers).
  useEffect(() => {
    if (!isStaff || !projectId) return
    api.get(`/projects/${projectId}/workers`).then((res) => setWorkers(res.data)).catch(() => setWorkers([]))
  }, [isStaff, projectId])

  useEffect(() => {
    if (!token || !projectId) return
    const { socket: s, stopRejoining } = joinProjectRoom(token, projectId)
    const handleAlert = (alert) => {
      // The socket may still be in rooms of projects opened earlier.
      if (alert.projectId !== projectId) return
      setAlerts((prev) => [alert, ...prev])
      setTotal((prev) => prev + 1)
      push({
        variant: 'danger',
        title: `${violationText(alert.violationType)} detected: ${whoLabel(alert)}`,
        message: `${alert.camera?.name ?? 'Unknown camera'} · confidence ${Number(alert.confidenceScore).toFixed(2)}`,
      })
    }
    // Someone else assigned or reviewed an alert: update it in place.
    const handleUpdated = (alert) => {
      if (alert.projectId !== projectId) return
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? alert : a)))
    }
    s.on('safety:alert', handleAlert)
    s.on('safety:alert-updated', handleUpdated)
    return () => {
      stopRejoining()
      s.off('safety:alert', handleAlert)
      s.off('safety:alert-updated', handleUpdated)
    }
  }, [projectId, token, push])

  const update = async (alert, body, successTitle) => {
    setSaving(true)
    try {
      const res = await api.patch(`/projects/${projectId}/safety-alerts/${alert.id}`, body)
      setAlerts((prev) => prev.map((a) => (a.id === alert.id ? res.data : a)))
      push({ variant: 'success', title: successTitle })
      return true
    } catch (err) {
      push({ variant: 'danger', title: 'Could not update the alert', message: err.response?.data?.error || 'Please try again.' })
      return false
    } finally {
      setSaving(false)
    }
  }

  const submitAssign = async () => {
    if (!assigning) return
    const ok = await update(assigning, { workerId: assignTo || null }, assignTo ? 'Alert assigned to worker' : 'Alert marked as unidentified')
    if (ok) setAssigning(null)
  }

  const columns = [
    {
      key: 'violationType',
      header: 'Violation',
      render: (row) => <Badge variant={statusVariant(row.violationType)}>{violationText(row.violationType)}</Badge>,
    },
    { key: 'camera', header: 'Camera', render: (row) => row.camera?.name || '—' },
    { key: 'zone', header: 'Zone', render: (row) => row.camera?.zone?.replace('_', ' ') || '—' },
    {
      key: 'worker',
      header: 'Worker',
      render: (row) => (row.worker ? <span>{whoLabel(row)}</span> : <span className="ds-muted">{whoLabel(row)}</span>),
    },
    { key: 'confidenceScore', header: 'Confidence', render: (row) => Number(row.confidenceScore).toFixed(2) },
    { key: 'createdAt', header: 'When', render: (row) => new Date(row.createdAt).toLocaleString() },
    {
      key: 'frameImageUrl',
      header: 'Frame',
      render: (row) => <FrameThumb src={row.frameImageUrl} alt={`Captured frame showing a ${violationText(row.violationType).toLowerCase()} violation`} />,
    },
    ...(isStaff
      ? [{
          key: 'review',
          header: 'Review',
          render: (row) => (
            <div className="alert-actions">
              {row.reviewedAt
                ? <Badge variant="success">Reviewed{row.reviewedBy?.name ? ` · ${row.reviewedBy.name}` : ''}</Badge>
                : <Button size="sm" variant="secondary" disabled={saving} onClick={() => update(row, { reviewed: true }, 'Alert marked reviewed')}>Mark reviewed</Button>}
              <Button size="sm" variant="ghost" icon="user-check" disabled={saving || workers.length === 0} onClick={() => { setAssigning(row); setAssignTo(row.worker?.id || '') }}>
                {row.worker ? 'Change' : 'Assign'}
              </Button>
            </div>
          ),
        }]
      : []),
  ]

  return (
    <>
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      <Card
        title="Safety alerts"
        subtitle={total ? `${total} ${Object.values(filters).some(Boolean) ? 'matching' : 'total'}, newest first` : undefined}
        actions={total > 0 ? <Badge variant="danger">{total}</Badge> : null}
        flush
      >
        {/* ▼ EDIT: alert log filters */}
        <div className="alert-filters">
          <Select label="Violation" options={TYPE_OPTIONS} value={filters.violationType} onChange={(e) => setFilters((f) => ({ ...f, violationType: e.target.value }))} />
          {isStaff && <Select label="Who" options={WHO_OPTIONS} value={filters.identified} onChange={(e) => setFilters((f) => ({ ...f, identified: e.target.value }))} />}
          {isStaff && <Select label="Status" options={REVIEW_OPTIONS} value={filters.reviewed} onChange={(e) => setFilters((f) => ({ ...f, reviewed: e.target.value }))} />}
        </div>
        {!loading && error && (
          <p className="ds-field__error" role="alert" style={{ padding: 'var(--space-lg)' }}>{error}</p>
        )}
        {!error && (
          <Table columns={columns} rows={alerts} loading={loading} empty="No safety alerts match" hover={false} />
        )}
      </Card>

      <Modal
        open={Boolean(assigning)}
        title={assigning?.worker ? 'Change who this alert is about' : 'Assign alert to a worker'}
        onClose={() => setAssigning(null)}
        footer={<><Button variant="secondary" onClick={() => setAssigning(null)}>Cancel</Button><Button loading={saving} onClick={submitAssign}>Save</Button></>}
      >
        {assigning?.frameImageUrl && <img src={assigning.frameImageUrl} alt="The frame the alert was raised on" className="alert-assign__frame" />}
        <p className="ds-caption">
          {violationText(assigning?.violationType || '')} on {assigning?.camera?.name || 'a camera'} at {assigning ? new Date(assigning.createdAt).toLocaleString() : ''}.
          Pick who it was, or leave it unidentified. The alert is marked as reviewed by you.
        </p>
        <Select
          label="Worker"
          value={assignTo}
          onChange={(e) => setAssignTo(e.target.value)}
          options={[{ value: '', label: 'Unidentified person' }, ...workers.map((w) => ({ value: w.id, label: `${w.name} (${w.employeeId})` }))]}
        />
      </Modal>
    </>
  )
}
