const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { parseFields, PCT, PRICE, isNumericOverflow, OVERFLOW_MESSAGE } = require('../utils/validate');
const { audit } = require('../utils/audit');
const E = require('../services/estimation');
const { STANDARD_CATEGORIES } = require('../services/estimation/categories');
const S = require('../services/estimationService');
const { ensureProjectPhases } = require('../services/estimationSetup');

/**
 * Bill of Quantities lines - the foundation of every estimate. Each line's
 * total quantity and amount are computed here on the server (wastage once
 * per line); the client only previews. Every financial change is audited
 * and refreshes the draft estimate version, and every response carries the
 * recomputed working totals so the UI never sums money itself.
 */
const view = requireProjectCapability('viewEstimate');
const edit = requireProjectCapability('editEstimate');

// Decimal(18,4) holds < 10^14; wastage (up to 100%) can double the quantity.
const QTY = { type: 'decimal', min: 0, max: 999999999999 };
const category = (v) => (typeof v === 'string' && /^[A-Za-z0-9 _&/-]{1,40}$/.test(v.trim()) ? v.trim().toUpperCase().replace(/[\s/&-]+/g, '_') : null);

const FIELDS = {
  phaseId: { type: 'string', required: true, maxLength: 64, label: 'Phase' },
  category: { type: 'string', required: true, maxLength: 40, label: 'Category' },
  name: { type: 'string', required: true, maxLength: 160, label: 'Item' },
  unit: { type: 'string', required: true, maxLength: 20, label: 'Unit' },
  quantity: { ...QTY, required: true, label: 'Quantity' },
  wastagePct: { ...PCT, default: '0', label: 'Wastage %' },
  rate: { ...PRICE, label: 'Rate' },
  supplier: { type: 'string', maxLength: 120 },
  notes: { type: 'string', maxLength: 2000 },
  catalogItemId: { type: 'string', maxLength: 64 },
  sortOrder: { type: 'int', min: 0, max: 1000000, default: 0 },
  rateLocked: { type: 'bool' },
};
const FINANCIAL = ['quantity', 'wastagePct', 'rate', 'phaseId', 'category', 'name', 'unit', 'catalogItemId'];

function sendError(res, err, context) {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err.code === 'P2002') return res.status(409).json({ error: 'That line already exists' });
  if (isNumericOverflow(err)) return res.status(400).json({ error: OVERFLOW_MESSAGE });
  if (err.name === 'MissingRuleError') return res.status(500).json({ error: 'An estimation rule is missing - ask an admin to check Estimation rules' });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}
const bad = (message) => Object.assign(new Error(message), { statusCode: 400 });

async function checkRefs(db, projectId, data) {
  if (data.phaseId && !(await db.phase.findFirst({ where: { id: data.phaseId, projectId }, select: { id: true } }))) throw bad('phaseId must be a phase of this project');
  if (data.catalogItemId && !(await db.materialCatalogItem.findUnique({ where: { id: data.catalogItemId }, select: { id: true } }))) throw bad('catalogItemId is not a catalog material');
  if (data.category !== undefined) {
    const c = category(data.category);
    if (!c) throw bad('category may use letters, numbers, spaces, _ & / - (up to 40)');
    data.category = c;
  }
}

const serialize = (item) => ({ ...item, catalogItemName: item.catalogItem?.name ?? null, catalogItem: undefined });
const INCLUDE = { catalogItem: { select: { name: true } } };

/** Saves + returns the response shape every BOQ mutation uses. */
async function respond(res, projectId, item, status = 200) {
  const totals = await S.workingTotals(projectId);
  res.status(status).json({ item: item ? serialize(item) : null, totals });
}

// GET /api/projects/:id/boq - lines, phases, categories and working totals.
router.get('/', authenticateToken, view, async (req, res) => {
  try {
    const projectId = req.params.id;
    const phases = await ensureProjectPhases(prisma, projectId);
    const [items, project, used] = await Promise.all([
      prisma.boqItem.findMany({ where: { projectId }, include: INCLUDE, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] }),
      prisma.project.findUnique({ where: { id: projectId }, select: { benchmarkCostPerSqft: true, contingencyPct: true, taxPct: true, landDetail: { select: { coveredAreaSqft: true } } } }),
      prisma.boqItem.findMany({ where: { projectId }, select: { category: true }, distinct: ['category'] }),
    ]);
    res.json({
      items: items.map(serialize),
      phases,
      categories: [...new Set([...STANDARD_CATEGORIES, ...used.map((u) => u.category)])],
      settings: { benchmarkCostPerSqft: project.benchmarkCostPerSqft, contingencyPct: project.contingencyPct, taxPct: project.taxPct, coveredAreaSqft: project.landDetail?.coveredAreaSqft ?? null },
      totals: await S.workingTotals(projectId),
      capabilities: capabilitiesFor(req.user),
    });
  } catch (err) {
    sendError(res, err, 'List BOQ');
  }
});

