import { useCallback, useContext, useEffect, useState } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, FileInput, Skeleton, Textarea } from '../components/ui'

// Mirrors the server's ALLOWED_EXTENSIONS for site-update media (routes/updates.js).
const MEDIA_ACCEPT = '.jpg,.jpeg,.png,.mp4,.mov'

export default function SiteUpdatesPanel({ projectId }) {
  const { user } = useContext(AuthContext)
  const [updates, setUpdates] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Posting is for the project's engineers (the server also checks they are
  // assigned to this project).
  const canPost = user?.role === 'ENGINEER'
  const [description, setDescription] = useState('')
  const [file, setFile] = useState(null)
  const [fileInputKey, setFileInputKey] = useState(0)
  const [posting, setPosting] = useState(false)
  const [postError, setPostError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await api.get(`/projects/${projectId}/updates`)
      setUpdates(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to load site updates')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    if (projectId) load()
  }, [projectId, load])

  const handlePost = async (e) => {
    e.preventDefault()
    if (!description.trim()) return
    setPosting(true)
    setPostError('')
    try {
      const mediaUrls = []
      if (file) {
        // Same presigned-upload flow as the media library: ask the API for a
        // one-off upload URL, send the file straight to storage, keep its URL.
        const { data: presign } = await api.post(`/projects/${projectId}/updates/presign`, {
          fileName: file.name,
          contentType: file.type || 'application/octet-stream',
          fileSize: file.size,
        })
        const put = await fetch(presign.presignedUrl, {
          method: 'PUT',
          headers: { 'Content-Type': file.type || 'application/octet-stream' },
          body: file,
        })
        if (!put.ok) throw new Error('Upload failed')
        mediaUrls.push(presign.publicUrl)
      }
      await api.post(`/projects/${projectId}/updates`, { description: description.trim(), mediaUrls })
      setDescription('')
      setFile(null)
      setFileInputKey((k) => k + 1)
      await load()
    } catch (err) {
      setPostError(err.response?.data?.error || err.message || 'Could not post the update')
    } finally {
      setPosting(false)
    }
  }

  // Grouped by calendar day for the timeline; the API already returns newest first.
  const groups = []
  updates.forEach((u) => {
    const day = new Date(u.createdAt).toDateString()
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(u)
    else groups.push({ day, label: dayLabel(u.createdAt), items: [u] })
  })
  const withMedia = updates.filter((u) => u.mediaUrls?.length).length
  const contributors = new Set(updates.map((u) => u.engineer?.name).filter(Boolean)).size

  return (
    <div className="site-updates">
      <Card title="Site updates" subtitle="Newest first" icon="clipboard-list" className="site-updates__feed">
        {/* ▼ EDIT: the "Post a site update" form (styles: App.css ".site-update-form") */}
        {canPost && (
          <form onSubmit={handlePost} className="site-update-form">
            <Textarea
              label="Post a site update"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What happened on site today?"
              disabled={posting}
            />
            <FileInput
              key={fileInputKey}
              label="Photo or video (optional)"
              accept={MEDIA_ACCEPT}
              hint="JPG, PNG, MP4 or MOV, up to 50 MB"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              disabled={posting}
            />
            {postError && <p className="ds-field__error" role="alert">{postError}</p>}
            <Button type="submit" icon="send" loading={posting} disabled={!description.trim()}>Post update</Button>
          </form>
        )}

        {/* ▼ EDIT: the updates timeline */}
        {!loading && error ? (
          <ErrorState message={error} onRetry={load} compact />
        ) : loading ? (
          <div className="site-timeline" aria-busy="true">
            {[0, 1, 2].map((i) => (
              <div key={i} className="site-timeline__item"><Skeleton width={36} height={36} radius={18} /><Skeleton lines={2} /></div>
            ))}
          </div>
        ) : updates.length === 0 ? (
          <EmptyState
            compact
            icon="clipboard-list"
            title="No site updates yet"
            message={canPost ? 'Post the first update above.' : 'Updates from the site engineers will appear here.'}
          />
        ) : (
          <div className="site-timeline">
            {groups.map((g) => (
              <section key={g.day} className="site-timeline__day" aria-label={g.label}>
                <h4 className="site-timeline__date">{g.label}</h4>
                <ol className="site-timeline__list">
                  {g.items.map((u) => (
                    <li key={u.id} className="site-timeline__item">
                      <Avatar name={u.engineer?.name || 'Engineer'} size={36} variant="dark" />
                      <div className="site-timeline__body">
                        <div className="site-timeline__meta">
                          <strong>{u.engineer?.name || '—'}</strong>
                          <time dateTime={u.createdAt}>{new Date(u.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                        </div>
                        <p className="site-timeline__text">{u.description}</p>
                        {u.mediaUrls?.length > 0 && (
                          u.mediaType === 'IMAGE' ? (
                            <div className="site-timeline__media">
                              {u.mediaUrls.map((url, i) => (
                                <a key={url} href={url} target="_blank" rel="noreferrer" className="site-timeline__thumb">
                                  <img src={url} alt={`Photo ${i + 1} from the update by ${u.engineer?.name || 'an engineer'}`} loading="lazy" />
                                </a>
                              ))}
                            </div>
                          ) : (
                            <a href={u.mediaUrls[0]} target="_blank" rel="noreferrer">
                              <Badge variant="info" icon="video">{u.mediaUrls.length} {u.mediaType.toLowerCase()} · open</Badge>
                            </a>
                          )
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </Card>

      {/* ▼ EDIT: side summary (counts of the loaded updates) */}
      <aside className="site-updates__side" aria-label="Site update summary">
        <div className="ds-card site-updates__summary">
          <h3 className="site-updates__summary-title">At a glance</h3>
          <dl>
            <div><dt>Updates</dt><dd className="ds-num">{loading ? '—' : updates.length}</dd></div>
            <div><dt>With photos or video</dt><dd className="ds-num">{loading ? '—' : withMedia}</dd></div>
            <div><dt>Contributors</dt><dd className="ds-num">{loading ? '—' : contributors}</dd></div>
            <div><dt>Latest</dt><dd>{loading || !updates.length ? '—' : new Date(updates[0].createdAt).toLocaleString()}</dd></div>
          </dl>
          {!canPost && <p className="ds-caption site-updates__note">Site updates are posted by the project's engineers.</p>}
        </div>
      </aside>
    </div>
  )
}

function dayLabel(value) {
  const d = new Date(value)
  const today = new Date()
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
