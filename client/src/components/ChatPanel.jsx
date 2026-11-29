import { Fragment, useEffect, useRef, useState, useContext } from 'react'
import api from '../api/axios'
import socket, { joinProjectRoom } from '../api/socket'
import { AuthContext } from '../context/AuthContext'
import { Avatar, Badge, Button, Card, EmptyState, Input, Modal, Skeleton, Table, statusVariant } from './ui'

export default function ChatPanel({ projectId, token, visible = true }) {
  const { user } = useContext(AuthContext)
  const canAttach = user?.role === 'ADMIN' || user?.role === 'ENGINEER'
  const [messages, setMessages] = useState([])
  const [content, setContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const logRef = useRef(null)

  const [pickerOpen, setPickerOpen] = useState(false)
  const [mediaAssets, setMediaAssets] = useState([])
  const [mediaLoading, setMediaLoading] = useState(false)
  const [mediaError, setMediaError] = useState('')
  const [attachedMedia, setAttachedMedia] = useState(null)

  useEffect(() => {
    const fetchHistory = async () => {
      setLoading(true)
      setError('')
      try {
        const res = await api.get(`/projects/${projectId}/chat/history`)
        setMessages(res.data)
      } catch (err) {
        setError(err.response?.data?.error || 'Failed to load chat history')
      } finally {
        setLoading(false)
      }
    }
    if (projectId) fetchHistory()
  }, [projectId])

  useEffect(() => {
    if (!token || !projectId) return

    const { socket: s, stopRejoining } = joinProjectRoom(token, projectId)
    // The socket may still be in rooms of projects opened earlier.
    const handleMessage = (message) => {
      if (message.projectId === projectId) setMessages((prev) => [...prev, message])
    }
    const handleError = (err) => setError(err?.message || 'Socket error')

    s.on('chat:message', handleMessage)
    s.on('error', handleError)

    return () => {
      stopRejoining()
      s.off('chat:message', handleMessage)
      s.off('error', handleError)
    }
  }, [projectId, token])

  // Scroll only the chat log itself. scrollIntoView() also scrolls every
  // scrollable ancestor - including the page - so loading chat history used
  // to drag the whole project page down to the chat panel at the bottom.
  // Re-run on becoming visible: a hidden log has no height to scroll.
  useEffect(() => {
    const log = logRef.current
    if (log && visible) log.scrollTop = log.scrollHeight
  }, [messages, visible])

  const handleSend = (e) => {
    e.preventDefault()
    if (!content.trim() && !attachedMedia) return
    socket.emit('chat:send', { projectId, content: content.trim(), mediaAssetId: attachedMedia?.id })
    setContent('')
    setAttachedMedia(null)
  }

  const openPicker = async () => {
    setPickerOpen(true)
    setMediaError('')
    setMediaLoading(true)
    try {
      const res = await api.get(`/projects/${projectId}/media`)
      setMediaAssets(res.data)
    } catch (err) {
      setMediaError(err.response?.data?.error || 'Failed to load media library')
    } finally {
      setMediaLoading(false)
    }
  }

  const handlePick = (asset) => {
    setAttachedMedia(asset)
    setPickerOpen(false)
  }

  const pickerColumns = [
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
    { key: 'type', header: 'Type' },
  ]

  return (
    <Card
      title="Project chat"
      icon="message-square"
      subtitle="Messages are shared with everyone on this project"
      flush
      className="chat-card"
    >
      {error && <p className="ds-field__error chat-card__error" role="alert">{error}</p>}

      {loading && (
        <div className="chat-log" aria-busy="true">
          {[0, 1, 2].map((i) => <div key={i} className="chat-row"><Skeleton width={32} height={32} radius={16} /><Skeleton width="45%" height={48} radius={12} /></div>)}
        </div>
      )}

      {!loading && (
        <>
          {/* aria-live so newly arriving messages are announced to screen readers
              without the user needing to poll the region manually. */}
          {/* ▼ EDIT: chat message list (bubble look: App.css "Chat") */}
          <div ref={logRef} className="chat-log" role="log" aria-live="polite" aria-label="Chat messages">
            {messages.length === 0 && (
              <EmptyState compact icon="message-square" title="No messages yet" message="Say something to everyone on this project." />
            )}
            {messages.map((m, i) => {
              const isOwn = m.senderId === user?.id
              const day = new Date(m.createdAt).toDateString()
              const newDay = i === 0 || new Date(messages[i - 1].createdAt).toDateString() !== day
              return (
                <Fragment key={m.id}>
                  {newDay && <div className="chat-day"><span>{new Date(m.createdAt).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span></div>}
                  <div className={`chat-row ${isOwn ? 'chat-row--own' : ''}`}>
                    {!isOwn && <Avatar name={m.sender?.name || m.sender?.role || '?'} size={32} variant={m.sender?.role === 'CLIENT' ? 'neutral' : 'dark'} />}
                    <div className={`chat-message ${isOwn ? 'chat-message--own' : ''}`}>
                      <div className="chat-message__meta">
                        <Badge variant={statusVariant(m.sender?.role)}>{m.sender?.role}</Badge>
                        <span>{m.sender?.name}</span>
                        <span aria-hidden="true">·</span>
                        <time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString()}</time>
                      </div>
                      {m.content && <div className="chat-message__body">{m.content}</div>}
                      {m.fileUrl && m.mediaAsset?.type === 'IMAGE' && (
                        <a href={m.fileUrl} target="_blank" rel="noreferrer" className="chat-message__media">
                          <img src={m.fileUrl} alt={m.mediaAsset.caption || 'Shared image'} />
                        </a>
                      )}
                      {m.fileUrl && m.mediaAsset?.type === 'VIDEO' && (
                        <video src={m.fileUrl} controls className="chat-message__media" />
                      )}
                      {m.fileUrl && !m.mediaAsset && (
                        <a href={m.fileUrl} target="_blank" rel="noreferrer">Attachment</a>
                      )}
                    </div>
                  </div>
                </Fragment>
              )
            })}
          </div>

          <div className="chat-composer">
            {attachedMedia && (
              <div className="chat-attachment">
                {attachedMedia.type === 'IMAGE' ? (
                  <img src={attachedMedia.url} alt={attachedMedia.caption || 'media'} />
                ) : (
                  <video src={attachedMedia.url} muted />
                )}
                <span className="ds-caption">{attachedMedia.caption || 'Attached media'}</span>
                <Button type="button" size="sm" variant="ghost" icon="x" onClick={() => setAttachedMedia(null)}>
                  Remove
                </Button>
              </div>
            )}

            {/* ▼ EDIT: chat input box and Send / Attach buttons */}
            <form className="chat-form" onSubmit={handleSend}>
              <Input
                label="Message"
                placeholder="Type a message"
                value={content}
                onChange={(e) => setContent(e.target.value)}
              />
              {canAttach && (
                <Button type="button" variant="secondary" icon="paperclip" onClick={openPicker}>
                  Attach media
                </Button>
              )}
              <Button type="submit" icon="send" disabled={!content.trim() && !attachedMedia}>
                Send
              </Button>
            </form>
          </div>
        </>
      )}

      <Modal
        open={pickerOpen}
        title="Attach media from library"
        onClose={() => setPickerOpen(false)}
        footer={
          <Button variant="secondary" onClick={() => setPickerOpen(false)}>
            Cancel
          </Button>
        }
      >
        {!mediaLoading && mediaError && <p className="ds-field__error" role="alert">{mediaError}</p>}
        {!mediaError && (
          <Table
            columns={pickerColumns}
            rows={mediaAssets}
            loading={mediaLoading}
            skeletonRows={3}
            empty="No media in the library yet - upload some from the Media tab first."
            onRowClick={handlePick}
          />
        )}
      </Modal>
    </Card>
  )
}
