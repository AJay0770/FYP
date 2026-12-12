const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { budgetOverview, setClientBudget, budgetDashboard } = require('../services/estimationService');

// Largest amount a Decimal(16,2) column holds.
const MAX_AMOUNT = 99999999999999;

// GET /api/projects/:id/budget - estimated vs client budget vs actual spend,
// plus what the caller may do (so the UI can offer the right controls).
router.get('/', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    const overview = await budgetOverview(req.params.id);
    if (!overview) return res.status(404).json({ error: 'Project not found' });
    res.json({ ...overview, capabilities: capabilitiesFor(req.user) });
  } catch (err) {
    console.error('Budget overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/projects/:id/budget/client { amount, notes }
// The client-assigned budget: ADMIN, or the CLIENT of this project. Never
// touched by estimate generation, and every change is kept as history.
router.put('/client', authenticateToken, requireProjectCapability('setClientBudget'), async (req, res) => {
  try {
    const { amount, notes } = req.body || {};
    const value = amount === null ? null : amount === undefined || amount === '' ? NaN : Number(amount);
    if (value !== null && (!Number.isFinite(value) || value < 0 || value > MAX_AMOUNT)) {
      return res.status(400).json({ error: 'amount must be a number of 0 or more (or null to clear it)' });
    }
    if (notes !== undefined && notes !== null && (typeof notes !== 'string' || notes.length > 500)) {
      return res.status(400).json({ error: 'notes must be text of up to 500 characters' });
    }
    // Pass the original string when given, so no float rounding creeps in.
    await setClientBudget(req.params.id, { amount: value === null ? null : String(amount), notes: notes?.trim() || null }, req.user);
    res.json(await budgetOverview(req.params.id));
  } catch (err) {
    console.error('Set client budget error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/budget/client/history - newest first, with who set it.
router.get('/client/history', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    const entries = await prisma.clientBudgetEntry.findMany({
      where: { projectId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const ids = [...new Set(entries.map((e) => e.setById).filter(Boolean))];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, role: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, u]));
    res.json(entries.map((e) => ({ ...e, setBy: e.setById ? byId.get(e.setById) || null : null })));
  } catch (err) {
    console.error('Client budget history error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/budget/dashboard - estimate vs client budget vs
// actuals by phase/category/month, per-material estimate vs received vs
// consumed, version timeline and warnings.
router.get('/dashboard', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    const dash = await budgetDashboard(req.params.id);
    if (!dash) return res.status(404).json({ error: 'Project not found' });
    res.json({ ...dash, capabilities: capabilitiesFor(req.user) });
  } catch (err) {
    console.error('Budget dashboard error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/budget/audit - the financial audit trail, newest first.
router.get('/audit', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    const rows = await prisma.auditLog.findMany({ where: { projectId: req.params.id }, orderBy: { createdAt: 'desc' }, take: 200 });
    const ids = [...new Set(rows.map((r) => r.userId).filter(Boolean))];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, u.name]));
    res.json(rows.map((r) => ({ ...r, user: byId.get(r.userId) || null })));
  } catch (err) {
    console.error('Audit log error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
