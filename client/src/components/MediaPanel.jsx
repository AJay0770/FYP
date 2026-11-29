import { useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import socket, { joinProjectRoom } from '../api/socket'
import { AuthContext } from '../context/AuthContext'
import {
  Badge, Button, Card, EmptyState, ErrorState, FileInput, Icon, Input, Modal, SegmentedControl, Skeleton, Table, ToastRegion, useConfirm, useToasts,
} from '../components/ui'

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp'])
const VIEW_KEY = 'bs360.mediaView'

// A layout preference only, so blocked storage just falls back to the gallery.
function readView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'table' ? 'table' : 'grid'
  } catch {
    return 'grid'
  }
}

function inferMediaType(file) {
  const ext = file.name.split('.').pop()?.toLowerCase()
  return IMAGE_EXTENSIONS.has(ext) ? 'IMAGE' : 'VIDEO'
}

export default function MediaPanel({ projectId, token }) {
  const { user } = useContext(AuthContext)
  const canManage = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  const [assets, setAssets] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const { toasts, push, dismiss } = useToasts()
  const { confirm, dialog: confirmDialog } = useConfirm()

  const [uploadOpen, setUploadOpen] = useState(false)
  const [file, setFile] = useState(null)
  const [caption, setCaption] = useState('')
  const [uploading, setUploading] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [sourceFilter, setSourceFilter] = useState('ALL')
  const [view, setView] = useState(readView)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/media`)
      setAssets(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load media')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (projectId) load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId])

  // Reuses the same shared socket ChatPanel connects - joining a room a
  // socket already joined is a harmless no-op, and this keeps "share to
  // chat" working even if MediaPanel somehow renders before ChatPanel does.
  useEffect(() => {
    if (!token || !projectId) return
    return joinProjectRoom(token, projectId).stopRejoining
  }, [token, projectId])

  const openUploadForm = () => {
    setFile(null)
    setCaption('')
    setUploadError('')
    setUploadOpen(true)
  }

  const handleUpload = async (e) => {
    e.preventDefault()
    if (!file) {
      setUploadError('Choose a file first')
      return
    }

    setUploading(true)
    setUploadError('')
    try {
      const { data: presign } = await api.post(`/projects/${projectId}/media/presign`, {
        fileName: file.name,
        contentType: file.type,
        fileSize: file.size,
      })

      // Presigned URLs are pre-authenticated for exactly this upload - hit
      // them directly with fetch, not the shared `api` instance, so the
      // bearer token/interceptors meant for our own API never get attached
      // to a request going to S3 instead.
      const putResponse = await fetch(presign.presignedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      })
      if (!putResponse.ok) {
        throw new Error(`Upload to storage failed (${putResponse.status})`)
      }

      await api.post(`/projects/${projectId}/media`, {
        url: presign.publicUrl,
        type: inferMediaType(file),
        caption: caption || undefined,
      })

      push({ variant: 'success', title: 'Media uploaded' })
      setUploadOpen(false)
      await load()
    } catch (err) {
      setUploadError(err.response?.data?.error || err.message || 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  const handleShare = (asset) => {
    socket.emit('chat:send', { projectId, mediaAssetId: asset.id })
    push({ variant: 'success', title: 'Shared to project chat' })
  }

  const handleDelete = async (asset) => {
    const ok = await confirm({
      title: 'Delete media',
      message: `Delete ${asset.caption ? `"${asset.caption}"` : 'this media item'}? This cannot be undone.`,
      confirmLabel: 'Delete media',
    })
    if (!ok) return

    setDeletingId(asset.id)
    try {
      await api.delete(`/projects/${projectId}/media/${asset.id}`)
      push({ variant: 'success', title: 'Media deleted' })
      await load()
    } catch (err) {
      push({ variant: 'danger', title: err.response?.data?.error || 'Failed to delete media' })
    } finally {
      setDeletingId(null)
    }
  }

  const visible = sourceFilter === 'ALL' ? assets : assets.filter((a) => (sourceFilter === 'CLIP' ? a.source === 'CLIP_RECORDING' : a.source !== 'CLIP_RECORDING'))
  const clipCount = assets.filter((a) => a.source === 'CLIP_RECORDING').length

  const changeView = (next) => {
    setView(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      /* preference just won't persist */
    }
  }

  // Same three actions in both views.
  const actions = (a) => (
    <>
      <Button size="sm" variant="ghost" icon="eye" onClick={() => window.open(a.url, '_blank', 'noopener')}>
        Open
      </Button>
      {canManage && (
        <Button size="sm" variant="ghost" icon="send" onClick={() => handleShare(a)}>
          Share to chat
        </Button>
      )}
      {canManage && (
        <Button
          size="sm"
          variant="ghost"
          icon="trash-2"
          disabled={deletingId === a.id}
          onClick={() => handleDelete(a)}
        >
          {deletingId === a.id ? 'Deleting…' : 'Delete'}
        </Button>
      )}
    </>
  )

  const columns = [
    {
      key: 'preview',
      header: '',
      render: (a) =>
        a.type === 'IMAGE' ? (
          <img src={a.url} alt={a.caption || 'media'} />
        ) : (
          <video src={a.url} className="media__table-video" muted />
        ),
    },
    { key: 'caption', header: 'Caption', render: (a) => a.caption || <span className="ds-muted">—</span> },
    {
      key: 'source',
      header: 'Source',
      render: (a) => <Badge variant={a.source === 'CLIP_RECORDING' ? 'info' : 'neutral'}>{a.source === 'CLIP_RECORDING' ? 'Camera clip' : 'Upload'}</Badge>,
    },
    { key: 'camera', header: 'Camera', render: (a) => a.camera?.name || <span className="ds-muted">—</span> },
    { key: 'uploadedBy', header: 'By', render: (a) => a.uploadedBy?.name || '—' },
    { key: 'createdAt', header: 'When', render: (a) => new Date(a.createdAt).toLocaleString() },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (a) => <div className="media__actions">{actions(a)}</div>,
    },
  ]

  return (
    <Card
      title="Media"
      icon="image"
      subtitle={loading ? 'Recorded clips and shared images/videos for this project' : `${assets.length} item(s) · ${clipCount} camera clip(s)`}
      actions={
        <>
          <SegmentedControl
            label="Media source"
            value={sourceFilter}
            onChange={setSourceFilter}
            options={[{ value: 'ALL', label: 'All' }, { value: 'UPLOAD', label: 'Uploads' }, { value: 'CLIP', label: 'Camera clips' }]}
          />
          <div className="projects-view" role="group" aria-label="Layout">
            <button type="button" aria-pressed={view === 'grid'} onClick={() => changeView('grid')} title="Gallery">
              <Icon name="layout-grid" size={16} /><span className="ds-visually-hidden">Gallery</span>
            </button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => changeView('table')} title="List">
              <Icon name="list" size={16} /><span className="ds-visually-hidden">List</span>
            </button>
          </div>
          {canManage && (
            <Button size="sm" icon="upload" onClick={openUploadForm}>
              Upload media
            </Button>
          )}
        </>
      }
    >
      <ToastRegion toasts={toasts} onDismiss={dismiss} />
      {confirmDialog}

      {!loading && error && <ErrorState message={error} onRetry={load} compact />}

      {!error && loading && (
        <div className="media-grid" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={220} radius={12} />)}
        </div>
      )}

      {!error && !loading && visible.length === 0 && (
        <EmptyState
          compact
          icon="image"
          title={assets.length ? 'Nothing of this type' : 'No media yet'}
          message={assets.length ? undefined : canManage ? 'Upload photos or videos, or record a clip from Live monitoring.' : 'Photos, videos and recorded clips will appear here.'}
          action={!assets.length && canManage ? <Button size="sm" icon="upload" onClick={openUploadForm}>Upload media</Button> : undefined}
        />
      )}

      {/* ▼ EDIT: media gallery tiles (styles: App.css "Media library") */}
      {!error && !loading && visible.length > 0 && view === 'grid' && (
        <ul className="media-grid">
          {visible.map((a) => (
            <li key={a.id} className="media-tile">
              <div className="media-tile__preview">
                {a.type === 'IMAGE' ? (
                  <img src={a.url} alt={a.caption || 'Project photo'} loading="lazy" />
                ) : (
                  <>
                    <video src={a.url} muted preload="metadata" aria-label={a.caption || 'Project video'} />
                    <span className="media-tile__play" aria-hidden="true"><Icon name="play" size={18} /></span>
                  </>
                )}
                <span className="media-tile__badge">
                  <Badge variant={a.source === 'CLIP_RECORDING' ? 'info' : 'neutral'} icon={a.source === 'CLIP_RECORDING' ? 'video' : 'upload'}>
                    {a.source === 'CLIP_RECORDING' ? 'Camera clip' : 'Upload'}
                  </Badge>
                </span>
              </div>
              <div className="media-tile__body">
                <strong className="media-tile__caption">{a.caption || <span className="ds-muted">No caption</span>}</strong>
                <span className="ds-caption">
                  {[a.camera?.name, a.uploadedBy?.name, new Date(a.createdAt).toLocaleString()].filter(Boolean).join(' · ')}
                </span>
              </div>
              <div className="media-tile__actions">{actions(a)}</div>
            </li>
          ))}
        </ul>
      )}

      {/* ▼ EDIT: media library table - columns in "const columns" above */}
      {!error && !loading && visible.length > 0 && view === 'table' && (
        <Table columns={columns} rows={visible} empty="No media yet" hover={false} />
      )}

      <Modal
        open={uploadOpen}
        title="Upload media"
        onClose={() => setUploadOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setUploadOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleUpload} disabled={uploading}>
              {uploading ? 'Uploading…' : 'Upload'}
            </Button>
          </>
        }
      >
        <form onSubmit={handleUpload} noValidate>
          {uploadError && <p className="ds-field__error" role="alert">{uploadError}</p>}
          <FileInput
            id="media-file"
            label="File"
            accept="image/*,video/mp4,video/quicktime"
            hint="Photos, or MP4 / MOV video"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
          <Input
            label="Caption (optional)"
            placeholder="Foundation pour, north wall"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
          />
        </form>
      </Modal>
    </Card>
  )
}
