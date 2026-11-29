import { useCallback, useEffect, useRef, useState, useContext } from 'react'
import api from '../api/axios'
import { AuthContext } from '../context/AuthContext'
import { Badge, Button, Card, EmptyState, Icon, Input, Modal, Select, Skeleton, statusVariant } from '../components/ui'
import useCameraDevice, { deviceLabel, deviceNoun, holderLabel, sourceHint } from '../components/useCameraDevice'

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api'

// OpenCV device index of the machine running the AI service - "0" is the
// laptop's built-in webcam. See utils/cameraSource.js server-side.
const LAPTOP_WEBCAM_SOURCE = '0'

const ZONE_OPTIONS = [
  { value: 'WORK_AREA', label: 'Work area' },
  { value: 'ENTRANCE', label: 'Entrance' },
  { value: 'STORAGE', label: 'Storage' },
]
const EMPTY_CAMERA = { name: '', zone: 'WORK_AREA', source: LAPTOP_WEBCAM_SOURCE }

/** Inline form for adding a camera to an existing project. */
function AddCameraForm({ projectId, onAdded, onCancel }) {
  const [form, setForm] = useState(EMPTY_CAMERA)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const res = await api.post(`/projects/${projectId}/cameras`, {
        name: form.name.trim(),
        zone: form.zone,
        rtspUrl: form.source.trim() || LAPTOP_WEBCAM_SOURCE,
      })
      onAdded(res.data)
    } catch (err) {
      setError(err.response?.data?.error || 'Could not add the camera')
      setSaving(false)
    }
  }

  return (
    <form className="add-camera" onSubmit={submit}>
      <Input label="Camera name" required value={form.name} onChange={set('name')} placeholder="e.g. North Side" maxLength={80} disabled={saving} />
      <Select label="Zone" value={form.zone} options={ZONE_OPTIONS} onChange={set('zone')} disabled={saving} />
      <Input label="Source" value={form.source} onChange={set('source')} hint={sourceHint(form.source)} disabled={saving} error={error} />
      <div className="add-camera__actions">
        <Button type="submit" icon="plus" loading={saving} disabled={!form.name.trim()}>Add camera</Button>
        <Button variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  )
}

/**
 * An MJPEG <img> that closes its connection on unmount. Chrome keeps loading
 * a multipart image after the element is removed, so leaving a project would
 * otherwise leave its stream open - and a local webcam can only be held by
 * one stream at a time.
 */
function MjpegStream(props) {
  const imgRef = useRef(null)
  // A ref callback rather than an effect cleanup: StrictMode runs effects
  // mount -> cleanup -> mount in development, and blanking src in that fake
  // cleanup fires onError, marking the stream failed before it ever loads.
  // Ref callbacks are not double-invoked, so this runs only on real unmount
  // (stable identity via useCallback, or React would re-run it every render).
  const setRef = useCallback((el) => {
    if (el) {
      imgRef.current = el
      return
    }
    if (imgRef.current) imgRef.current.src = ''
    imgRef.current = null
  }, [])
  return <img ref={setRef} {...props} />
}

