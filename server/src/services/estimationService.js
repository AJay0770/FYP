/**
 * Database side of estimation: loads inputs, runs the pure calculation module
 * (services/estimation), and persists results. Route handlers stay thin and
 * every saved number comes from here.
 */
const prisma = require('../utils/prisma');
const E = require('./estimation');
const { audit } = require('../utils/audit');

async function loadRules(db = prisma) {
  return E.ruleMap(await db.estimationRule.findMany({ select: { key: true, value: true } }));
}

/** Finalized and draft versions' headline figures (either may be null). */
async function latestVersions(projectId, db = prisma) {
  const versions = await db.estimateVersion.findMany({
    where: { projectId, status: { in: ['FINALIZED', 'DRAFT'] } },
    select: { id: true, versionNumber: true, status: true, estimatedTotal: true, finalizedAt: true, createdAt: true, updatedAt: true },
  });
  return {
    finalized: versions.find((v) => v.status === 'FINALIZED') || null,
    draft: versions.find((v) => v.status === 'DRAFT') || null,
  };
}

/**
 * Real spend, from its two disjoint sources:
 *   - MaterialEntry RECEIVED x unitCost (logged deliveries), and
 *   - ActualExpense rows that aren't voided (everything else).
 * A purchase is recorded in exactly one of these, so summing them never
 * double counts.
 */
async function actualSpend(projectId, db = prisma) {
  const [materials] = await db.$queryRaw`
    SELECT COALESCE(SUM(quantity * "unitCost"), 0)::text AS total
    FROM material_entries
    WHERE "projectId" = ${projectId} AND "entryType" = 'RECEIVED'
  `;
  const expenses = await db.actualExpense.aggregate({ where: { projectId, voidedAt: null }, _sum: { amount: true } });
  const materialEntries = E.money(materials.total);
  const recordedExpenses = E.money(expenses._sum.amount || 0);
  return { materialEntries, recordedExpenses, total: E.money(materialEntries.plus(recordedExpenses)) };
}

/**
 * The two budgets plus actual spend, for analytics, reports and the project
 * pages. The "estimated budget" is the finalized version if there is one,
 * else the current draft (flagged as such), else null ("No estimate yet").
 */
async function budgetOverview(projectId, db = prisma) {
  const project = await db.project.findUnique({ where: { id: projectId }, select: { clientBudget: true, estimationStatus: true } });
  if (!project) return null;
  const [{ finalized, draft }, actual] = await Promise.all([latestVersions(projectId, db), actualSpend(projectId, db)]);
  const source = finalized || draft;
  const comparison = E.compareBudgets({
    estimatedTotal: source ? source.estimatedTotal : null,
    clientBudget: project.clientBudget,
    actualTotal: actual.total,
  });
  return {
    estimationStatus: project.estimationStatus,
    hasEstimate: Boolean(source),
    estimateIsDraft: !finalized && Boolean(draft),
    finalizedVersion: finalized ? { id: finalized.id, versionNumber: finalized.versionNumber, estimatedTotal: E.s(finalized.estimatedTotal), finalizedAt: finalized.finalizedAt } : null,
    draftVersion: draft ? { id: draft.id, versionNumber: draft.versionNumber, estimatedTotal: E.s(draft.estimatedTotal), updatedAt: draft.updatedAt } : null,
    actual: { materialEntries: E.s(actual.materialEntries), recordedExpenses: E.s(actual.recordedExpenses), total: E.s(actual.total) },
    ...Object.fromEntries(Object.entries(comparison).map(([k, v]) => [k, E.s(v)])),
  };
}

/**
 * Sets the client-assigned budget: current value on the project, a history
 * row, and an audit record - all in one transaction. `amount` null clears it.
 */
