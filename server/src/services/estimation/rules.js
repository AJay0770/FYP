/**
 * Reading EstimationRule values.
 *
 * The calculation module has NO built-in coefficients: every rate, ratio and
 * factor comes from the EstimationRule table (seeded with editable defaults,
 * see defaults.js). A missing rule is an error, not a silent fallback, so a
 * deleted or misnamed rule can never quietly produce a wrong estimate.
 */
const { d } = require('./decimal');

class MissingRuleError extends Error {
  constructor(key) {
    super(`Estimation rule "${key}" is not configured`);
    this.name = 'MissingRuleError';
    this.ruleKey = key;
  }
}

/** rows: [{ key, value }] (DB rows or plain objects) -> Map key -> Decimal. */
function ruleMap(rows) {
  return new Map((rows || []).map((r) => [r.key, d(r.value)]));
}

function rule(rules, key) {
  const value = rules instanceof Map ? rules.get(key) : rules?.[key] !== undefined ? d(rules[key]) : undefined;
  if (value === undefined || value === null) throw new MissingRuleError(key);
  return value;
}

module.exports = { ruleMap, rule, MissingRuleError };