function CameraTile({ cam, projectId, token, canEditSource, onCameraUpdated }) {
  const device = useCameraDevice(cam)
  const [clip, setClip] = useState(null)
  const [recording, setRecording] = useState(false)
  const [streamFailed, setStreamFailed] = useState(false)
  // Network cameras only: pausing just this viewer. A webcam is freed with
  // "Release webcam" instead, which is what makes it available elsewhere.
  const [streamStopped, setStreamStopped] = useState(false)
  const [edit, setEdit] = useState(null) // { value, saving, error } while editing the source
  const [confirmMove, setConfirmMove] = useState(false)

  const zoneLabel = cam.zone.replace('_', ' ')
  const deviceState = device.status?.state
  // "webcam" for device 0 (the laptop's own), "USB camera" for plugged-in ones.
  const noun = deviceNoun(cam.rtspUrl)
  const Noun = noun.charAt(0).toUpperCase() + noun.slice(1)
  const canControl = Boolean(device.status?.canControl)
  // A webcam camera streams only while the webcam is assigned to it.
  const showStream = device.local ? deviceState === 'here' && !streamFailed : !streamStopped && !streamFailed

  // A fresh assignment deserves a fresh attempt at the stream.
  useEffect(() => {
    if (deviceState === 'here') setStreamFailed(false)
  }, [deviceState])

  const recordClip = async () => {
    setRecording(true)
    setClip(null)
    try {
      const res = await api.post(`/cameras/${cam.id}/record-clip`)
      setClip({ url: res.data.clipUrl })
    } catch (err) {
      setClip({ error: err.response?.data?.error || 'Recording failed' })
    } finally {
      setRecording(false)
    }
  }

  const saveSource = async (value) => {
    setEdit((prev) => ({ ...prev, value, saving: true, error: '' }))
    try {
      const res = await api.patch(`/projects/${projectId}/cameras/${cam.id}`, { rtspUrl: value })
      setStreamFailed(false)
      setEdit(null)
      onCameraUpdated(res.data)
    } catch (err) {
      setEdit((prev) => ({ ...prev, saving: false, error: err.response?.data?.error || 'Failed to update source' }))
    }
  }

  const changeDevice = async (action) => {
    const ok = action === 'release' ? await device.release() : await device.assign(action === 'move')
    if (ok) onCameraUpdated(cam, { deviceChanged: true })
  }

  let placeholder = null
  if (device.local) {
    if (!device.status) {
      placeholder = device.error ? `${Noun} status unavailable — ${device.error}` : `Checking the ${noun}…`
    } else if (deviceState === 'free') {
      placeholder = `The ${deviceLabel(cam.rtspUrl)} is free. Choose "Use ${noun} here" to show it on this camera.`
    } else if (deviceState === 'elsewhere') {
      placeholder = `The ${deviceLabel(cam.rtspUrl)} is in use by ${holderLabel(device.status)}.`
    } else if (streamFailed) {
      placeholder = `Stream unavailable — the ${noun} could not be opened.`
    }
  } else if (streamStopped) {
    placeholder = 'Feed paused.'
  } else if (streamFailed) {
    placeholder = 'Stream unavailable — the camera is unreachable.'
  }

  return (
    <div className="camera-tile">
      <div className="camera-tile__head">
        <div className="camera-tile__name">
          <strong>{cam.name}</strong>
          <div className="ds-caption">
            {zoneLabel}
            {device.local && ` · ${deviceLabel(cam.rtspUrl)}`}
          </div>
        </div>
        {device.local && deviceState ? (
          <Badge variant={deviceState === 'here' ? 'success' : deviceState === 'free' ? 'neutral' : 'warning'} dot>
            {deviceState === 'here' ? `${Noun} in use here` : deviceState === 'free' ? `${Noun} free` : `${Noun} elsewhere`}
          </Badge>
        ) : (
          <Badge variant={statusVariant(cam.status)} dot>{cam.status}</Badge>
        )}
      </div>

      {/* ▼ EDIT: the video box of each camera tile and its "webcam free / in use" messages */}
      <div className="camera-tile__frame">
        {showStream && <span className="camera-tile__live" aria-hidden="true"><span />Live</span>}
        {showStream ? (
          /*
           * <img> cannot send an Authorization header, so the token is
           * passed as a query param. See authenticateTokenAllowQuery
           * server-side for why that is scoped to this one route.
           */
          <MjpegStream
            // Keyed on the source so re-pointing the camera opens a
            // fresh MJPEG connection instead of keeping the old one.
            key={cam.rtspUrl}
            src={`${API_BASE}/cameras/${cam.id}/stream?token=${encodeURIComponent(token || '')}`}
            alt={`Live view from ${cam.name} in the ${zoneLabel.toLowerCase()}`}
            onError={() => setStreamFailed(true)}
          />
        ) : (
          <p className="camera-tile__placeholder">
            <Icon name={device.local ? 'webcam' : 'wifi-off'} size={22} />
            <span>{placeholder}</span>
          </p>
        )}
      </div>

      <div className="camera-tile__controls">
        {device.local ? (
          canControl && (
            <>
              {deviceState === 'free' && (
                <Button size="sm" icon="webcam" onClick={() => changeDevice('assign')} disabled={device.busy}>
                  Use {noun} here
                </Button>
              )}
              {deviceState === 'elsewhere' && (
                <Button size="sm" icon="webcam" onClick={() => setConfirmMove(true)} disabled={device.busy}>
                  Move {noun} here
                </Button>
              )}
              {deviceState === 'here' && streamFailed && (
                <Button size="sm" icon="refresh-cw" onClick={() => setStreamFailed(false)}>Retry</Button>
              )}
              {deviceState === 'here' && (
                <Button size="sm" variant="secondary" icon="square" onClick={() => changeDevice('release')} disabled={device.busy}>
                  Release {noun}
                </Button>
              )}
            </>
          )
        ) : streamStopped || streamFailed ? (
          <Button
            size="sm"
            icon="play"
            onClick={() => {
              setStreamStopped(false)
              setStreamFailed(false)
            }}
          >
            Start feed
          </Button>
        ) : (
          <Button size="sm" variant="secondary" icon="pause" onClick={() => setStreamStopped(true)}>Stop feed</Button>
        )}

        {(!device.local || deviceState === 'here') && (
          <Button size="sm" variant="secondary" icon="video" onClick={recordClip} disabled={recording}>
            {recording ? 'Recording 30s…' : 'Record 30s clip'}
          </Button>
        )}
        {clip?.url && (
          <a className="camera-tile__clip" href={clip.url} target="_blank" rel="noreferrer">
            <Icon name="download" size={15} />Download clip
          </a>
        )}
        {clip?.error && <span className="ds-field__error">{clip.error}</span>}
        {canEditSource && !edit && (
          <Button size="sm" variant="ghost" icon="pencil" onClick={() => setEdit({ value: cam.rtspUrl, error: '' })}>
            Change source
          </Button>
        )}
      </div>

      {device.local && device.status && !canControl && (
        <p className="ds-caption" style={{ marginTop: 'var(--space-xs)' }}>
          Only an admin or an engineer on this project can move the {noun}.
        </p>
      )}
      {device.local && device.error && device.status && (
        <p className="ds-field__error" role="alert">{device.error}</p>
      )}

      {canEditSource && edit && (
        <form
          className="camera-tile__source-form"
          onSubmit={(e) => {
            e.preventDefault()
            saveSource(edit.value.trim())
          }}
        >
          <Input
            label={`Source for ${cam.name}`}
            value={edit.value}
            onChange={(e) => setEdit((prev) => ({ ...prev, value: e.target.value }))}
            hint="0 = laptop webcam, 1 = first USB camera (2, 3… for more), or an rtsp:// / http:// camera URL."
            error={edit.error}
            disabled={edit.saving}
          />
          <div className="ds-row">
            <Button size="sm" type="submit" disabled={edit.saving || !edit.value.trim()}>
              {edit.saving ? 'Saving…' : 'Save'}
            </Button>
            <Button size="sm" variant="secondary" disabled={edit.saving} onClick={() => saveSource(LAPTOP_WEBCAM_SOURCE)}>
              Use laptop webcam
            </Button>
            <Button size="sm" variant="ghost" disabled={edit.saving} onClick={() => setEdit(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}

      <Modal
        open={confirmMove}
        title={`Move the ${noun}?`}
        onClose={() => setConfirmMove(false)}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmMove(false)}>Cancel</Button>
            <Button
              onClick={async () => {
                setConfirmMove(false)
                await changeDevice('move')
              }}
            >
              Move {noun} here
            </Button>
          </>
        }
      >
        <p>
          The {deviceLabel(cam.rtspUrl)} is currently used by <strong>{holderLabel(device.status)}</strong>. Moving it
          here stops that feed and its safety detection.
        </p>
      </Modal>
    </div>
  )
}

export default function LiveMonitoringPage({ projectId, onCameraUpdated }) {
  const { token, user } = useContext(AuthContext)
  const [cameras, setCameras] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Mirrors the server: only ADMIN or an engineer (assignment is enforced there)
  // may re-point a camera.
  const canEditSource = user?.role === 'ADMIN' || user?.role === 'ENGINEER'

  useEffect(() => {
    const fetchCameras = async () => {
      setLoading(true)
      setError('')
      try {
        const res = await api.get(`/projects/${projectId}/cameras`)
        setCameras(res.data)
      } catch (err) {
        setError(err.response?.data?.error || 'Failed to load cameras')
      } finally {
        setLoading(false)
      }
    }
    if (projectId) fetchCameras()
  }, [projectId])

  const [adding, setAdding] = useState(false)

  const handleCameraAdded = (camera) => {
    setCameras((prev) => [camera, ...prev])
    setAdding(false)
    // Lets the safety-detection panel pick the new camera up too.
    onCameraUpdated?.(camera)
  }

  const handleCameraUpdated = (updated, change = {}) => {
    if (!change.deviceChanged) {
      setCameras((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
    }
    onCameraUpdated?.(updated)
  }

  return (
    <Card
      title="Live monitoring"
      icon="cctv"
      subtitle={cameras.length ? `${cameras.length} camera(s)` : undefined}
      actions={
        canEditSource && !adding ? (
          <Button size="sm" variant="secondary" icon="plus" onClick={() => setAdding(true)}>Add camera</Button>
        ) : null
      }
    >
      {adding && <AddCameraForm projectId={projectId} onAdded={handleCameraAdded} onCancel={() => setAdding(false)} />}
      {/* ▼ EDIT: camera tiles grid. Tile size/columns: App.css "Camera grid" */}
      {loading && <div className="camera-grid"><Skeleton height={220} radius={16} /><Skeleton height={220} radius={16} /></div>}
      {!loading && error && <p className="ds-field__error" role="alert">{error}</p>}
      {!loading && !error && cameras.length === 0 && !adding && (
        <EmptyState
          compact
          icon="cctv"
          title="No cameras yet"
          message={canEditSource ? 'Add a camera to start live monitoring and safety detection.' : 'Cameras added to this project will appear here.'}
          action={canEditSource ? <Button size="sm" icon="plus" onClick={() => setAdding(true)}>Add camera</Button> : null}
        />
      )}

      {!loading && cameras.length > 0 && (
        <div className="camera-grid">
          {cameras.map((cam) => (
            <CameraTile
              key={cam.id}
              cam={cam}
              projectId={projectId}
              token={token}
              canEditSource={canEditSource}
              onCameraUpdated={handleCameraUpdated}
            />
          ))}
        </div>
      )}
    </Card>
  )
}
