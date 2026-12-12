import { useEffect, useState } from 'react'
import api from '../api/axios'
import { Badge, Button, ErrorState, Modal, Skeleton, Table, statusVariant } from './ui'
import { formatDate } from '../utils/format'
import { violationText } from '../utils/alerts'
import FrameThumb from './FrameThumb'

/**
 * One worker's record: attendance over the last 90 days and every safety
 * violation attributed to them (by face match or a manual assignment).
 * Staff only - the API refuses clients.
 */
export default function WorkerHistoryModal({ projectId, workerId, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!workerId) return
    setData(null)
    setError('')
    api.get(`/projects/${projectId}/workers/${workerId}`)
      .then((res) => setData(res.data))
      .catch((err) => setError(err.response?.data?.error || 'Could not load this worker'))
  }, [projectId, workerId])

  const alertColumns = [
    { key: 'violationType', header: 'Violation', render: (r) => <Badge variant={statusVariant(r.violationType)}>{violationText(r.violationType)}</Badge> },
    { key: 'camera', header: 'Camera', render: (r) => r.camera?.name || '—' },
    { key: 'createdAt', header: 'When', render: (r) => new Date(r.createdAt).toLocaleString() },
    {
      key: 'frameImageUrl',
      header: 'Frame',
      render: (r) => <FrameThumb src={r.frameImageUrl} alt="Violation frame" width={64} />,
    },
  ]

  return (
    <Modal
      open={Boolean(workerId)}
      title={data ? `${data.worker.name} · ${data.worker.employeeId}` : 'Worker history'}
      onClose={onClose}
      footer={<Button onClick={onClose}>Close</Button>}
    >
      {error && <ErrorState message={error} compact />}
      {!error && !data && <Skeleton lines={5} />}
      {data && (
        <div className="worker-history">
          <div className="worker-history__stats">
            <div><strong>{data.attendance.daysPresentLast90}</strong><span>days present (90 days)</span></div>
            <div><strong>{data.safety.totalViolations}</strong><span>safety violations</span></div>
            {data.safety.byType.map((t) => (
              <div key={t.violationType}><strong>{t.count}</strong><span>{violationText(t.violationType).toLowerCase()}</span></div>
            ))}
          </div>
          <p className="ds-caption">Enrolled {formatDate(data.worker.enrolledAt)}.{' '}
            {data.attendance.records[0] ? `Last check-in ${new Date(data.attendance.records[0].checkInTime).toLocaleString()}.` : 'No check-ins in the last 90 days.'}
          </p>
          <h4 className="attendance__subtitle">Violations</h4>
          <Table columns={alertColumns} rows={data.safety.alerts} empty="No violations attributed to this worker" hover={false} />
        </div>
      )}
    </Modal>
  )
}
