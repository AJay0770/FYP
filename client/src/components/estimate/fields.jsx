import { Badge, Icon, Input, Select } from '../ui'
import { numberProblem } from './useEstimate'

/** Number input with a unit suffix in the label and inline range validation. */
export function NumField({ label, unit, value, onChange, min = 0, max, integer = false, hint, serverError, ...props }) {
  const problem = numberProblem(value, { min, max, integer })
  return (
    <Input
      label={unit ? `${label} (${unit})` : label}
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      min={min}
      max={max}
      step={integer ? 1 : 'any'}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      error={problem || serverError}
      hint={hint}
      {...props}
    />
  )
}

export function TextField({ label, value, onChange, ...props }) {
  return <Input label={label} value={value} onChange={(e) => onChange(e.target.value)} {...props} />
}

export function SelectField({ label, value, onChange, options, placeholder, ...props }) {
  return (
    <Select label={label} value={value} onChange={(e) => onChange(e.target.value)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Select>
  )
}

/** "Saving… / Saved / Couldn't save" pill for autosaving editors. */
export function SaveStatus({ status, error }) {
  if (status === 'idle') return null
  if (status === 'error') return <span className="est-save est-save--error" role="alert"><Icon name="circle-alert" size={14} />{error || "Couldn't save"}</span>
  if (status === 'saved') return <span className="est-save est-save--ok" role="status"><Icon name="check" size={14} />Saved</span>
  return <span className="est-save" role="status"><Icon name="loader-circle" size={14} className="est-spin" />Saving…</span>
}

/** A computed figure (read-only) with its unit. */
export function Metric({ label, value, unit }) {
  return (
    <div className="est-metric">
      <span className="est-metric__label">{label}</span>
      <span className="est-metric__value ds-num">{value === null || value === undefined ? '—' : `${Number(value).toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ''}`}</span>
    </div>
  )
}

export const ApproxBadge = () => <Badge variant="warning" icon="triangle-alert">Approximate, verify with structural engineer</Badge>
