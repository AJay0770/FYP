import { useState } from 'react'
import { Button, Card, Collapsible, EmptyState, Grid, Icon, useConfirm } from '../ui'
import { NumField, SaveStatus, SelectField, TextField } from './fields'
import { toBody, toForm, useAutosave } from './useEstimate'

const UNITS = [
  { value: 'MARLA', label: 'Marla' },
  { value: 'KANAL', label: 'Kanal' },
  { value: 'SQFT', label: 'Square feet' },
  { value: 'SQYD', label: 'Square yards' },
]
const LAND_FIELDS = ['plotAreaInput', 'plotAreaUnit', 'plotLengthFt', 'plotWidthFt', 'frontFt', 'backFt', 'coveredAreaSqft', 'openAreaSqft', 'numberOfFloors', 'roofAreaSqft', 'lawnAreaSqft', 'parkingAreaSqft', 'outdoorAreaSqft', 'notes']
const COUNTS = [
  ['bedrooms', 'Bedrooms'], ['bathrooms', 'Bathrooms'], ['kitchens', 'Kitchens'], ['diningRooms', 'Dining'], ['livingRooms', 'Living'],
  ['drawingRooms', 'Drawing rooms'], ['tvLounges', 'TV lounges'], ['storageRooms', 'Storage'], ['servantRooms', 'Servant rooms'],
  ['staircases', 'Staircases'], ['balconies', 'Balconies'], ['terraces', 'Terraces'],
]
const BUILDING_TYPES = [
  { value: 'RESIDENTIAL_HOUSE', label: 'Residential house' }, { value: 'APARTMENT', label: 'Apartment building' },
  { value: 'COMMERCIAL', label: 'Commercial' }, { value: 'MIXED_USE', label: 'Mixed use' }, { value: 'OTHER', label: 'Other' },
]
const CONSTRUCTION_TYPES = [
  { value: 'RCC_FRAME', label: 'RCC frame structure' }, { value: 'LOAD_BEARING', label: 'Load-bearing masonry' },
  { value: 'STEEL_FRAME', label: 'Steel frame' }, { value: 'OTHER', label: 'Other' },
]

function LandCard({ land, saveLand, canEdit }) {
  const [form, setForm] = useState(() => ({ ...toForm(land, LAND_FIELDS), plotAreaUnit: land?.plotAreaUnit || 'MARLA', hasBasement: Boolean(land?.hasBasement) }))
  const [saved, setSaved] = useState(land)
  const { status, error } = useAutosave(form, async (f) => setSaved(await saveLand({ ...toBody(f), hasBasement: f.hasBasement })), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <Card title="Land" icon="house" subtitle="All optional - fill in what you know." actions={<SaveStatus status={status} error={error} />}>
      <fieldset disabled={!canEdit} className="est-fieldset">
        <Grid columns={3}>
          <NumField label="Plot area" value={form.plotAreaInput} onChange={set('plotAreaInput')}
            hint={saved?.plotAreaSqft ? `= ${Number(saved.plotAreaSqft).toLocaleString()} sq ft` : 'Converted to sq ft with the configured marla size'} />
          <SelectField label="Unit" value={form.plotAreaUnit} onChange={set('plotAreaUnit')} options={UNITS} />
          <NumField label="Number of floors" integer max={200} value={form.numberOfFloors} onChange={set('numberOfFloors')} />
          <NumField label="Plot length" unit="ft" value={form.plotLengthFt} onChange={set('plotLengthFt')} />
          <NumField label="Plot width" unit="ft" value={form.plotWidthFt} onChange={set('plotWidthFt')} />
          <label className="est-check"><input type="checkbox" checked={form.hasBasement} onChange={(e) => set('hasBasement')(e.target.checked)} /> Basement</label>
          <NumField label="Front" unit="ft" value={form.frontFt} onChange={set('frontFt')} />
          <NumField label="Back" unit="ft" value={form.backFt} onChange={set('backFt')} />
          <NumField label="Roof area" unit="sq ft" value={form.roofAreaSqft} onChange={set('roofAreaSqft')} />
          <NumField label="Covered area" unit="sq ft" value={form.coveredAreaSqft} onChange={set('coveredAreaSqft')} />
          <NumField label="Open area" unit="sq ft" value={form.openAreaSqft} onChange={set('openAreaSqft')} />
          <NumField label="Lawn / garden" unit="sq ft" value={form.lawnAreaSqft} onChange={set('lawnAreaSqft')} />
          <NumField label="Parking" unit="sq ft" value={form.parkingAreaSqft} onChange={set('parkingAreaSqft')} />
          <NumField label="Other outdoor" unit="sq ft" value={form.outdoorAreaSqft} onChange={set('outdoorAreaSqft')} />
        </Grid>
        <TextField label="Notes" value={form.notes} onChange={set('notes')} maxLength={2000} />
      </fieldset>
    </Card>
  )
}