async function setClientBudget(projectId, { amount, notes }, user) {
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findUnique({ where: { id: projectId }, select: { clientBudget: true } });
    const next = amount === null ? null : E.money(amount);
    await tx.project.update({ where: { id: projectId }, data: { clientBudget: next } });
    const entry = await tx.clientBudgetEntry.create({
      data: { projectId, amount: next, previousAmount: project.clientBudget, notes: notes || null, setById: user.userId },
    });
    await audit(tx, {
      projectId, entityType: 'ClientBudget', entityId: projectId, action: 'UPDATE', field: 'clientBudget',
      oldValue: project.clientBudget, newValue: next, userId: user.userId,
    });
    return entry;
  });
}

// ---------------------------------------------------------------------------
// Prices
// ---------------------------------------------------------------------------

/**
 * Effective unit price per catalog item for a project: the project's own
 * override if it has one, else the global catalog price.
 * Returns Map itemId -> { price: Decimal, source: 'OVERRIDE' | 'CATALOG' }.
 */
async function effectivePrices(projectId, db = prisma, itemIds = null) {
  const where = itemIds ? { id: { in: itemIds } } : {};
  const [items, overrides] = await Promise.all([
    db.materialCatalogItem.findMany({ where, select: { id: true, currentPrice: true } }),
    db.projectMaterialPrice.findMany({ where: { projectId, ...(itemIds ? { catalogItemId: { in: itemIds } } : {}) }, select: { catalogItemId: true, price: true } }),
  ]);
  const map = new Map(items.map((i) => [i.id, { price: E.d(i.currentPrice), source: 'CATALOG' }]));
  for (const o of overrides) map.set(o.catalogItemId, { price: E.d(o.price), source: 'OVERRIDE' });
  return map;
}

const priceMapOf = (eff) => new Map([...eff.entries()].map(([k, v]) => [k, v.price]));

/**
 * Re-prices a project's working BOQ lines that follow a catalog item (not
 * rate-locked), so the draft reflects current prices. Finalized versions are
 * snapshots and are never touched. Returns the number of lines changed.
 */
