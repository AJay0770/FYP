/**
 * Estimate snapshots: the frozen, self-contained copy of every line stored on
 * an EstimateVersion, and helpers to re-price one against current prices
 * (for the "prices changed since this estimate was finalized" check).
 */
const { d, s, qty, money } = require('./decimal');
const { boqLine } = require('./lines');
const { summarize } = require('./totals');

const phaseTypeOf = (phases, phaseId) => phases.find((p) => p.id === phaseId)?.type || null;

/** Build the snapshot JSON (all Decimals as exact strings). */
function buildSnapshot({ items, labor, equipment, expenses, phases, contingencyPct, taxPct, rules }) {
  return {
    phases: phases.map((p) => ({ id: p.id, type: p.type, name: p.name, allocatedBudget: s(p.allocatedBudget) })),
    items: items.map((i) => {
      const { totalQuantity, amount } = boqLine(i);
      return {
        key: `boq:${i.id}`, id: i.id, kind: 'BOQ', name: i.name, category: String(i.category).toUpperCase(), unit: i.unit,
        phaseId: i.phaseId, phaseType: phaseTypeOf(phases, i.phaseId),
        quantity: s(qty(i.quantity)), wastagePct: s(i.wastagePct), totalQuantity: s(totalQuantity), rate: s(money(i.rate)), amount: s(amount),
        catalogItemId: i.catalogItemId || null, rateLocked: Boolean(i.rateLocked), source: i.source, isOverridden: Boolean(i.isOverridden),
        isApproximate: Boolean(i.isApproximate), supplier: i.supplier || null,
      };
    }),
    labor: labor.map((l) => ({
      key: `labor:${l.id}`, id: l.id, kind: 'LABOR', category: 'LABOR', name: `${l.trade}${l.description ? ` - ${l.description}` : ''}`, trade: l.trade,
      phaseId: l.phaseId, phaseType: phaseTypeOf(phases, l.phaseId), workers: l.workers, dailyWage: s(l.dailyWage), days: s(l.days),
      amount: s(money(d(l.workers).times(d(l.dailyWage)).times(d(l.days)))),
    })),
    equipment: equipment.map((e) => ({
      key: `equipment:${e.id}`, id: e.id, kind: 'EQUIPMENT', category: 'MACHINERY', name: e.name, mode: e.mode,
      phaseId: e.phaseId, phaseType: phaseTypeOf(phases, e.phaseId), quantity: s(e.quantity), durationDays: s(e.durationDays),
      dailyRate: s(e.dailyRate), fixedPrice: s(e.fixedPrice), amount: s(e.total),
    })),
    expenses: expenses.map((x) => ({
      key: `expense:${x.id}`, id: x.id, kind: 'EXPENSE', category: x.category, name: x.description,
      phaseId: x.phaseId, phaseType: phaseTypeOf(phases, x.phaseId), amount: s(money(x.amount)),
    })),
    contingencyPct: s(contingencyPct),
    taxPct: s(taxPct),
    rules: rules ? Object.fromEntries([...rules.entries()].map(([k, v]) => [k, s(v)])) : {},
  };
}

/** Totals of a snapshot (re-derived from its own lines). */
function summarizeSnapshot(snapshot) {
  return summarize({
    phases: snapshot.phases || [],
    items: snapshot.items || [],
    labor: (snapshot.labor || []).map((l) => ({ ...l })),
    equipment: (snapshot.equipment || []).map((e) => ({ ...e, mode: e.mode })),
    expenses: snapshot.expenses || [],
    contingencyPct: snapshot.contingencyPct || 0,
    taxPct: snapshot.taxPct || 0,
  });
}

/**
 * Re-price a snapshot's catalog-linked, non-locked lines with `prices`
 * (Map catalogItemId -> Decimal). Returns the repriced snapshot and the
 * lines whose rate changed. The input is not modified.
 */
function repriceSnapshot(snapshot, prices) {
  const changed = [];
  const items = (snapshot.items || []).map((i) => {
    if (!i.catalogItemId || i.rateLocked || !prices.has(i.catalogItemId)) return i;
    const newRate = money(prices.get(i.catalogItemId));
    if (newRate.equals(d(i.rate))) return i;
    const { amount } = boqLine({ quantity: i.quantity, wastagePct: i.wastagePct, rate: newRate });
    changed.push({ key: i.key, name: i.name, category: i.category, previousRate: i.rate, currentRate: s(newRate), totalQuantity: i.totalQuantity, delta: s(amount.minus(d(i.amount))) });
    return { ...i, rate: s(newRate), amount: s(amount) };
  });
  return { snapshot: { ...snapshot, items }, changed };
}

module.exports = { buildSnapshot, summarizeSnapshot, repriceSnapshot };