// POST /api/projects/:id/boq - add a line (manual or from the catalog).
router.post('/', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, FIELDS);
    if (error) return res.status(400).json({ error });
    const projectId = req.params.id;
    const item = await prisma.$transaction(async (tx) => {
      await checkRefs(tx, projectId, data);
      // A catalog-linked line follows the effective price unless a different rate is typed.
      let rate = data.rate;
      let rateLocked = false;
      if (data.catalogItemId) {
        const eff = (await S.effectivePrices(projectId, tx, [data.catalogItemId])).get(data.catalogItemId);
        if (rate === null || rate === undefined) rate = eff.price.toString();
        else rateLocked = !E.money(rate).equals(E.money(eff.price));
      }
      if (rate === null || rate === undefined) throw bad('rate is required for a line that is not linked to a catalog material');
      const { totalQuantity, amount } = E.boqLine({ quantity: data.quantity, wastagePct: data.wastagePct || 0, rate });
      const { rateLocked: _ignored, ...fields } = data;
      const created = await tx.boqItem.create({
        data: { ...fields, wastagePct: data.wastagePct || '0', projectId, rate: E.money(rate), rateLocked, totalQuantity, amount, source: 'MANUAL' },
        include: INCLUDE,
      });
      await audit(tx, { projectId, entityType: 'BoqItem', entityId: created.id, action: 'CREATE', newValue: { name: created.name, quantity: created.quantity, wastagePct: created.wastagePct, rate: created.rate, amount: created.amount }, userId: req.user.userId });
      await S.markDraft(tx, projectId);
      await S.refreshDraft(tx, projectId);
      return created;
    });
    await respond(res, projectId, item, 201);
  } catch (err) {
    sendError(res, err, 'Create BOQ line');
  }
});

// PATCH /api/projects/:id/boq/:itemId - inline edit.
// Editing a generated line's quantity/wastage marks it overridden (so
// regenerating never overwrites it). Typing a rate on a catalog line locks
// it; { rateLocked: false } puts it back on the catalog/override price.
router.patch('/:itemId', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, FIELDS, { partial: true });
    if (error) return res.status(400).json({ error });
    for (const k of ['phaseId', 'category', 'name', 'unit', 'quantity']) if (data[k] === null) return res.status(400).json({ error: `${k} cannot be empty` });
    const projectId = req.params.id;
    const item = await prisma.$transaction(async (tx) => {
      const before = await tx.boqItem.findFirst({ where: { id: req.params.itemId, projectId } });
      if (!before) throw Object.assign(new Error('BOQ line not found'), { statusCode: 404 });
      await checkRefs(tx, projectId, data);
      const next = { ...data };
      if (next.wastagePct === null) next.wastagePct = '0';
      const catalogItemId = next.catalogItemId !== undefined ? next.catalogItemId : before.catalogItemId;

      if (next.rateLocked === false && catalogItemId) {
        next.rate = (await S.effectivePrices(projectId, tx, [catalogItemId])).get(catalogItemId).price.toString();
      } else if (next.rate !== undefined) {
        if (next.rate === null) throw bad('rate cannot be empty');
        if (catalogItemId) {
          const eff = (await S.effectivePrices(projectId, tx, [catalogItemId])).get(catalogItemId);
          next.rateLocked = !E.money(next.rate).equals(E.money(eff.price));
        }
      } else delete next.rateLocked;

      const changedQty = (next.quantity !== undefined && !E.d(next.quantity).equals(before.quantity)) || (next.wastagePct !== undefined && !E.d(next.wastagePct).equals(before.wastagePct));
      if (before.source === 'RULE_GENERATED' && changedQty) next.isOverridden = true;

      const merged = { ...before, ...next };
      const { totalQuantity, amount } = E.boqLine(merged);
      const updated = await tx.boqItem.update({ where: { id: before.id }, data: { ...next, rate: E.money(merged.rate), totalQuantity, amount }, include: INCLUDE });

      const oldValue = {};
      const newValue = {};
      for (const k of [...FINANCIAL, 'amount']) {
        if (String(before[k]) !== String(updated[k])) { oldValue[k] = before[k]; newValue[k] = updated[k]; }
      }
      if (Object.keys(newValue).length) {
        await audit(tx, { projectId, entityType: 'BoqItem', entityId: before.id, action: 'UPDATE', oldValue, newValue, userId: req.user.userId });
        await S.refreshDraft(tx, projectId);
      }
      return updated;
    });
    await respond(res, projectId, item);
  } catch (err) {
    sendError(res, err, 'Update BOQ line');
  }
});

