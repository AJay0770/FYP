const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { parseFields, MONEY, PRICE, isNumericOverflow, OVERFLOW_MESSAGE } = require('../utils/validate');
const { audit } = require('../utils/audit');
const E = require('../services/estimation');
const { LABOR_TRADES, EXPENSE_CATEGORIES } = require('../services/estimation/categories');
const S = require('../services/estimationService');
const { ensureProjectPhases } = require('../services/estimationSetup');

/**
 * Phases (status, optional budget cap, task checklist) and the non-BOQ
 * estimated costs: labor, machinery/equipment and other expenses. Totals
 * are always computed here; responses include the working estimate totals.
 */
const view = requireProjectCapability('viewEstimate');
const edit = requireProjectCapability('editEstimate');
const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function sendError(res, err, context) {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (isNumericOverflow(err)) return res.status(400).json({ error: OVERFLOW_MESSAGE });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}

async function phaseOf(db, projectId, phaseId) {
  if (!phaseId) throw bad('phaseId is required');
  const phase = await db.phase.findFirst({ where: { id: phaseId, projectId }, select: { id: true } });
  if (!phase) throw bad('phaseId must be a phase of this project');
}

// ---------------------------------------------------------------------------
// Phases
// ---------------------------------------------------------------------------

// GET /api/projects/:id/costs - phases with tasks, labor, equipment, expenses, totals.
router.get('/', authenticateToken, view, async (req, res) => {
  try {
    const projectId = req.params.id;
    await ensureProjectPhases(prisma, projectId);
    const [phases, labor, equipment, expenses] = await Promise.all([
      prisma.phase.findMany({ where: { projectId }, orderBy: { sortOrder: 'asc' }, include: { tasks: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } } }),
      prisma.laborEstimate.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
      prisma.equipmentEstimate.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
      prisma.expenseItem.findMany({ where: { projectId }, orderBy: { createdAt: 'asc' } }),
    ]);
    res.json({ phases, labor, equipment, expenses, trades: LABOR_TRADES, expenseCategories: EXPENSE_CATEGORIES, totals: await S.workingTotals(projectId), capabilities: capabilitiesFor(req.user) });
  } catch (err) {
    sendError(res, err, 'List costs');
  }
});

// PATCH /api/projects/:id/costs/phases/:phaseId { status, allocatedBudget }
router.patch('/phases/:phaseId', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, {
      status: { type: 'enum', values: ['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'] },
      allocatedBudget: { ...MONEY, label: 'Allocated budget' },
    }, { partial: true });
    if (error) return res.status(400).json({ error });
    const projectId = req.params.id;
    const phase = await prisma.$transaction(async (tx) => {
      const before = await tx.phase.findFirst({ where: { id: req.params.phaseId, projectId } });
      if (!before) throw bad('Phase not found', 404);
      const updated = await tx.phase.update({ where: { id: before.id }, data });
      if (data.allocatedBudget !== undefined && String(before.allocatedBudget) !== String(updated.allocatedBudget)) {
        await audit(tx, { projectId, entityType: 'Phase', entityId: before.id, action: 'UPDATE', field: 'allocatedBudget', oldValue: before.allocatedBudget, newValue: updated.allocatedBudget, userId: req.user.userId });
      }
      return updated;
    });
    res.json(phase);
  } catch (err) {
    sendError(res, err, 'Update phase');
  }
});

// Tasks: custom tasks per phase, done/undone. No prices.
router.post('/phases/:phaseId/tasks', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, { name: { type: 'string', required: true, maxLength: 120, label: 'Task' } });
    if (error) return res.status(400).json({ error });
    await phaseOf(prisma, req.params.id, req.params.phaseId);
    const count = await prisma.phaseTask.count({ where: { phaseId: req.params.phaseId } });
    res.status(201).json(await prisma.phaseTask.create({ data: { phaseId: req.params.phaseId, name: data.name, isCustom: true, sortOrder: count } }));
  } catch (err) {
    sendError(res, err, 'Create task');
  }
});

router.patch('/phases/:phaseId/tasks/:taskId', authenticateToken, edit, async (req, res) => {
  try {
    const { data, error } = parseFields(req.body, { name: { type: 'string', maxLength: 120 }, isDone: { type: 'bool' } }, { partial: true });
    if (error) return res.status(400).json({ error });
    if (data.name === null) return res.status(400).json({ error: 'Task cannot be empty' });
    const { count } = await prisma.phaseTask.updateMany({ where: { id: req.params.taskId, phaseId: req.params.phaseId, phase: { projectId: req.params.id } }, data });
    if (!count) return res.status(404).json({ error: 'Task not found' });
    res.json(await prisma.phaseTask.findUnique({ where: { id: req.params.taskId } }));
  } catch (err) {
    sendError(res, err, 'Update task');
  }
});

router.delete('/phases/:phaseId/tasks/:taskId', authenticateToken, edit, async (req, res) => {
  try {
    const { count } = await prisma.phaseTask.deleteMany({ where: { id: req.params.taskId, phaseId: req.params.phaseId, phase: { projectId: req.params.id } } });
    if (!count) return res.status(404).json({ error: 'Task not found' });
    res.status(204).end();
  } catch (err) {
    sendError(res, err, 'Delete task');
  }
});

