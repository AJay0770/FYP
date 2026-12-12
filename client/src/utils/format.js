/**
 * Display formatting only - no business rules. Money arrives from the API as
 * Prisma Decimal values serialised to strings (e.g. budgetEstimate "2500000"),
 * so everything goes through toNumber() rather than assuming a JS number.
 */

const PKR = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', maximumFractionDigits: 0 })
const PKR_COMPACT = new Intl.NumberFormat('en-PK', {
  style: 'currency',
  currency: 'PKR',
  notation: 'compact',
  maximumSignificantDigits: 3,
})
const INT = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 })

export function toNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

/** "Rs 2,500,000" */
export const formatPKR = (value) => {
  const n = toNumber(value)
  return n === null ? '—' : PKR.format(n)
}

const PKR_2 = new Intl.NumberFormat('en-PK', { style: 'currency', currency: 'PKR', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "Rs 1,250.50" - unit prices, where paisa matter (the old display used toFixed(2)). */
export const formatPKR2 = (value) => {
  const n = toNumber(value)
  return n === null ? '—' : PKR_2.format(n)
}

/** "Rs 2.5M" - for KPI tiles; the full figure goes in a title/tooltip. */
export const formatPKRCompact = (value) => {
  const n = toNumber(value)
  return n === null ? '—' : PKR_COMPACT.format(n)
}

/** "+Rs 10,200" / "−Rs 3,000" - for differences between budgets or versions. */
export const formatSignedPKR = (value) => {
  const n = toNumber(value)
  if (n === null) return '—'
  if (n === 0) return PKR.format(0)
  return `${n > 0 ? '+' : '−'}${PKR.format(Math.abs(n))}`
}

/** "7.1%" / "+7.1%" (signed when asked). */
export const formatPct = (value, { signed = false } = {}) => {
  const n = toNumber(value)
  if (n === null) return '—'
  const t = `${Math.abs(n).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`
  return signed ? `${n > 0 ? '+' : n < 0 ? '−' : ''}${t}` : (n < 0 ? `−${t}` : t)
}

/** Quantities: up to 3 decimals, thousands separators. */
export const formatQty = (value) => {
  const n = toNumber(value)
  return n === null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 3 })
}

/** "PLUMBING_FITTINGS" -> "Plumbing fittings" */
export const humanize = (value) => (value || '').toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())

export const formatInt = (value) => {
  const n = toNumber(value)
  return n === null ? '—' : INT.format(n)
}

/** "12 Mar 2026" */
export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Days until the planned completion date (negative once it has passed).
 * Calendar arithmetic on the project's own dates - not a progress estimate.
 */
export function daysUntil(value, now = Date.now()) {
  const t = new Date(value).getTime()
  if (!Number.isFinite(t)) return null
  return Math.ceil((t - now) / DAY_MS)
}

/** "18 days left" / "Due today" / "5 days past planned completion" */
export function describeDaysLeft(days) {
  if (days === null) return '—'
  if (days === 0) return 'Due today'
  if (days > 0) return `${INT.format(days)} day${days === 1 ? '' : 's'} left`
  const late = Math.abs(days)
  return `${INT.format(late)} day${late === 1 ? '' : 's'} past planned completion`
}

/**
 * The system-calculated estimated budget for a project card/table: the
 * finalized estimate, else the draft (marked), else "No estimate yet". The
 * client-assigned budget is shown separately (project.clientBudget).
 */
export const estimateText = (project) =>
  project?.estimatedBudget == null ? 'No estimate yet' : `${formatPKR(project.estimatedBudget)}${project.estimatedBudgetIsDraft ? ' (draft)' : ''}`

export const statusLabel = (status) => (status || '').replace('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
