const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { parseFields, MONEY, isNumericOverflow, OVERFLOW_MESSAGE } = require('../utils/validate');
const { audit } = require('../utils/audit');
const S = require('../services/estimationService');

/**
 * Actual (real) spend that is NOT a logged material delivery. Deliveries are
 * recorded in the Materials panel (RECEIVED x unit cost) and counted from
 * there; a purchase is recorded in one place only, so the two never double
 * count.
 *
 * Rows are immutable (DB trigger): "edit" voids the old row and inserts a
 * replacement that points back at it; "delete" voids. History is kept.
 */
const view = requireProjectCapability('viewEstimate');
const record = requireProjectCapability('recordActuals');
const KINDS = ['MATERIAL', 'LABOR', 'MACHINERY', 'TRANSPORT', 'OTHER'];
const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

const FIELDS = {
  category: { type: 'enum', required: true, values: KINDS, label: 'Category' },
  description: { type: 'string', required: true, maxLength: 200, label: 'Description' },
  // A recorded spend of 0 is not a spend; it would only clutter the history.
  amount: { ...MONEY, min: 0.01, required: true, label: 'Amount' },
  quantity: { type: 'decimal', min: 0, max: 99999999999999, label: 'Quantity' },
  unit: { type: 'string', maxLength: 20 },
  date: { type: 'string', required: true, maxLength: 30, label: 'Date' },
  vendor: { type: 'string', maxLength: 120 },
  notes: { type: 'string', maxLength: 1000 },
  phaseId: { type: 'string', maxLength: 64 },
  boqItemId: { type: 'string', maxLength: 64 },
};

function sendError(res, err, context) {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (isNumericOverflow(err)) return res.status(400).json({ error: OVERFLOW_MESSAGE });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}

// Actuals record money already spent: not before 2000 (a typo) and not in
// the future (one day of slack for browser/server timezone differences).
const MIN_DATE = new Date('2000-01-01T00:00:00Z');
const FUTURE_SLACK_MS = 24 * 60 * 60 * 1000;

async function validate(db, projectId, data) {
  const date = new Date(data.date);
  if (Number.isNaN(date.getTime())) throw bad('date must be a valid date');
  if (date < MIN_DATE) throw bad('date cannot be before the year 2000');
  if (date.getTime() > Date.now() + FUTURE_SLACK_MS) throw bad('date cannot be in the future - record expenses once they are incurred');
  if (data.phaseId && !(await db.phase.findFirst({ where: { id: data.phaseId, projectId }, select: { id: true } }))) throw bad('phaseId must be a phase of this project');
  if (data.boqItemId) {
    const line = await db.boqItem.findFirst({ where: { id: data.boqItemId, projectId }, select: { phaseId: true } });
    if (!line) throw bad('boqItemId must be a BOQ line of this project');
    // A BOQ line belongs to exactly one phase; booking its spend to another
    // phase would make the per-phase actuals disagree with the per-line ones.
    if (data.phaseId && data.phaseId !== line.phaseId) throw bad('The selected BOQ item belongs to a different phase');
    if (!data.phaseId) data.phaseId = line.phaseId; // a linked line implies its phase
  }
  return { ...data, date };
}

async function withNames(rows) {
  const ids = [...new Set(rows.flatMap((r) => [r.createdById, r.voidedById]).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const byId = new Map(users.map((u) => [u.id, u.name]));
  return rows.map((r) => ({ ...r, createdBy: byId.get(r.createdById) || null, voidedBy: byId.get(r.voidedById) || null }));
}

// GET /api/projects/:id/actuals?includeVoided=true
router.get('/', authenticateToken, view, async (req, res) => {
  try {
    const where = { projectId: req.params.id, ...(req.query.includeVoided === 'true' ? {} : { voidedAt: null }) };
    const rows = await prisma.actualExpense.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], include: { boqItem: { select: { name: true } } } });
    res.json({ expenses: await withNames(rows), categories: KINDS, capabilities: capabilitiesFor(req.user) });
  } catch (err) {
    sendError(res, err, 'List actual expenses');
  }
});

// POST /api/projects/:id/actuals
router.post('/', authenticateToken, record, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, FIELDS);
    if (error) return res.status(400).json({ error });
    const projectId = req.params.id;
    const row = await prisma.$transaction(async (tx) => {
      const values = await validate(tx, projectId, data);
      const created = await tx.actualExpense.create({ data: { ...values, projectId, createdById: req.user.userId } });
      await audit(tx, { projectId, entityType: 'ActualExpense', entityId: created.id, action: 'CREATE', newValue: created, userId: req.user.userId });
      return created;
    });
    S.emitBudgetWarnings(projectId);
    res.status(201).json(row);
  } catch (err) {
    sendError(res, err, 'Create actual expense');
  }
});

// PUT /api/projects/:id/actuals/:expenseId - void + replacement (never in place).
router.put('/:expenseId', authenticateToken, record, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, FIELDS);
    if (error) return res.status(400).json({ error });
    const projectId = req.params.id;
    const row = await prisma.$transaction(async (tx) => {
      const old = await tx.actualExpense.findFirst({ where: { id: req.params.expenseId, projectId } });
      if (!old) throw bad('Expense not found', 404);
      if (old.voidedAt) throw bad('This expense was already changed or removed', 409);
      const values = await validate(tx, projectId, data);
      await tx.actualExpense.update({ where: { id: old.id }, data: { voidedAt: new Date(), voidedById: req.user.userId, voidReason: 'Edited (replaced)' } });
      const replacement = await tx.actualExpense.create({ data: { ...values, projectId, createdById: req.user.userId, replacesId: old.id } });
      await audit(tx, { projectId, entityType: 'ActualExpense', entityId: replacement.id, action: 'UPDATE', oldValue: old, newValue: replacement, userId: req.user.userId });
      return replacement;
    });
    S.emitBudgetWarnings(projectId);
    res.json(row);
  } catch (err) {
    sendError(res, err, 'Edit actual expense');
  }
});

// DELETE /api/projects/:id/actuals/:expenseId { reason? } - voids, keeps history.
router.delete('/:expenseId', authenticateToken, record, async (req, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : '';
    const projectId = req.params.id;
    await prisma.$transaction(async (tx) => {
      const old = await tx.actualExpense.findFirst({ where: { id: req.params.expenseId, projectId } });
      if (!old) throw bad('Expense not found', 404);
      if (old.voidedAt) throw bad('This expense was already removed', 409);
      await tx.actualExpense.update({ where: { id: old.id }, data: { voidedAt: new Date(), voidedById: req.user.userId, voidReason: reason || 'Removed' } });
      await audit(tx, { projectId, entityType: 'ActualExpense', entityId: old.id, action: 'VOID', oldValue: old, newValue: { reason: reason || 'Removed' }, userId: req.user.userId });
    });
    S.emitBudgetWarnings(projectId);
    res.status(204).end();
  } catch (err) {
    sendError(res, err, 'Remove actual expense');
  }
});

module.exports = router;
