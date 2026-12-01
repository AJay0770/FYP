/**
 * The two budgets side by side, plus actual spend, and the warnings that
 * come out of comparing them. Thresholds are EstimationRule values
 * (defaults 80% and 100%), passed in - nothing is hard-coded here.
 */
const { d, money, percent, maxZero } = require('./decimal');
const { rule } = require('./rules');

/**
 * estimatedTotal: system-calculated (finalized, else current draft) or null.
 * clientBudget:   client-assigned, or null.
 * actualTotal:    real spend so far.
 */
function compareBudgets({ estimatedTotal, clientBudget, actualTotal }) {
  const est = estimatedTotal === null || estimatedTotal === undefined ? null : money(estimatedTotal);
  const client = clientBudget === null || clientBudget === undefined ? null : money(clientBudget);
  const actual = money(actualTotal || 0);
  return {
    estimatedTotal: est,
    clientBudget: client,
    actualTotal: actual,
    // Positive = the client budget covers the estimate with room to spare.
    difference: est !== null && client !== null ? money(client.minus(est)) : null,
    utilizationPct: client !== null ? percent(actual, client) : null,
    estimateUtilizationPct: est !== null ? percent(actual, est) : null,
    remaining: client !== null ? money(client.minus(actual)) : null,
    potentialOverBudget: est !== null && client !== null ? money(maxZero(est.minus(client))) : null,
  };
}

/**
 * phases: [{ name, allocatedBudget, actual }]
 * priceImpact: { pct } - how far current prices move the finalized estimate.
 * Returns [{ code, level: 'warning' | 'danger', message, ... }].
 */
function budgetWarnings({ estimatedTotal, clientBudget, actualTotal, phases = [], priceImpactPct = null }, rules) {
  const approach = rule(rules, 'WARN_APPROACHING_PCT');
  const exceed = rule(rules, 'WARN_EXCEEDED_PCT');
  const priceLimit = rule(rules, 'WARN_PRICE_CHANGE_PCT');
  const out = [];
  const actual = d(actualTotal || 0);

  const level = (pct) => (pct === null ? null : pct.greaterThanOrEqualTo(exceed) ? 'danger' : pct.greaterThanOrEqualTo(approach) ? 'warning' : null);

  if (estimatedTotal !== null && estimatedTotal !== undefined && !d(estimatedTotal).isZero()) {
    const pct = percent(actual, estimatedTotal);
    const lv = level(pct);
    if (lv) {
      out.push({
        code: lv === 'danger' ? 'ACTUAL_EXCEEDS_ESTIMATE' : 'ACTUAL_APPROACHING_ESTIMATE',
        level: lv,
        pct: pct.toString(),
        message: lv === 'danger'
          ? `Actual spend has reached ${pct}% of the estimated budget.`
          : `Actual spend is at ${pct}% of the estimated budget.`,
      });
    }
  }
  if (clientBudget !== null && clientBudget !== undefined && !d(clientBudget).isZero()) {
    const pct = percent(actual, clientBudget);
    const lv = level(pct);
    if (lv) {
      out.push({
        code: lv === 'danger' ? 'CLIENT_BUDGET_EXCEEDED' : 'CLIENT_BUDGET_APPROACHING',
        level: lv,
        pct: pct.toString(),
        message: lv === 'danger'
          ? `Actual spend has reached ${pct}% of the client budget.`
          : `Actual spend is at ${pct}% of the client budget.`,
      });
    }
  }
  for (const p of phases) {
    if (p.allocatedBudget === null || p.allocatedBudget === undefined || d(p.allocatedBudget).isZero()) continue;
    const pct = percent(p.actual || 0, p.allocatedBudget);
    const lv = level(pct);
    if (lv) {
      out.push({
        code: lv === 'danger' ? 'PHASE_OVER_ALLOCATION' : 'PHASE_APPROACHING_ALLOCATION',
        level: lv,
        phase: p.name,
        pct: pct.toString(),
        message: `${p.name}: actual spend is at ${pct}% of its allocated budget.`,
      });
    }
  }
  if (priceImpactPct !== null && priceImpactPct !== undefined && d(priceImpactPct).abs().greaterThan(priceLimit)) {
    out.push({
      code: 'PRICE_CHANGE_IMPACT',
      level: 'warning',
      pct: d(priceImpactPct).toString(),
      message: `Material price changes since the estimate was finalized move it by ${d(priceImpactPct).toDecimalPlaces(2)}%.`,
    });
  }
  return out;
}

module.exports = { compareBudgets, budgetWarnings };
