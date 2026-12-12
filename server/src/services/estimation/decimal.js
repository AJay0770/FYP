/**
 * Decimal helpers for every estimation calculation.
 *
 * Money and quantities never go through JS floats: Prisma already ships
 * decimal.js (as Prisma.Decimal), and Prisma returns Decimal columns as that
 * type, so using it here needs no new dependency and no conversions.
 */
const { Prisma } = require('@prisma/client');

const Decimal = Prisma.Decimal;
const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

/** Anything numeric-ish (number, string, Decimal, null) -> Decimal. null/'' -> 0. */
function d(value) {
  if (value === null || value === undefined || value === '') return ZERO;
  if (Decimal.isDecimal(value)) return value;
  return new Decimal(value);
}

/** null-preserving variant: null/undefined/'' stay null. */
function dOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  return d(value);
}

const money = (value) => d(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const qty = (value) => d(value).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
const area = (value) => d(value).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

const sum = (values) => values.reduce((acc, v) => acc.plus(d(v)), ZERO);
const pctOf = (base, pct) => d(base).times(d(pct)).dividedBy(HUNDRED);
const maxZero = (value) => Decimal.max(ZERO, d(value));

/** Safe ratio as a percentage; null when the base is zero. */
function percent(part, whole) {
  const w = d(whole);
  if (w.isZero()) return null;
  return d(part).dividedBy(w).times(HUNDRED).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** Decimal -> string for JSON (keeps exact values; the client formats them). */
const s = (value) => (value === null || value === undefined ? null : d(value).toString());

module.exports = { Decimal, ZERO, HUNDRED, d, dOrNull, money, qty, area, sum, pctOf, maxZero, percent, s };