// ---------------------------------------------------------------------------
// Labor, equipment, other expenses: same CRUD shape, server-computed totals.
// ---------------------------------------------------------------------------
function costCollection(path, model, entityType, fields, totalOf) {
  const finalize = async (db, projectId, data, before = {}) => {
    if (data.phaseId !== undefined) await phaseOf(db, projectId, data.phaseId);
    const merged = { ...before, ...data };
    return totalOf ? { ...data, total: totalOf(merged) } : data;
  };

  router.post(`/${path}`, authenticateToken, edit, async (req, res) => {
    try {
      const { data, error } = parseFields(req.body, fields);
      if (error) return res.status(400).json({ error });
      const projectId = req.params.id;
      const row = await prisma.$transaction(async (tx) => {
        const values = await finalize(tx, projectId, data);
        const created = await tx[model].create({ data: { ...values, projectId } });
        await audit(tx, { projectId, entityType, entityId: created.id, action: 'CREATE', newValue: created, userId: req.user.userId });
        await S.markDraft(tx, projectId);
        await S.refreshDraft(tx, projectId);
        return created;
      });
      res.status(201).json({ item: row, totals: await S.workingTotals(projectId) });
    } catch (err) {
      sendError(res, err, `Create ${entityType}`);
    }
  });

  router.patch(`/${path}/:itemId`, authenticateToken, edit, async (req, res) => {
    try {
      const { data, error } = parseFields(req.body, fields, { partial: true });
      if (error) return res.status(400).json({ error });
      for (const [k, rule] of Object.entries(fields)) if (rule.required && data[k] === null) return res.status(400).json({ error: `${rule.label || k} cannot be empty` });
      const projectId = req.params.id;
      const row = await prisma.$transaction(async (tx) => {
        const before = await tx[model].findFirst({ where: { id: req.params.itemId, projectId } });
        if (!before) throw bad('Not found', 404);
        const values = await finalize(tx, projectId, data, before);
        const updated = await tx[model].update({ where: { id: before.id }, data: values });
        await audit(tx, { projectId, entityType, entityId: before.id, action: 'UPDATE', oldValue: before, newValue: updated, userId: req.user.userId });
        await S.refreshDraft(tx, projectId);
        return updated;
      });
      res.json({ item: row, totals: await S.workingTotals(projectId) });
    } catch (err) {
      sendError(res, err, `Update ${entityType}`);
    }
  });

  router.delete(`/${path}/:itemId`, authenticateToken, edit, async (req, res) => {
    try {
      const projectId = req.params.id;
      await prisma.$transaction(async (tx) => {
        const before = await tx[model].findFirst({ where: { id: req.params.itemId, projectId } });
        if (!before) throw bad('Not found', 404);
        await tx[model].delete({ where: { id: before.id } });
        await audit(tx, { projectId, entityType, entityId: before.id, action: 'DELETE', oldValue: before, userId: req.user.userId });
        await S.refreshDraft(tx, projectId);
      });
      res.json({ item: null, totals: await S.workingTotals(projectId) });
    } catch (err) {
      sendError(res, err, `Delete ${entityType}`);
    }
  });
}

costCollection('labor', 'laborEstimate', 'LaborEstimate', {
  phaseId: { type: 'string', required: true, maxLength: 64, label: 'Phase' },
  trade: { type: 'enum', required: true, values: LABOR_TRADES, label: 'Trade' },
  description: { type: 'string', maxLength: 200 },
  workers: { type: 'int', required: true, min: 0, max: 100000, label: 'Workers' },
  dailyWage: { ...PRICE, required: true, label: 'Daily wage' },
  days: { type: 'decimal', required: true, min: 0, max: 100000, label: 'Days' },
}, (m) => E.laborTotal(m));

costCollection('equipment', 'equipmentEstimate', 'EquipmentEstimate', {
  phaseId: { type: 'string', required: true, maxLength: 64, label: 'Phase' },
  name: { type: 'string', required: true, maxLength: 120, label: 'Equipment' },
  mode: { type: 'enum', values: ['RENTAL', 'PURCHASE'], default: 'RENTAL', label: 'Rental or purchase' },
  quantity: { type: 'decimal', min: 0, max: 100000, default: '1', label: 'Quantity' },
  durationDays: { type: 'decimal', min: 0, max: 100000, label: 'Duration (days)' },
  dailyRate: { ...PRICE, label: 'Daily rate' },
  fixedPrice: { ...PRICE, label: 'Fixed price' },
}, (m) => E.equipmentTotal(m));

costCollection('expenses', 'expenseItem', 'ExpenseItem', {
  phaseId: { type: 'string', required: true, maxLength: 64, label: 'Phase' },
  category: { type: 'enum', required: true, values: EXPENSE_CATEGORIES, label: 'Category' },
  description: { type: 'string', required: true, maxLength: 200, label: 'Description' },
  amount: { ...MONEY, required: true, label: 'Amount' },
}, null);

module.exports = router;
