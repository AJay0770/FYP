/**
 * The estimate: every line rolled up by phase, category, labor trade and
 * expense category, then contingency and tax applied ONCE at the estimate
 * level:
 *
 *   subtotal    = materials + labor + machinery + transport + other
 *   contingency = subtotal x contingency%
 *   tax         = (subtotal + contingency) x tax%
 *   grand total = subtotal + contingency + tax
 *
 * Line amounts are recomputed here from quantity/wastage/rate rather than
 * trusted from storage, so the saved totals always agree with the lines.
 */
const { d, money, sum, pctOf, percent, ZERO } = require('./decimal');
const { boqLine, laborTotal, equipmentTotal } = require('./lines');
const { bucketOfCategory, bucketOfExpense } = require('./categories');

const BUCKETS = ['material', 'labor', 'machinery', 'transport', 'other'];
const emptyBuckets = () => Object.fromEntries(BUCKETS.map((b) => [b, ZERO]));
const add = (map, key, amount) => map.set(key, (map.get(key) || ZERO).plus(amount));

function summarize({ items = [], labor = [], equipment = [], expenses = [], phases = [], contingencyPct = 0, taxPct = 0 }) {
  const phaseById = new Map(phases.map((p) => [p.id, p]));
  const buckets = emptyBuckets();
  const byPhase = new Map(phases.map((p) => [p.id, emptyBuckets()]));
  const byCategory = new Map();
  const byLaborTrade = new Map();
  const byExpenseCategory = new Map();
  const lines = [];

  const charge = (phaseId, bucket, amount) => {
    buckets[bucket] = buckets[bucket].plus(amount);
    if (!byPhase.has(phaseId)) byPhase.set(phaseId, emptyBuckets());
    const p = byPhase.get(phaseId);
    p[bucket] = p[bucket].plus(amount);
  };

  for (const item of items) {
    const { totalQuantity, amount } = boqLine(item);
    lines.push({ kind: 'BOQ', id: item.id, totalQuantity, amount });
    const bucket = bucketOfCategory(item.category);
    charge(item.phaseId, bucket, amount);
    add(byCategory, String(item.category || 'OTHER').toUpperCase(), amount);
    // BOQ lines in the LABOR category count towards labor by trade as "BOQ".
    if (bucket === 'labor') add(byLaborTrade, 'BOQ_LABOR', amount);
  }
  for (const l of labor) {
    const total = laborTotal(l);
    lines.push({ kind: 'LABOR', id: l.id, amount: total });
    charge(l.phaseId, 'labor', total);
    add(byLaborTrade, l.trade, total);
  }
  for (const e of equipment) {
    const total = equipmentTotal(e);
    lines.push({ kind: 'EQUIPMENT', id: e.id, amount: total });
    charge(e.phaseId, 'machinery', total);
  }
  for (const x of expenses) {
    const amount = money(x.amount);
    lines.push({ kind: 'EXPENSE', id: x.id, amount });
    charge(x.phaseId, bucketOfExpense(x.category), amount);
    add(byExpenseCategory, x.category, amount);
  }

  const subtotal = money(sum(BUCKETS.map((b) => buckets[b])));
  const contingencyAmount = money(pctOf(subtotal, contingencyPct));
  const taxAmount = money(pctOf(subtotal.plus(contingencyAmount), taxPct));
  const grandTotal = money(subtotal.plus(contingencyAmount).plus(taxAmount));

  const phaseRows = [...byPhase.entries()].map(([phaseId, b]) => {
    const p = phaseById.get(phaseId) || {};
    const total = money(sum(BUCKETS.map((k) => b[k])));
    return {
      phaseId,
      type: p.type || null,
      name: p.name || 'Unassigned',
      ...Object.fromEntries(BUCKETS.map((k) => [k, money(b[k])])),
      total,
      // Share of the subtotal (before contingency/tax), for the phase distribution view.
      sharePct: percent(total, subtotal),
      allocatedBudget: p.allocatedBudget === undefined || p.allocatedBudget === null ? null : money(p.allocatedBudget),
    };
  });

  const toRows = (map, keyName) =>
    [...map.entries()].map(([k, v]) => ({ [keyName]: k, amount: money(v) })).sort((a, b) => b.amount.comparedTo(a.amount));

  return {
    lines,
    materialTotal: money(buckets.material),
    laborTotal: money(buckets.labor),
    machineryTotal: money(buckets.machinery),
    transportTotal: money(buckets.transport),
    otherTotal: money(buckets.other),
    subtotal,
    contingencyPct: d(contingencyPct),
    contingencyAmount,
    taxPct: d(taxPct),
    taxAmount,
    grandTotal,
    byPhase: phaseRows,
    byCategory: toRows(byCategory, 'category'),
    byLaborTrade: toRows(byLaborTrade, 'trade'),
    byExpenseCategory: toRows(byExpenseCategory, 'category'),
  };
}

/** Optional sanity check: BOQ total vs a typed cost-per-sq-ft benchmark. Never the estimate itself. */
function benchmarkComparison({ subtotal, coveredAreaSqft, benchmarkCostPerSqft }) {
  if (!benchmarkCostPerSqft || !coveredAreaSqft || d(coveredAreaSqft).isZero()) return null;
  const benchmarkTotal = money(d(coveredAreaSqft).times(d(benchmarkCostPerSqft)));
  return {
    benchmarkTotal,
    boqCostPerSqft: money(d(subtotal).dividedBy(d(coveredAreaSqft))),
    differencePct: percent(d(subtotal).minus(benchmarkTotal), benchmarkTotal),
  };
}

module.exports = { summarize, benchmarkComparison, BUCKETS };