async function repriceLines(db, projectId, { catalogItemId } = {}) {
  const lines = await db.boqItem.findMany({
    where: { projectId, rateLocked: false, catalogItemId: catalogItemId ? catalogItemId : { not: null } },
  });
  if (!lines.length) return 0;
  const eff = await effectivePrices(projectId, db, [...new Set(lines.map((l) => l.catalogItemId))]);
  let changed = 0;
  for (const l of lines) {
    const price = eff.get(l.catalogItemId)?.price;
    if (!price || E.money(price).equals(E.d(l.rate))) continue;
    const { totalQuantity, amount } = E.boqLine({ quantity: l.quantity, wastagePct: l.wastagePct, rate: price });
    await db.boqItem.update({ where: { id: l.id }, data: { rate: E.money(price), totalQuantity, amount } });
    changed += 1;
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Building the estimate
// ---------------------------------------------------------------------------

async function loadEstimateInputs(projectId, db = prisma) {
  const [project, phases, items, labor, equipment, expenses, rules] = await Promise.all([
    db.project.findUnique({ where: { id: projectId }, select: { id: true, contingencyPct: true, taxPct: true, benchmarkCostPerSqft: true, landDetail: { select: { coveredAreaSqft: true } } } }),
    db.phase.findMany({ where: { projectId }, orderBy: { sortOrder: 'asc' } }),
    db.boqItem.findMany({ where: { projectId }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
    db.laborEstimate.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
    db.equipmentEstimate.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
    db.expenseItem.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
    loadRules(db),
  ]);
  return { project, phases, items, labor, equipment, expenses, rules };
}

/** Totals + snapshot for the project's current working data. */
async function buildEstimate(projectId, db = prisma) {
  const inputs = await loadEstimateInputs(projectId, db);
  if (!inputs.project) return null;
  const { project, phases, items, labor, equipment, expenses, rules } = inputs;
  const totals = E.summarize({ items, labor, equipment, expenses, phases, contingencyPct: project.contingencyPct, taxPct: project.taxPct });
  const snapshot = E.buildSnapshot({ items, labor, equipment, expenses, phases, contingencyPct: project.contingencyPct, taxPct: project.taxPct, rules });
  const benchmark = E.benchmarkComparison({ subtotal: totals.subtotal, coveredAreaSqft: project.landDetail?.coveredAreaSqft, benchmarkCostPerSqft: project.benchmarkCostPerSqft });
  return { ...inputs, totals, snapshot, benchmark };
}

/** EstimateVersion columns from a summarize() result. */
function versionFigures(totals) {
  return {
    materialTotal: totals.materialTotal,
    laborTotal: totals.laborTotal,
    machineryTotal: totals.machineryTotal,
    transportTotal: totals.transportTotal,
    otherTotal: totals.otherTotal,
    subtotal: totals.subtotal,
    contingencyPct: totals.contingencyPct,
    contingencyAmount: totals.contingencyAmount,
    taxPct: totals.taxPct,
    taxAmount: totals.taxAmount,
    estimatedTotal: totals.grandTotal,
  };
}

/** JSON-able totals breakdown stored on a version. */
function totalsJson(totals) {
  const { jsonSafe } = require('../utils/audit');
  const { lines, ...rest } = totals;
  return jsonSafe(rest);
}

/**
 * If the project has a DRAFT version, recompute it in place from current
 * data (drafts are mutable; finalized versions never are). Returns
 * { previousTotal, newTotal } or null when there is no draft.
 */
async function refreshDraft(db, projectId) {
  const draft = await db.estimateVersion.findFirst({ where: { projectId, status: 'DRAFT' } });
  if (!draft) return null;
  const built = await buildEstimate(projectId, db);
  const { jsonSafe } = require('../utils/audit');
  await db.estimateVersion.update({
    where: { id: draft.id },
    data: { ...versionFigures(built.totals), snapshot: jsonSafe(built.snapshot), totals: totalsJson(built.totals) },
  });
  return { versionId: draft.id, previousTotal: E.d(draft.estimatedTotal), newTotal: built.totals.grandTotal };
}

/**
 * How current prices would change the FINALIZED estimate - without changing
 * it. Powers the "price changed since this estimate was finalized" banner.
 */
async function priceImpact(projectId, db = prisma) {
  const finalized = await db.estimateVersion.findFirst({ where: { projectId, status: 'FINALIZED' } });
  if (!finalized) return null;
  const ids = [...new Set((finalized.snapshot.items || []).map((i) => i.catalogItemId).filter(Boolean))];
  const eff = await effectivePrices(projectId, db, ids);
  const { snapshot, changed } = E.repriceSnapshot(finalized.snapshot, priceMapOf(eff));
  const current = E.summarizeSnapshot(snapshot).grandTotal;
  const before = E.d(finalized.estimatedTotal);
  const delta = E.money(current.minus(before));
  return {
    versionId: finalized.id,
    versionNumber: finalized.versionNumber,
    finalizedTotal: E.s(before),
    currentPricesTotal: E.s(current),
    delta: E.s(delta),
    pct: E.s(E.percent(delta, before)),
    changedItems: changed,
  };
}

/** For every project with lines on a catalog item: reprice, refresh draft, report impact. */
async function propagateCatalogPrice(db, catalogItemId) {
  const projects = await db.boqItem.findMany({ where: { catalogItemId }, select: { projectId: true }, distinct: ['projectId'] });
  const out = [];
  for (const { projectId } of projects) {
    const linesChanged = await repriceLines(db, projectId, { catalogItemId });
    const draft = await refreshDraft(db, projectId);
    out.push({ projectId, linesChanged, draft });
  }
  return out;
}

/**
 * Changes a catalog item's global price: updates the current price, appends
 * a price-history row, audits it, then re-prices every project's draft
 * (finalized versions and recorded actuals are untouched). One transaction.
 */
async function changeCatalogPrice(itemId, { price, reason }, user) {
  const result = await prisma.$transaction(async (tx) => {
    const item = await tx.materialCatalogItem.findUnique({ where: { id: itemId } });
    if (!item) return null;
    const next = E.money(price);
    if (next.equals(E.d(item.currentPrice))) return { item, unchanged: true, projects: [] };
    const updated = await tx.materialCatalogItem.update({ where: { id: itemId }, data: { currentPrice: next } });
    await tx.materialPriceHistory.create({ data: { itemId, oldPrice: item.currentPrice, newPrice: next, reason: reason || null, changedById: user.userId } });
    await audit(tx, { entityType: 'MaterialPrice', entityId: itemId, action: 'UPDATE', field: 'currentPrice', oldValue: item.currentPrice, newValue: next, userId: user.userId });
    const projects = await propagateCatalogPrice(tx, itemId);
    return { item: updated, previousPrice: item.currentPrice, unchanged: false, projects };
  }, { timeout: 30000 });
  if (!result || result.unchanged) return result;
  // Finalized-version impact per affected project, computed after commit.
  const names = await prisma.project.findMany({ where: { id: { in: result.projects.map((p) => p.projectId) } }, select: { id: true, name: true } });
  const nameById = new Map(names.map((n) => [n.id, n.name]));
  const projects = [];
  for (const p of result.projects) {
    projects.push({
      projectId: p.projectId,
      name: nameById.get(p.projectId),
      linesChanged: p.linesChanged,
      draft: p.draft ? { previousTotal: E.s(p.draft.previousTotal), newTotal: E.s(p.draft.newTotal), delta: E.s(E.money(p.draft.newTotal.minus(p.draft.previousTotal))) } : null,
      finalizedImpact: await priceImpact(p.projectId),
    });
  }
  return { ...result, projects };
}

/** Per-project override (or removal with price null). Global catalog untouched. */
async function setProjectPrice(projectId, catalogItemId, price, user) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.projectMaterialPrice.findUnique({ where: { projectId_catalogItemId: { projectId, catalogItemId } } });
    if (price === null) {
      if (existing) await tx.projectMaterialPrice.delete({ where: { id: existing.id } });
    } else {
      await tx.projectMaterialPrice.upsert({
        where: { projectId_catalogItemId: { projectId, catalogItemId } },
        create: { projectId, catalogItemId, price: E.money(price), setById: user.userId },
        update: { price: E.money(price), setById: user.userId },
      });
    }
    await audit(tx, {
      projectId, entityType: 'ProjectMaterialPrice', entityId: catalogItemId, action: price === null ? 'DELETE' : existing ? 'UPDATE' : 'CREATE',
      field: 'price', oldValue: existing?.price ?? null, newValue: price === null ? null : E.money(price), userId: user.userId,
    });
    const linesChanged = await repriceLines(tx, projectId, { catalogItemId });
    const draft = await refreshDraft(tx, projectId);
    return { linesChanged, draft };
  });
}

/**
 * Current working totals (what the estimate would be if generated now),
 * JSON-ready, plus the optional benchmark comparison.
 */
async function workingTotals(projectId, db = prisma) {
  const built = await buildEstimate(projectId, db);
  if (!built) return null;
  return { ...totalsJson(built.totals), benchmark: built.benchmark ? require('../utils/audit').jsonSafe(built.benchmark) : null };
}

/** The first saved input/line moves estimation NOT_STARTED -> DRAFT. */
async function markDraft(db, projectId) {
  await db.project.updateMany({ where: { id: projectId, estimationStatus: 'NOT_STARTED' }, data: { estimationStatus: 'DRAFT' } });
}

/**
 * Catalog item to price a suggested line: an active item in the same
 * category with the same unit (standard items preferred over custom ones).
 */
async function catalogMatchFor(category, unit, db = prisma) {
  const items = await db.materialCatalogItem.findMany({ where: { category, isActive: true }, orderBy: [{ isCustom: 'asc' }, { createdAt: 'asc' }] });
  return items.find((i) => i.unit.toLowerCase() === String(unit).toLowerCase()) || null;
}

// ---------------------------------------------------------------------------
// Actual spend vs estimate (budget dashboard + warnings)
// ---------------------------------------------------------------------------

const BUCKETS = ['material', 'labor', 'machinery', 'transport', 'other'];

/**
 * Everything the budget dashboard shows, from two disjoint actual sources
 * (MaterialEntry RECEIVED x unitCost, and non-voided ActualExpense), compared
 * with the estimate in force (finalized, else draft, else working totals).
 */
async function budgetDashboard(projectId, db = prisma) {
  const [overview, versions, phases, expenses, entries, boqLines, impact, rules, working] = await Promise.all([
    budgetOverview(projectId, db),
    db.estimateVersion.findMany({ where: { projectId }, orderBy: { versionNumber: 'desc' }, select: { id: true, versionNumber: true, status: true, estimatedTotal: true, totals: true, reason: true, createdAt: true, finalizedAt: true } }),
    db.phase.findMany({ where: { projectId }, orderBy: { sortOrder: 'asc' } }),
    db.actualExpense.findMany({ where: { projectId, voidedAt: null } }),
    db.materialEntry.findMany({ where: { projectId }, select: { name: true, category: true, entryType: true, quantity: true, unitCost: true, date: true, boqItemId: true } }),
    db.boqItem.findMany({ where: { projectId }, select: { id: true, name: true, category: true, unit: true, quantity: true, totalQuantity: true, phaseId: true } }),
    priceImpact(projectId, db),
    loadRules(db),
    workingTotals(projectId, db),
  ]);
  if (!overview) return null;

  const source = versions.find((v) => v.status === 'FINALIZED') || versions.find((v) => v.status === 'DRAFT');
  const estTotals = source ? source.totals : working;
  const estimateLabel = source ? `v${source.versionNumber} (${source.status.toLowerCase()})` : 'working estimate (not generated)';

  // Actuals by bucket and phase.
  const actualBucket = Object.fromEntries(BUCKETS.map((b) => [b, E.d(0)]));
  const actualPhase = new Map(phases.map((p) => [p.id, E.d(0)]));
  let unassigned = E.d(0);
  const monthly = new Map();
  const addMonth = (date, amount) => {
    const key = new Date(date).toISOString().slice(0, 7);
    monthly.set(key, (monthly.get(key) || E.d(0)).plus(amount));
  };
  const lineById = new Map(boqLines.map((l) => [l.id, l]));
  for (const x of expenses) {
    const amount = E.d(x.amount);
    actualBucket[E.categories.bucketOfActual(x.category)] = actualBucket[E.categories.bucketOfActual(x.category)].plus(amount);
    if (x.phaseId && actualPhase.has(x.phaseId)) actualPhase.set(x.phaseId, actualPhase.get(x.phaseId).plus(amount));
    else unassigned = unassigned.plus(amount);
    addMonth(x.date, amount);
  }
  for (const m of entries) {
    if (m.entryType !== 'RECEIVED') continue;
    const amount = E.money(E.d(m.quantity).times(E.d(m.unitCost)));
    actualBucket.material = actualBucket.material.plus(amount);
    const phaseId = m.boqItemId ? lineById.get(m.boqItemId)?.phaseId : null;
    if (phaseId && actualPhase.has(phaseId)) actualPhase.set(phaseId, actualPhase.get(phaseId).plus(amount));
    else unassigned = unassigned.plus(amount);
    addMonth(m.date, amount);
  }

  const estPhase = new Map((estTotals?.byPhase || []).map((p) => [p.type, p]));
  const byPhase = phases.map((p) => ({
    phaseId: p.id,
    type: p.type,
    name: p.name,
    status: p.status,
    estimated: estPhase.get(p.type)?.total ?? '0',
    actual: E.s(E.money(actualPhase.get(p.id))),
    allocatedBudget: E.s(p.allocatedBudget),
  }));
  const estBucket = { material: estTotals?.materialTotal, labor: estTotals?.laborTotal, machinery: estTotals?.machineryTotal, transport: estTotals?.transportTotal, other: estTotals?.otherTotal };
  const byCategory = BUCKETS.map((b) => ({ bucket: b, estimated: estBucket[b] ?? '0', actual: E.s(E.money(actualBucket[b])) }));

  // Estimated vs received vs consumed per BOQ material category. Entries are
  // matched by their BOQ link, else by name containing the category word
  // (e.g. "Cement", "Steel Rebar") - shown as such in the UI.
  const materialCats = [...new Set(boqLines.map((l) => l.category))].filter((c) => E.categories.bucketOfCategory(c) === 'material');
  const materials = materialCats.map((cat) => {
    const lines = boqLines.filter((l) => l.category === cat);
    const word = cat.toLowerCase().replace(/_/g, ' ').replace(/s$/, '');
    const matched = entries.filter((m) => (m.boqItemId ? lineById.get(m.boqItemId)?.category === cat : String(m.name).toLowerCase().includes(word)));
    const sumQ = (type) => E.sum(matched.filter((m) => m.entryType === type).map((m) => m.quantity));
    const required = E.sum(lines.map((l) => l.quantity));
    const estimated = E.sum(lines.map((l) => l.totalQuantity));
    const received = sumQ('RECEIVED');
    const consumed = sumQ('CONSUMED');
    const over = E.maxZero(consumed.minus(estimated));
    return {
      category: cat,
      unit: [...new Set(lines.map((l) => l.unit))].join(' / '),
      requiredQuantity: E.s(E.qty(required)),
      estimatedQuantity: E.s(E.qty(estimated)),
      receivedQuantity: E.s(E.qty(received)),
      consumedQuantity: E.s(E.qty(consumed)),
      overConsumption: E.s(E.qty(over)),
      // Only meaningful once consumption has reached the required quantity;
      // before that the material is simply still being used.
      actualWastagePct: required.isZero() || consumed.lessThan(required) ? null : E.s(E.percent(consumed.minus(required), required)),
      plannedWastagePct: required.isZero() ? null : E.s(E.percent(estimated.minus(required), required)),
      discrepancy: consumed.greaterThan(received),
      entriesMatched: matched.length,
    };
  });

  const warnings = E.budgetWarnings({
    estimatedTotal: overview.estimatedTotal,
    clientBudget: overview.clientBudget,
    actualTotal: overview.actualTotal,
    phases: byPhase.map((p) => ({ name: p.name, allocatedBudget: p.allocatedBudget, actual: p.actual })),
    priceImpactPct: impact?.pct ?? null,
  }, rules);

  return {
    overview,
    estimateLabel,
    actualByBucket: Object.fromEntries(BUCKETS.map((b) => [b, E.s(E.money(actualBucket[b]))])),
    unassignedActual: E.s(E.money(unassigned)),
    byPhase,
    byCategory,
    materials,
    monthly: [...monthly.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => ({ month, amount: E.s(E.money(amount)) })),
    versions: versions.map(({ totals, ...v }) => ({ ...v, estimatedTotal: E.s(v.estimatedTotal) })),
    priceImpact: impact,
    warnings,
    thresholds: { approachingPct: E.s(rules.get('WARN_APPROACHING_PCT')), exceededPct: E.s(rules.get('WARN_EXCEEDED_PCT')), priceChangePct: E.s(rules.get('WARN_PRICE_CHANGE_PCT')) },
  };
}

/**
 * Re-evaluates warnings after spend changes and pushes them to everyone in
 * the project's socket room. Fire-and-forget: never fails the request.
 */
function emitBudgetWarnings(projectId) {
  budgetDashboard(projectId)
    .then((dash) => {
      const io = require('../sockets/io').getIO();
      if (dash && io) io.to(`project:${projectId}`).emit('budget:warnings', { projectId, warnings: dash.warnings });
    })
    .catch((err) => console.error('Budget warning emit error:', err.message));
}

module.exports = {
  budgetDashboard, emitBudgetWarnings,
  workingTotals, markDraft, catalogMatchFor,
  loadRules, latestVersions, actualSpend, budgetOverview, setClientBudget,
  effectivePrices, repriceLines, loadEstimateInputs, buildEstimate, versionFigures, totalsJson, refreshDraft, priceImpact,
  changeCatalogPrice, setProjectPrice,
};
