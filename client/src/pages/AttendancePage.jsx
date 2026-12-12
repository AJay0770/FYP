import { useEffect, useState, useContext } from 'react'
import api from '../api/axios'
import { joinProjectRoom } from '../api/socket'
import { AuthContext } from '../context/AuthContext'
import { Badge, Button, Card, ErrorState, Icon, Input, SegmentedControl, StatCard, Table, ToastRegion, useConfirm, useToasts } from '../components/ui'
import { formatDate, formatInt } from '../utils/format'
import AttendanceScan from '../components/AttendanceScan'
import WorkerHistoryModal from '../components/WorkerHistoryModal'
import UnknownVisitorsPanel from '../components/UnknownVisitorsPanel'

const RANGES = ['daily', 'weekly', 'monthly']

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

export default function AttendancePage({ projectId, onOpenMonitoring }) {
  const { user, token } = useContext(AuthContext)
  const [range, setRange] = useState('daily')
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [name, setName] = useState('')
  const [employeeId, setEmployeeId] = useState('')
  const [photos, setPhotos] = useState([])
  const [enrolling, setEnrolling] = useState(false)
  const [enrollError, setEnrollError] = useState('')
  const [enrollSuccess, setEnrollSuccess] = useState('')

  const [workers, setWorkers] = useState([])
  const [workersError, setWorkersError] = useState('')
  const [deletingWorkerId, setDeletingWorkerId] = useState(null)
  const [historyWorkerId, setHistoryWorkerId] = useState(null)
  const { toasts, push, dismiss } = useToasts()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const canEnroll = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  const loadAttendance = async (selectedRange) => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/attendance?range=${selectedRange}`)
      setSummary(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load attendance')
    } finally {
      setLoading(false)
    }
  }

  const loadWorkers = async () => {
    setWorkersError('')
    try {
      const res = await api.get(`/projects/${projectId}/workers`)
      setWorkers(res.data)
    } catch (err) {
      setWorkersError(err.response?.data?.error || 'Failed to load enrolled workers')
    }
  }

  useEffect(() => {
    if (projectId) loadAttendance(range)
  }, [projectId, range])

  useEffect(() => {
    if (projectId && canEnroll) loadWorkers()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, canEnroll])

  useEffect(() => {
    if (!token || !projectId) return
    const { socket: s, stopRejoining } = joinProjectRoom(token, projectId)
    // The socket may still be in rooms of projects opened earlier.
    const handleCheckin = (record) => {
      if (record?.projectId === projectId) loadAttendance(range)
    }
    s.on('attendance:checkin', handleCheckin)
    return () => {
      stopRejoining()
      s.off('attendance:checkin', handleCheckin)
    }
  }, [projectId, token, range])

  const handleEnroll = async (e) => {
    e.preventDefault()
    setEnrolling(true)
    setEnrollError('')
    setEnrollSuccess('')
    try {
      const encoded = await Promise.all(photos.map(fileToBase64))
      await api.post(`/projects/${projectId}/workers/enroll`, { name, employeeId, photos: encoded }, { timeout: 150000 })
      setEnrollSuccess(`Enrolled ${name}.`)
      setName('')
      setEmployeeId('')
      setPhotos([])
      await loadWorkers()
    } catch (err) {
      setEnrollError(err.response?.data?.error || 'Enrollment failed')
    } finally {
      setEnrolling(false)
    }
  }

  const handleDeleteWorker = async (worker) => {
    const ok = await confirm({
      title: 'Remove worker',
      message: `Remove ${worker.name} (${worker.employeeId})? This also deletes their attendance history.`,
      confirmLabel: 'Remove worker',
      icon: 'user-minus',
    })
    if (!ok) return

    setDeletingWorkerId(worker.id)
    try {
      await api.delete(`/projects/${projectId}/workers/${worker.id}`)
      push({ variant: 'success', title: `${worker.name} removed` })
      await Promise.all([loadWorkers(), loadAttendance(range)])
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Failed to remove worker' })
    } finally {
      setDeletingWorkerId(null)
    }
  }

  const columns = [
    { key: 'name', header: 'Worker', render: (r) => <button type="button" className="link-button" onClick={() => setHistoryWorkerId(r.workerId || r.id)}>{r.name}</button> },
    { key: 'employeeId', header: 'Employee ID', render: (r) => r.employeeId || '—' },
    {
      key: 'daysPresent',
      header: 'Days present',
      align: 'right',
      render: (r) => <Badge variant={r.daysPresent > 0 ? 'success' : 'neutral'}>{r.daysPresent}</Badge>,
    },
    {
      key: 'avgMatchConfidence',
      header: 'Avg confidence',
      align: 'right',
      render: (r) => (r.avgMatchConfidence !== null ? r.avgMatchConfidence.toFixed(3) : '—'),
    },
    {
      key: 'lastCheckIn',
      header: 'Last check-in',
      render: (r) => (r.lastCheckIn ? new Date(r.lastCheckIn).toLocaleString() : '—'),
    },
  ]

  const workerColumns = [
    { key: 'name', header: 'Worker', render: (r) => <button type="button" className="link-button" onClick={() => setHistoryWorkerId(r.workerId || r.id)}>{r.name}</button> },
    { key: 'employeeId', header: 'Employee ID', render: (r) => r.employeeId || '—' },
    { key: 'enrolledAt', header: 'Enrolled', render: (r) => new Date(r.enrolledAt).toLocaleDateString() },
    {
      key: 'actions',
      header: '',
      render: (r) => (
        <Button
          size="sm"
          variant="ghost"
          icon="user-minus"
          disabled={deletingWorkerId === r.id}
          onClick={() => handleDeleteWorker(r)}
        >
          {deletingWorkerId === r.id ? 'Removing…' : 'Remove'}
        </Button>
      ),
    },
  ]

  const periodLabel = summary ? `${formatDate(summary.from)} – ${formatDate(summary.to)}` : ''

  return (
    <div className="attendance">
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      {confirmDialog}

      {/* ▼ EDIT: attendance summary tiles (all from the attendance / workers responses) */}
      <div className="attendance__kpis">
        <StatCard icon="user-check" label="Check-ins" value={summary?.totalCheckins} loading={loading} sub={periodLabel || ' '} />
        <StatCard
          icon="hard-hat"
          label="Workers present"
          value={summary?.uniqueWorkers}
          loading={loading}
          sub={canEnroll && !workersError ? `of ${formatInt(workers.length)} enrolled` : 'At least one check-in'}
        />
        {canEnroll && (
          <StatCard icon="users" label="Enrolled workers" value={workersError ? null : workers.length} sub="With a saved face" />
        )}
      </div>

      <div className={canEnroll ? 'attendance__grid' : undefined}>
        <Card
          title="Attendance"
          icon="user-check"
          subtitle={summary ? `${summary.totalCheckins} check-in(s), ${summary.uniqueWorkers} worker(s)` : undefined}
          actions={
            <SegmentedControl
              label="Attendance period"
              value={range}
              onChange={setRange}
              options={RANGES.map((r) => ({ value: r, label: r }))}
            />
          }
          flush
        >
          {!loading && error && <div className="attendance__pad"><ErrorState message={error} onRetry={() => loadAttendance(range)} compact /></div>}

          {/* ▼ EDIT: attendance table - columns are in "const columns" above */}
          {/* Clients see totals only: who was on site is company-internal. */}
          {!error && summary?.namesHidden && (
            <p className="attendance__pad ds-muted">
              {summary.uniqueWorkers} worker(s) checked in during this period. Individual workers are visible to the company team only.
            </p>
          )}
          {!error && !summary?.namesHidden && (
            <Table
              columns={columns}
              rows={summary?.workers || []}
              loading={loading}
              empty="No check-ins in this period"
              hover={false}
            />
          )}
        </Card>

        {/* ▼ EDIT: the Detect & mark attendance box lives in components/AttendanceScan.jsx */}
        {canEnroll && (
          <div className="attendance__scan">
            <AttendanceScan projectId={projectId} onDone={() => loadAttendance(range)} onOpenMonitoring={onOpenMonitoring} />
          </div>
        )}
      </div>

      {canEnroll && (
        <Card title="Workforce" icon="hard-hat" subtitle="Enroll workers with reference photos so face recognition can check them in.">
          <div className="attendance__workforce">
            {/* ▼ EDIT: the "Enroll a worker" form */}
            <form onSubmit={handleEnroll} className="attendance__enroll">
              <h4 className="attendance__subtitle">Enroll a worker</h4>
              {enrollError && <p className="ds-field__error" role="alert">{enrollError}</p>}
              {enrollSuccess && <p className="attendance__success" role="status"><Icon name="circle-check" size={16} />{enrollSuccess}</p>}

              <Input
                label="Worker name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
              <Input
                label="Employee ID"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
                required
              />
              <Input
                label="Reference photos"
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => setPhotos(Array.from(e.target.files))}
                hint="Around 10 photos across different lighting gives the most reliable match"
              />
              <p className="ds-caption">{photos.length} photo(s) selected</p>
              <Button type="submit" icon="user-plus" disabled={enrolling || photos.length === 0}>
                {enrolling ? 'Enrolling…' : 'Enroll worker'}
              </Button>
            </form>

            <div className="attendance__enrolled">
              <h4 className="attendance__subtitle">Enrolled workers <span className="ds-caption">({formatInt(workers.length)})</span></h4>
              {workersError && <p className="ds-field__error" role="alert">{workersError}</p>}
              <Table columns={workerColumns} rows={workers} empty="No workers enrolled yet" hover={false} />
            </div>
          </div>
        </Card>
      )}

      {canEnroll && <UnknownVisitorsPanel projectId={projectId} />}
      {canEnroll && <WorkerHistoryModal projectId={projectId} workerId={historyWorkerId} onClose={() => setHistoryWorkerId(null)} />}
    </div>
  )
}
