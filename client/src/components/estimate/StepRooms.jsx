import { useState } from 'react'
import { Button, Card, Collapsible, EmptyState, Grid, Icon, useConfirm } from '../ui'
import { Metric, NumField, SaveStatus, SelectField, TextField } from './fields'
import { toBody, toForm, useAutosave } from './useEstimate'

const ROOM_TYPES = ['BEDROOM', 'BATHROOM', 'KITCHEN', 'DINING', 'LIVING', 'DRAWING', 'TV_LOUNGE', 'STORAGE', 'SERVANT', 'STAIRCASE', 'BALCONY', 'TERRACE', 'GARAGE', 'CORRIDOR', 'OTHER']
const ROOM_FIELDS = ['name', 'type', 'floorId', 'lengthFt', 'widthFt', 'heightFt', 'floorAreaSqft', 'ceilingAreaSqft', 'wallThicknessIn', 'doorCount', 'doorWidthFt', 'doorHeightFt', 'windowCount', 'windowWidthFt', 'windowHeightFt', 'floorFinish', 'wallFinish', 'ceilingType', 'flooringMaterial']
const WALL_FIELDS = ['name', 'roomId', 'kind', 'masonryUnit', 'lengthFt', 'heightFt', 'thicknessIn', 'openingsAreaSqft']
const label = (v) => v.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

