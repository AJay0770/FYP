import { useEffect, useState, useContext } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import { Badge, Button, Card, EmptyState, ErrorState, Icon, SegmentedControl, Table } from '../components/ui'

const TYPE_FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
]

export default function ReportsPage({ projectId }) {
  const { user } = useContext(AuthContext)
  const [reports, setReports] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [generating, setGenerating] = useState(false)
  const [message, setMessage] = useState('')
  const [messageOk, setMessageOk] = useState(true)
  const [filter, setFilter] = useState('ALL')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/reports`)
      setReports(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load reports')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (projectId) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  const generate = async (reportType) => {
    setGenerating(true)
    setMessage('')
    try {
      await api.post(`/projects/${projectId}/reports/generate-now`, { reportType }, { timeout: 120000 })
      setMessage(`${reportType} report generated.`)
      setMessageOk(true)
      await load()
    } catch (err) {
      setMessage(err.response?.data?.error || 'Generation failed')
      setMessageOk(false)
    } finally {
      setGenerating(false)
    }
  }

  // Admins, and engineers on their own projects (the server checks assignment).
  const canGenerate = user?.role === 'ADMIN' || user?.role === 'ENGINEER'
  const visible = filter === 'ALL' ? reports : reports.filter((r) => r.reportType === filter)
  const latest = (type) => reports.find((r) => r.reportType === type) // API order: newest first

  const columns = [
    {
      key: 'reportType',
      header: 'Report',
      render: (r) => (
        <span className="reports__name">
          <span className="reports__file" aria-hidden="true"><Icon name="file-text" size={16} /></span>
          <span>
            <strong>{r.reportType === 'DAILY' ? 'Daily report' : 'Weekly report'}</strong>
            <span className="ds-caption">{new Date(r.generatedAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => <Badge variant={r.reportType === 'DAILY' ? 'info' : 'neutral'}>{r.reportType}</Badge>,
    },
    { key: 'generatedAt', header: 'Generated', render: (r) => new Date(r.generatedAt).toLocaleString() },
    {
      key: 'pdfUrl',
      header: 'Download',
      align: 'right',
      render: (r) => (
        <a className="reports__download" href={r.pdfUrl} target="_blank" rel="noreferrer">
          <Icon name="download" size={15} />
          PDF
          <span className="ds-visually-hidden">
            {' '}for the {r.reportType.toLowerCase()} report generated on{' '}
            {new Date(r.generatedAt).toLocaleDateString()}
          </span>
        </a>
      ),
    },
  ]

  // ▼ EDIT: Reports: generate buttons, latest-report tiles and the reports table
  return (
    <div className="reports">
      <div className="reports__latest">
        {['DAILY', 'WEEKLY'].map((type) => {
          const r = latest(type)
          return (
            <div key={type} className="reports__tile">
              <span className="reports__tile-icon" aria-hidden="true"><Icon name={type === 'DAILY' ? 'calendar' : 'layers'} size={18} /></span>
              <div className="reports__tile-body">
                <span className="reports__tile-label">Latest {type.toLowerCase()} report</span>
                <span className="reports__tile-value">{loading ? '—' : r ? new Date(r.generatedAt).toLocaleString() : 'None yet'}</span>
              </div>
              {r && (
                <a className="reports__download" href={r.pdfUrl} target="_blank" rel="noreferrer">
                  <Icon name="download" size={15} />PDF
                  <span className="ds-visually-hidden"> for the latest {type.toLowerCase()} report</span>
                </a>
              )}
            </div>
          )
        })}
      </div>

      <Card
        title="Reports"
        icon="file-text"
        subtitle="Generated automatically daily and weekly, or on demand"
        actions={
          <>
            <SegmentedControl label="Report type" value={filter} onChange={setFilter} options={TYPE_FILTERS} />
            {canGenerate && (
              <>
                <Button size="sm" variant="secondary" icon="calendar" onClick={() => generate('DAILY')} disabled={generating}>
                  {generating ? 'Generating…' : 'Generate daily'}
                </Button>
                <Button size="sm" variant="secondary" icon="layers" onClick={() => generate('WEEKLY')} disabled={generating}>
                  Generate weekly
                </Button>
              </>
            )}
          </>
        }
        flush
      >
        {message && (
          <p className={`reports__message${messageOk ? '' : ' reports__message--error'}`} role="status">
            <Icon name={messageOk ? 'circle-check' : 'circle-alert'} size={16} />{message}
          </p>
        )}
        {!loading && error ? (
          <div className="reports__pad"><ErrorState message={error} onRetry={load} compact /></div>
        ) : (
          <Table
            columns={columns}
            rows={visible}
            loading={loading}
            hover={false}
            emptyState={
              <EmptyState
                compact
                icon="file-text"
                title={reports.length ? 'No reports of this type' : 'No reports generated yet'}
                message={reports.length ? undefined : canGenerate ? 'Generate one now, or wait for the nightly run (Active projects only).' : 'Reports appear here once generated.'}
              />
            }
          />
        )}
      </Card>
    </div>
  )
}