// DELETE /api/projects/:id/boq/:itemId
router.delete('/:itemId', authenticateToken, edit, async (req, res) => {
  try {
    const projectId = req.params.id;
    await prisma.$transaction(async (tx) => {
      const before = await tx.boqItem.findFirst({ where: { id: req.params.itemId, projectId } });
      if (!before) throw Object.assign(new Error('BOQ line not found'), { statusCode: 404 });
      await tx.boqItem.delete({ where: { id: before.id } });
      await audit(tx, { projectId, entityType: 'BoqItem', entityId: before.id, action: 'DELETE', oldValue: { name: before.name, quantity: before.quantity, rate: before.rate, amount: before.amount }, userId: req.user.userId });
      await S.refreshDraft(tx, projectId);
    });
    await respond(res, projectId, null);
  } catch (err) {
    sendError(res, err, 'Delete BOQ line');
  }
});

// POST /api/projects/:id/boq/:itemId/duplicate - a manual copy.
router.post('/:itemId/duplicate', authenticateToken, edit, async (req, res) => {
  try {
    const projectId = req.params.id;
    const item = await prisma.$transaction(async (tx) => {
      const src = await tx.boqItem.findFirst({ where: { id: req.params.itemId, projectId } });
      if (!src) throw Object.assign(new Error('BOQ line not found'), { statusCode: 404 });
      const { id, createdAt, updatedAt, generationKey, ...copy } = src;
      const created = await tx.boqItem.create({
        data: { ...copy, name: `${src.name} (copy)`.slice(0, 160), source: 'MANUAL', isOverridden: false, generationKey: null, sortOrder: src.sortOrder + 1 },
        include: INCLUDE,
      });
      await audit(tx, { projectId, entityType: 'BoqItem', entityId: created.id, action: 'CREATE', newValue: { duplicatedFrom: src.id, amount: created.amount }, userId: req.user.userId });
      await S.refreshDraft(tx, projectId);
      return created;
    });
    await respond(res, projectId, item, 201);
  } catch (err) {
    sendError(res, err, 'Duplicate BOQ line');
  }
});

// ---------------------------------------------------------------------------
// Suggested BOQ from rooms / walls / structure
// ---------------------------------------------------------------------------

async function buildPlan(projectId) {
  const [rooms, walls, structure, lines, rules, phases] = await Promise.all([
    prisma.room.findMany({ where: { projectId } }),
    prisma.wall.findMany({ where: { projectId } }),
    prisma.structuralComponent.findMany({ where: { projectId } }),
    prisma.boqItem.findMany({ where: { projectId } }),
    S.loadRules(),
    ensureProjectPhases(prisma, projectId),
  ]);
  const suggestions = E.generateSuggestions({ rooms, walls, structure }, rules);
  const plan = E.planSuggestions(suggestions, lines);
  const eff = await S.effectivePrices(projectId);
  const out = [];
  for (const p of plan) {
    const match = p.action === 'OBSOLETE' ? null : await S.catalogMatchFor(p.category, p.unit);
    const rate = match ? eff.get(match.id)?.price || E.d(match.currentPrice) : E.d(0);
    const existing = p.existingId ? lines.find((l) => l.id === p.existingId) : null;
    const line = p.action === 'OBSOLETE' ? null : E.boqLine({ quantity: p.quantity, wastagePct: p.wastagePct, rate });
    out.push({
      ...p,
      phaseId: phases.find((ph) => ph.type === p.phaseType)?.id || null,
      catalogItemId: match?.id || null,
      catalogItemName: match?.name || null,
      rate: E.s(E.money(rate)),
      quantity: E.s(p.quantity),
      wastagePct: p.wastagePct === undefined ? null : E.s(p.wastagePct),
      currentQuantity: p.currentQuantity === null || p.currentQuantity === undefined ? null : E.s(p.currentQuantity),
      totalQuantity: line ? E.s(line.totalQuantity) : null,
      amount: line ? E.s(line.amount) : null,
      currentAmount: existing ? E.s(existing.amount) : null,
    });
  }
  return { plan: out, rules };
}

// GET /api/projects/:id/boq/suggestions - preview only; nothing is written.
router.get('/suggestions', authenticateToken, view, async (req, res) => {
  try {
    const { plan } = await buildPlan(req.params.id);
    res.json({ plan, approximateNote: E.APPROX_NOTE });
  } catch (err) {
    sendError(res, err, 'BOQ suggestions');
  }
});

