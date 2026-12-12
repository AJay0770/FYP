import { useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import { joinProjectRoom } from '../api/socket'
import { AuthContext } from '../context/AuthContext'
import { Badge, Card, ErrorState, Table } from './ui'
import FrameThumb from './FrameThumb'

/**
 * Faces seen at site cameras that matched no enrolled worker (the entrance
 * "unknown visitor" log). Fed by the AI service during attendance scans and by
 * always-on ENTRANCE cameras; new entries arrive live. Staff only.
 */
export default function UnknownVisitorsPanel({ projectId }) {
  const { token } = useContext(AuthContext)
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/attendance/unknown-visitors?limit=50`)
      setRows(res.data.visitors)
      setTotal(res.data.total)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not load the visitor log')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { if (projectId) load() }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!token || !projectId) return
    const { socket: s, stopRejoining } = joinProjectRoom(token, projectId)
    const onVisitor = (v) => {
      if (v.projectId !== projectId) return
      setRows((prev) => [v, ...prev].slice(0, 50))
      setTotal((t) => t + 1)
    }
    s.on('attendance:unknown-visitor', onVisitor)
    return () => { stopRejoining(); s.off('attendance:unknown-visitor', onVisitor) }
  }, [projectId, token])

  const columns = [
    {
      key: 'imageUrl',
      header: 'Snapshot',
      render: (r) => <FrameThumb src={r.imageUrl} alt="Unrecognised face" width={64} />,
    },
    { key: 'camera', header: 'Camera', render: (r) => r.camera?.name || '—' },
    { key: 'seenAt', header: 'Seen', render: (r) => new Date(r.seenAt).toLocaleString() },
    {
      key: 'closestSimilarity',
      header: 'Closest match',
      align: 'right',
      render: (r) => (r.closestSimilarity === null || r.closestSimilarity === undefined ? '—' : Number(r.closestSimilarity).toFixed(2)),
    },
  ]

  return (
    <Card
      title="Unknown visitors"
      icon="eye"
      subtitle="Faces at site cameras that matched no enrolled worker. Only the snapshot is kept, never a face template."
      actions={total > 0 ? <Badge variant="warning">{total}</Badge> : null}
      flush
    >
      {!loading && error && <div className="attendance__pad"><ErrorState message={error} onRetry={load} compact /></div>}
      {!error && <Table columns={columns} rows={rows} loading={loading} empty="No unknown faces recorded" hover={false} />}
    </Card>
  )
}
