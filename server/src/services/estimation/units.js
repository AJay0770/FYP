/**
 * Area unit conversion. Canonical storage is square feet. Marla and kanal
 * sizes vary by region, so their factors are EstimationRule values
 * (defaults: 1 marla = 272.25 sq ft, 1 kanal = 20 marla).
 */
const { d } = require('./decimal');
const { rule } = require('./rules');

const AREA_UNITS = ['SQFT', 'SQYD', 'MARLA', 'KANAL'];

function sqftPerUnit(unit, rules) {
  switch (unit) {
    case 'SQFT': return d(1);
    case 'SQYD': return rule(rules, 'SQFT_PER_SQYD');
    case 'MARLA': return rule(rules, 'SQFT_PER_MARLA');
    case 'KANAL': return rule(rules, 'SQFT_PER_MARLA').times(rule(rules, 'MARLA_PER_KANAL'));
    default: throw new Error(`Unknown area unit "${unit}"`);
  }
}

const toSqft = (value, unit, rules) => d(value).times(sqftPerUnit(unit, rules));
const fromSqft = (sqft, unit, rules) => d(sqft).dividedBy(sqftPerUnit(unit, rules));

module.exports = { AREA_UNITS, sqftPerUnit, toSqft, fromSqft };
