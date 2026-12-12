/**
 * What changed between two estimate versions, and why.
 *
 * Snapshots list every line with a stable `key` (e.g. "boq:<id>"), so a line
 * is matched across versions even if renamed. Each change is classified by
 * cause (quantity, rate, both, added, removed) and the list is ranked by
 * absolute impact on the total, biggest first.
 */
const { d, money, ZERO } = require('./decimal');

function lineMap(snapshot) {
  const all = [
    ...(snapshot?.items || []),
    ...(snapshot?.labor || []),
    ...(snapshot?.equipment || []),
    ...(snapshot?.expenses || []),
  ];
  return new Map(all.map((l) => [l.key, l]));
}

function diffSnapshots(previous, revised, { previousTotal, revisedTotal } = {}) {
  const a = lineMap(previous);
  const b = lineMap(revised);
  const keys = new Set([...a.keys(), ...b.keys()]);
  const items = [];
  const byCategory = new Map();

  for (const key of keys) {
    const before = a.get(key);
    const after = b.get(key);
    const prevAmount = before ? d(before.amount) : ZERO;
    const nextAmount = after ? d(after.amount) : ZERO;
    const delta = nextAmount.minus(prevAmount);
    if (delta.isZero() && before && after) continue;

    let cause;
    if (!before) cause = 'ADDED';
    else if (!after) cause = 'REMOVED';
    else {
      const qtyChanged = before.totalQuantity !== undefined && !d(before.totalQuantity).equals(d(after.totalQuantity));
      const rateChanged = before.rate !== undefined && !d(before.rate).equals(d(after.rate));
      cause = qtyChanged && rateChanged ? 'QUANTITY_AND_RATE' : rateChanged ? 'RATE' : qtyChanged ? 'QUANTITY' : 'AMOUNT';
    }
    const ref = after || before;
    const category = ref.category || ref.kind || 'OTHER';
    items.push({
      key,
      name: ref.name,
      category,
      phaseType: ref.phaseType || null,
      cause,
      previousAmount: money(prevAmount),
      revisedAmount: money(nextAmount),
      delta: money(delta),
      previousRate: before?.rate ?? null,
      revisedRate: after?.rate ?? null,
      previousQuantity: before?.totalQuantity ?? null,
      revisedQuantity: after?.totalQuantity ?? null,
    });
    byCategory.set(category, (byCategory.get(category) || ZERO).plus(delta));
  }

  items.sort((x, y) => y.delta.abs().comparedTo(x.delta.abs()));
  const categories = [...byCategory.entries()]
    .map(([category, delta]) => ({ category, delta: money(delta) }))
    .filter((c) => !c.delta.isZero())
    .sort((x, y) => y.delta.abs().comparedTo(x.delta.abs()));

  const pTotal = previousTotal !== undefined ? money(previousTotal) : null;
  const rTotal = revisedTotal !== undefined ? money(revisedTotal) : null;
  return {
    previousTotal: pTotal,
    revisedTotal: rTotal,
    difference: pTotal !== null && rTotal !== null ? money(rTotal.minus(pTotal)) : null,
    items,
    categories,
  };
}

module.exports = { diffSnapshots };