function BuildingCard({ building, saveBuilding, canEdit }) {
  const [form, setForm] = useState(() => ({
    buildingType: building?.buildingType || '', constructionType: building?.constructionType || '', scope: building?.scope || 'COMPLETE',
    ...Object.fromEntries(COUNTS.map(([k]) => [k, String(building?.[k] ?? 0)])),
    customSpaces: building?.customSpaces || [],
  }))
  const { status, error } = useAutosave(form, (f) => saveBuilding({
    ...f,
    buildingType: f.buildingType || null,
    constructionType: f.constructionType || null,
    ...Object.fromEntries(COUNTS.map(([k]) => [k, f[k] === '' ? 0 : Number(f[k])])),
    customSpaces: f.customSpaces.filter((s) => s.name.trim()).map((s) => ({ name: s.name.trim(), quantity: Number(s.quantity) || 0 })),
  }), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  const setSpace = (i, patch) => setForm((f) => ({ ...f, customSpaces: f.customSpaces.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  return (
    <Card title="Building" icon="building-2" actions={<SaveStatus status={status} error={error} />}>
      <fieldset disabled={!canEdit} className="est-fieldset">
        <Grid columns={3}>
          <SelectField label="Building type" value={form.buildingType} onChange={set('buildingType')} options={BUILDING_TYPES} placeholder="Choose…" />
          <SelectField label="Construction type" value={form.constructionType} onChange={set('constructionType')} options={CONSTRUCTION_TYPES} placeholder="Choose…" />
          <SelectField label="Scope" value={form.scope} onChange={set('scope')} options={[{ value: 'COMPLETE', label: 'Complete (grey + finishing)' }, { value: 'GREY_STRUCTURE', label: 'Grey structure only' }]} />
        </Grid>
        <div className="est-counts">
          {COUNTS.map(([k, label]) => <NumField key={k} label={label} integer max={1000} value={form[k]} onChange={set(k)} />)}
        </div>
        <div className="est-subhead">
          <h4>Custom spaces</h4>
          <Button size="sm" variant="secondary" icon="plus" onClick={() => set('customSpaces')([...form.customSpaces, { name: '', quantity: 1 }])} disabled={form.customSpaces.length >= 50}>Add space</Button>
        </div>
        {form.customSpaces.length === 0 ? <p className="ds-muted">e.g. Prayer room, Home office, Gym</p> : form.customSpaces.map((s, i) => (
          <div key={i} className="est-row">
            <TextField label="Space" value={s.name} maxLength={60} onChange={(v) => setSpace(i, { name: v })} />
            <NumField label="Quantity" integer max={1000} value={String(s.quantity)} onChange={(v) => setSpace(i, { quantity: v })} />
            <Button variant="ghost" icon="trash-2" aria-label={`Remove ${s.name || 'space'}`} onClick={() => set('customSpaces')(form.customSpaces.filter((_, j) => j !== i))} />
          </div>
        ))}
      </fieldset>
    </Card>
  )
}

function FloorRow({ floor, update, onDelete, canEdit }) {
  const [form, setForm] = useState(() => toForm(floor, ['name', 'level', 'areaSqft']))
  const { status, error } = useAutosave(form, (f) => update(floor.id, { ...toBody(f), level: f.level === '' ? undefined : Number(f.level) }), { enabled: canEdit })
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))
  return (
    <div className="est-row">
      <TextField label="Floor name" value={form.name} maxLength={60} onChange={set('name')} disabled={!canEdit} />
      <NumField label="Level" integer min={-5} max={200} value={form.level} onChange={set('level')} disabled={!canEdit} hint="0 = ground, -1 = basement" />
      <NumField label="Floor area" unit="sq ft" value={form.areaSqft} onChange={set('areaSqft')} disabled={!canEdit} />
      <div className="est-row__end">
        <SaveStatus status={status} error={error} />
        {canEdit && <Button variant="ghost" icon="trash-2" aria-label={`Delete ${floor.name}`} onClick={() => onDelete(floor)} />}
      </div>
    </div>
  )
}

const FLOOR_NAMES = { '-1': 'Basement', 0: 'Ground floor', 1: 'First floor', 2: 'Second floor', 3: 'Third floor' }

export default function StepLand({ est, canEdit }) {
  const { data } = est
  const { confirm, dialog } = useConfirm()
  const [floorError, setFloorError] = useState('')

  const addFloor = async () => {
    setFloorError('')
    const levels = data.floors.map((f) => f.level)
    const level = levels.length ? Math.max(...levels) + 1 : 0
    try {
      await est.create('floors', 'floors', { name: FLOOR_NAMES[level] || `Floor ${level}`, level })
    } catch (err) {
      setFloorError(err.response?.data?.error || 'Could not add the floor')
    }
  }
  const deleteFloor = async (floor) => {
    if (!(await confirm({ title: 'Delete floor', message: `Delete ${floor.name}? Rooms on it are kept but no longer assigned to a floor.`, confirmLabel: 'Delete floor' }))) return
    await est.remove('floors', 'floors', floor.id)
  }

  return (
    <div className="est-step">
      {dialog}
      <LandCard land={data.land} saveLand={est.saveLand} canEdit={canEdit} />
      <BuildingCard building={data.building} saveBuilding={est.saveBuilding} canEdit={canEdit} />
      <Collapsible
        title="Floors"
        icon="layers"
        subtitle={`${data.floors.length} floor(s) - used to group rooms`}
        actions={canEdit && <Button size="sm" variant="secondary" icon="plus" onClick={addFloor}>Add floor</Button>}
      >
        {floorError && <p className="ds-field__error" role="alert"><Icon name="circle-alert" size={14} />{floorError}</p>}
        {data.floors.length === 0
          ? <EmptyState compact icon="layers" title="No floors yet" message="Add the ground floor and any upper floors or basement." />
          : data.floors.map((f) => <FloorRow key={f.id} floor={f} update={(id, body) => est.update('floors', 'floors', id, body)} onDelete={deleteFloor} canEdit={canEdit} />)}
      </Collapsible>
    </div>
  )
}