function RoomCard({ room, floors, update, onDuplicate, onDelete, canEdit }) {
  const [form, setForm] = useState(() => toForm(room, ROOM_FIELDS))
  const [saved, setSaved] = useState(room)
  const { status, error } = useAutosave(form, async (f) => setSaved(await update(room.id, {
    ...toBody(f),
    doorCount: f.doorCount === '' ? 0 : Number(f.doorCount),
    windowCount: f.windowCount === '' ? 0 : Number(f.windowCount),
  })), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const m = saved.metrics || {}
  const dims = [form.lengthFt, form.widthFt].every(Boolean) ? `${form.lengthFt} × ${form.widthFt} ft` : 'dimensions not entered'
  return (
    <Collapsible
      className="est-room"
      title={form.name || 'Room'}
      subtitle={`${form.type ? label(form.type) : 'Room'} · ${dims}${m.floorArea ? ` · ${Number(m.floorArea).toLocaleString()} sq ft` : ''}`}
      defaultOpen={false}
      actions={
        <>
          <SaveStatus status={status} error={error} />
          {canEdit && <Button size="sm" variant="ghost" icon="copy" onClick={() => onDuplicate(room)}>Duplicate</Button>}
          {canEdit && <Button size="sm" variant="ghost" icon="trash-2" aria-label={`Delete ${form.name}`} onClick={() => onDelete(room)} />}
        </>
      }
    >
      <fieldset disabled={!canEdit} className="est-fieldset">
        <Grid columns={3}>
          <TextField label="Name" value={form.name} maxLength={80} onChange={set('name')} />
          <SelectField label="Type" value={form.type} onChange={set('type')} options={ROOM_TYPES.map((t) => ({ value: t, label: label(t) }))} placeholder="Choose…" />
          <SelectField label="Floor" value={form.floorId} onChange={set('floorId')} options={floors.map((f) => ({ value: f.id, label: f.name }))} placeholder="Not assigned" />
          <NumField label="Length" unit="ft" value={form.lengthFt} onChange={set('lengthFt')} />
          <NumField label="Width" unit="ft" value={form.widthFt} onChange={set('widthFt')} />
          <NumField label="Wall height" unit="ft" value={form.heightFt} onChange={set('heightFt')} />
          <NumField label="Wall thickness" unit="in" max={120} value={form.wallThicknessIn} onChange={set('wallThicknessIn')} />
          <NumField label="Floor area override" unit="sq ft" value={form.floorAreaSqft} onChange={set('floorAreaSqft')} hint="Leave blank to use length × width" />
          <NumField label="Ceiling area override" unit="sq ft" value={form.ceilingAreaSqft} onChange={set('ceilingAreaSqft')} hint="Leave blank to use the floor area" />
        </Grid>
        <h4 className="est-minihead">Doors & windows</h4>
        <Grid columns={3}>
          <NumField label="Doors" integer max={100} value={form.doorCount} onChange={set('doorCount')} />
          <NumField label="Door width" unit="ft" max={100} value={form.doorWidthFt} onChange={set('doorWidthFt')} />
          <NumField label="Door height" unit="ft" max={100} value={form.doorHeightFt} onChange={set('doorHeightFt')} />
          <NumField label="Windows" integer max={100} value={form.windowCount} onChange={set('windowCount')} />
          <NumField label="Window width" unit="ft" max={100} value={form.windowWidthFt} onChange={set('windowWidthFt')} />
          <NumField label="Window height" unit="ft" max={100} value={form.windowHeightFt} onChange={set('windowHeightFt')} />
        </Grid>
        <h4 className="est-minihead">Finishes</h4>
        <Grid columns={2}>
          <TextField label="Floor finish" value={form.floorFinish} maxLength={60} onChange={set('floorFinish')} placeholder="e.g. Porcelain tiles" />
          <TextField label="Flooring material" value={form.flooringMaterial} maxLength={60} onChange={set('flooringMaterial')} />
          <TextField label="Wall finish" value={form.wallFinish} maxLength={60} onChange={set('wallFinish')} placeholder="e.g. Emulsion paint" />
          <TextField label="Ceiling type" value={form.ceilingType} maxLength={60} onChange={set('ceilingType')} placeholder="e.g. Plaster, false ceiling" />
        </Grid>
      </fieldset>
      <div className="est-metrics" aria-label="Calculated from the dimensions">
        <Metric label="Floor area" value={m.floorArea} unit="sq ft" />
        <Metric label="Volume" value={m.volume} unit="cft" />
        <Metric label="Wall surface (net)" value={m.netWallArea} unit="sq ft" />
        <Metric label="Openings" value={m.openingsArea} unit="sq ft" />
        <Metric label="Ceiling area" value={m.ceilingArea} unit="sq ft" />
        <Metric label="Paint area" value={m.paintArea} unit="sq ft" />
        <Metric label="Flooring" value={m.flooringArea} unit="sq ft" />
        <Metric label="Wall volume" value={m.wallVolume} unit="cft" />
      </div>
    </Collapsible>
  )
}

function WallRow({ wall, rooms, update, onDelete, canEdit }) {
  const [form, setForm] = useState(() => toForm(wall, WALL_FIELDS))
  const [saved, setSaved] = useState(wall)
  const { status, error } = useAutosave(form, async (f) => setSaved(await update(wall.id, toBody(f))), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const m = saved.metrics || {}
  return (
    <div className="est-item">
      <fieldset disabled={!canEdit} className="est-fieldset est-item__grid est-item__grid--wall">
        <TextField label="Wall" value={form.name} maxLength={80} onChange={set('name')} />
        <SelectField label="Room" value={form.roomId} onChange={set('roomId')} options={rooms.map((r) => ({ value: r.id, label: r.name }))} placeholder="None (external/boundary)" />
        <SelectField label="Kind" value={form.kind} onChange={set('kind')} options={[{ value: 'INTERNAL', label: 'Internal' }, { value: 'EXTERNAL', label: 'External' }]} />
        <SelectField label="Masonry" value={form.masonryUnit} onChange={set('masonryUnit')} options={[{ value: 'BRICK', label: 'Brick' }, { value: 'BLOCK', label: 'Block' }]} />
        <NumField label="Length" unit="ft" required value={form.lengthFt} onChange={set('lengthFt')} />
        <NumField label="Height" unit="ft" required value={form.heightFt} onChange={set('heightFt')} />
        <NumField label="Thickness" unit="in" min={0.1} max={120} required value={form.thicknessIn} onChange={set('thicknessIn')} />
        <NumField label="Openings" unit="sq ft" value={form.openingsAreaSqft} onChange={set('openingsAreaSqft')} hint="Doors + windows in this wall" />
      </fieldset>
      <div className="est-item__foot">
        <Metric label="Total area" value={m.grossArea} unit="sq ft" />
        <Metric label="Opening deduction" value={m.openingsArea} unit="sq ft" />
        <Metric label="Net area" value={m.netArea} unit="sq ft" />
        <Metric label="Volume" value={m.volume} unit="cft" />
        <SaveStatus status={status} error={error} />
        {canEdit && <Button size="sm" variant="ghost" icon="trash-2" onClick={() => onDelete(wall)}>Delete</Button>}
      </div>
    </div>
  )
}

export default function StepRooms({ est, canEdit }) {
  const { data } = est
  const { confirm, dialog } = useConfirm()
  const [error, setError] = useState('')
  const floors = data.floors

  const addRoom = async () => {
    setError('')
    try {
      await est.create('rooms', 'rooms', { name: `Room ${data.rooms.length + 1}`, floorId: floors[0]?.id || null, sortOrder: data.rooms.length })
    } catch (err) { setError(err.response?.data?.error || 'Could not add the room') }
  }
  const duplicate = async (room) => {
    try { await est.duplicateRoom(room.id) } catch (err) { setError(err.response?.data?.error || 'Could not duplicate the room') }
  }
  const removeRoom = async (room) => {
    if (!(await confirm({ title: 'Delete room', message: `Delete ${room.name}? Walls linked to it are deleted too.`, confirmLabel: 'Delete room' }))) return
    await est.remove('rooms', 'rooms', room.id)
    est.setData((d) => ({ ...d, walls: d.walls.filter((w) => w.roomId !== room.id) }))
  }
  const addWall = async (kind) => {
    setError('')
    try {
      await est.create('walls', 'walls', { name: `${kind === 'EXTERNAL' ? 'External' : 'Internal'} wall ${data.walls.length + 1}`, kind, lengthFt: 10, heightFt: 10, thicknessIn: kind === 'EXTERNAL' ? 9 : 4.5 })
    } catch (err) { setError(err.response?.data?.error || 'Could not add the wall') }
  }
  const removeWall = async (wall) => {
    if (!(await confirm({ title: 'Delete wall', message: `Delete ${wall.name}?`, confirmLabel: 'Delete wall' }))) return
    await est.remove('walls', 'walls', wall.id)
  }

  const byFloor = [...floors.map((f) => ({ key: f.id, name: f.name, rooms: data.rooms.filter((r) => r.floorId === f.id) })), { key: 'none', name: 'Not assigned to a floor', rooms: data.rooms.filter((r) => !r.floorId || !floors.some((f) => f.id === r.floorId)) }].filter((g) => g.rooms.length)

  return (
    <div className="est-step">
      {dialog}
      {error && <p className="ds-field__error" role="alert"><Icon name="circle-alert" size={14} />{error}</p>}
      <Card
        title="Rooms & spaces"
        icon="ruler"
        subtitle="Dimensions drive suggested plaster, paint, ceiling and flooring quantities. All optional - leave rooms out and enter BOQ quantities directly if you prefer."
        actions={canEdit && <Button size="sm" icon="plus" onClick={addRoom}>Add room</Button>}
      >
        {data.rooms.length === 0
          ? <EmptyState compact icon="ruler" title="No rooms yet" message="Add rooms with their dimensions, doors and windows, or skip this step." action={canEdit && <Button size="sm" icon="plus" onClick={addRoom}>Add room</Button>} />
          : byFloor.map((g) => (
            <div key={g.key} className="est-group">
              <h4 className="est-group__title">{g.name} <span className="ds-caption">({g.rooms.length})</span></h4>
              {g.rooms.map((r) => <RoomCard key={r.id} room={r} floors={floors} update={(id, body) => est.update('rooms', 'rooms', id, body)} onDuplicate={duplicate} onDelete={removeRoom} canEdit={canEdit} />)}
            </div>
          ))}
      </Card>

      <Card
        title="Walls"
        icon="layers"
        subtitle="Brick and block quantities come from walls only (room perimeters would count shared walls twice). Area minus openings × thickness gives the masonry volume."
        actions={canEdit && (
          <>
            <Button size="sm" variant="secondary" icon="plus" onClick={() => addWall('INTERNAL')}>Internal wall</Button>
            <Button size="sm" variant="secondary" icon="plus" onClick={() => addWall('EXTERNAL')}>External wall</Button>
          </>
        )}
      >
        {data.walls.length === 0
          ? <EmptyState compact icon="layers" title="No walls yet" message="Optional. Add walls to get suggested bricks/blocks, cement and sand." />
          : data.walls.map((w) => <WallRow key={w.id} wall={w} rooms={data.rooms} update={(id, body) => est.update('walls', 'walls', id, body)} onDelete={removeWall} canEdit={canEdit} />)}
      </Card>
    </div>
  )
}