// POST /api/projects/:id/boq/suggestions/apply
//   { accept: [{ generationKey, quantity? }], removeObsolete: [generationKey] }
// Accepting with an edited quantity creates/updates the line as overridden.
// Lines the user already edited (isOverridden) are never touched.
router.post('/suggestions/apply', authenticateToken, edit, async (req, res) => {
  try {
    const accept = Array.isArray(req.body?.accept) ? req.body.accept : [];
    const removeObsolete = Array.isArray(req.body?.removeObsolete) ? req.body.removeObsolete.map(String) : [];
    if (accept.length > 200 || removeObsolete.length > 200) return res.status(400).json({ error: 'Too many lines in one request' });
    const projectId = req.params.id;
    const { plan } = await buildPlan(projectId);
    const byKey = new Map(plan.map((p) => [p.generationKey, p]));
    const result = { created: 0, updated: 0, kept: 0, removed: 0 };

    await prisma.$transaction(async (tx) => {
      for (const a of accept) {
        const p = byKey.get(String(a?.generationKey));
        if (!p) throw bad(`Unknown suggestion ${a?.generationKey}`);
        if (p.action === 'KEPT' || p.action === 'OBSOLETE') { result.kept += 1; continue; }
        let quantity = p.quantity;
        let overridden = false;
        if (a.quantity !== undefined && a.quantity !== null && a.quantity !== '') {
          const n = Number(a.quantity);
          if (typeof a.quantity === 'boolean' || !Number.isFinite(n) || n < 0 || n > QTY.max) throw bad('Edited quantities must be numbers between 0 and 999,999,999,999');
          if (!E.d(a.quantity).equals(E.d(p.quantity))) { quantity = String(a.quantity); overridden = true; }
        }
        if (p.action === 'UNCHANGED' && !overridden) continue;
        const { totalQuantity, amount } = E.boqLine({ quantity, wastagePct: p.wastagePct, rate: p.rate });
        if (p.action === 'NEW') {
          const created = await tx.boqItem.create({
            data: {
              projectId, phaseId: p.phaseId, category: p.category, name: p.name, unit: p.unit, quantity, wastagePct: p.wastagePct,
              rate: p.rate, totalQuantity, amount, notes: p.notes, source: 'RULE_GENERATED', isOverridden: overridden,
              isApproximate: Boolean(p.isApproximate), generationKey: p.generationKey, catalogItemId: p.catalogItemId,
            },
          });
          await audit(tx, { projectId, entityType: 'BoqItem', entityId: created.id, action: 'CREATE', field: 'suggestion', newValue: { generationKey: p.generationKey, quantity, amount }, userId: req.user.userId });
          result.created += 1;
        } else {
          const before = await tx.boqItem.findUnique({ where: { id: p.existingId } });
          if (!before || before.isOverridden) { result.kept += 1; continue; }
          const rate = before.rateLocked ? before.rate : p.rate;
          const line = E.boqLine({ quantity, wastagePct: before.wastagePct, rate });
          await tx.boqItem.update({ where: { id: before.id }, data: { quantity, rate, totalQuantity: line.totalQuantity, amount: line.amount, notes: p.notes, isApproximate: Boolean(p.isApproximate), isOverridden: overridden } });
          await audit(tx, { projectId, entityType: 'BoqItem', entityId: before.id, action: 'UPDATE', field: 'suggestion', oldValue: { quantity: before.quantity, amount: before.amount }, newValue: { quantity, amount: line.amount }, userId: req.user.userId });
          result.updated += 1;
        }
      }
      for (const key of removeObsolete) {
        const p = byKey.get(key);
        if (!p || p.action !== 'OBSOLETE') continue;
        const before = await tx.boqItem.findUnique({ where: { id: p.existingId } });
        if (!before || before.isOverridden || before.source !== 'RULE_GENERATED') continue;
        await tx.boqItem.delete({ where: { id: before.id } });
        await audit(tx, { projectId, entityType: 'BoqItem', entityId: before.id, action: 'DELETE', field: 'suggestion', oldValue: { generationKey: key, amount: before.amount }, userId: req.user.userId });
        result.removed += 1;
      }
      await S.markDraft(tx, projectId);
      await S.refreshDraft(tx, projectId);
    }, { timeout: 30000 });

    res.json({ result, totals: await S.workingTotals(projectId) });
  } catch (err) {
    sendError(res, err, 'Apply BOQ suggestions');
  }
});

module.exports = router;
