const express = require('express');
const router = express.Router();
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { can } = require('../utils/estimationPermissions');
const { audit } = require('../utils/audit');
const { changeCatalogPrice, emitBudgetWarnings } = require('../services/estimationService');
const { STANDARD_CATEGORIES } = require('../services/estimation/categories');

// The material catalog is company-wide (not project-scoped): every signed-in
// user may read it; ADMIN/ENGINEER may change it (CAPABILITIES.editPrices).
router.use(authenticateToken);

const MAX_PRICE = 999999999999; // Decimal(14,2)
const requirePriceEditor = (req, res, next) => (can(req.user, 'editPrices') ? next() : res.status(403).json({ error: 'You do not have permission to edit material prices' }));

const text = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);
const category = (v) => (typeof v === 'string' && /^[A-Za-z0-9 _&/-]{1,40}$/.test(v.trim()) ? v.trim().toUpperCase().replace(/[\s/&-]+/g, '_') : null);
function priceOf(v) {
  const n = v === null || v === undefined || v === '' ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 && n <= MAX_PRICE ? String(v) : null;
}

// GET /api/catalog?q=&category=&includeInactive=true
router.get('/', async (req, res) => {
  try {
    const where = {};
    if (req.query.includeInactive !== 'true') where.isActive = true;
    if (req.query.category) where.category = String(req.query.category).toUpperCase();
    if (req.query.q) where.name = { contains: String(req.query.q).slice(0, 80), mode: 'insensitive' };
    const items = await prisma.materialCatalogItem.findMany({ where, orderBy: [{ category: 'asc' }, { name: 'asc' }] });
    res.json(items);
  } catch (err) {
    console.error('List catalog error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/catalog/categories - the standard list plus any custom ones in use.
router.get('/categories', async (req, res) => {
  try {
    const used = await prisma.materialCatalogItem.findMany({ select: { category: true }, distinct: ['category'] });
    const custom = used.map((u) => u.category).filter((c) => !STANDARD_CATEGORIES.includes(c)).sort();
    res.json({ standard: STANDARD_CATEGORIES, custom });
  } catch (err) {
    console.error('Catalog categories error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/catalog { name, category, unit, currentPrice, supplier } - add a custom material.
router.post('/', requirePriceEditor, async (req, res) => {
  try {
    const name = text(req.body?.name, 120);
    const cat = category(req.body?.category);
    const unit = text(req.body?.unit, 20);
    const price = priceOf(req.body?.currentPrice);
    const supplier = req.body?.supplier ? text(req.body.supplier, 120) : null;
    if (!name || !cat || !unit || price === null) {
      return res.status(400).json({ error: 'name, category, unit and a price of 0 or more are required' });
    }
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.materialCatalogItem.create({ data: { name, category: cat, unit, currentPrice: price, supplier, isCustom: true, createdById: req.user.userId } });
      await audit(tx, { entityType: 'MaterialCatalogItem', entityId: created.id, action: 'CREATE', newValue: { name, category: cat, unit, currentPrice: price }, userId: req.user.userId });
      return created;
    });
    res.status(201).json(item);
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A material with that name already exists' });
    console.error('Create catalog item error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/catalog/:itemId { name?, category?, unit?, supplier?, isActive? }
// Price changes go through PUT /:itemId/price so they always leave history.
router.patch('/:itemId', requirePriceEditor, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.currentPrice !== undefined) return res.status(400).json({ error: 'Change prices with PUT /api/catalog/:itemId/price' });
    const data = {};
    if (body.name !== undefined) { data.name = text(body.name, 120); if (!data.name) return res.status(400).json({ error: 'name cannot be empty' }); }
    if (body.category !== undefined) { data.category = category(body.category); if (!data.category) return res.status(400).json({ error: 'invalid category' }); }
    if (body.unit !== undefined) { data.unit = text(body.unit, 20); if (!data.unit) return res.status(400).json({ error: 'unit cannot be empty' }); }
    if (body.supplier !== undefined) data.supplier = body.supplier ? text(body.supplier, 120) : null;
    if (body.isActive !== undefined) { if (typeof body.isActive !== 'boolean') return res.status(400).json({ error: 'isActive must be true or false' }); data.isActive = body.isActive; }
    const item = await prisma.$transaction(async (tx) => {
      const before = await tx.materialCatalogItem.findUnique({ where: { id: req.params.itemId } });
      if (!before) return null;
      const updated = await tx.materialCatalogItem.update({ where: { id: req.params.itemId }, data });
      await audit(tx, { entityType: 'MaterialCatalogItem', entityId: before.id, action: 'UPDATE', oldValue: Object.fromEntries(Object.keys(data).map((k) => [k, before[k]])), newValue: data, userId: req.user.userId });
      return updated;
    });
    if (!item) return res.status(404).json({ error: 'Material not found' });
    res.json(item);
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A material with that name already exists' });
    console.error('Update catalog item error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/catalog/:itemId/price { price, reason }
// Updates the current price, appends history, re-prices every DRAFT estimate
// using it, and reports previous vs new price and the effect per project.
// FINALIZED versions and recorded actual expenses are never changed.
router.put('/:itemId/price', requirePriceEditor, async (req, res) => {
  try {
    const price = priceOf(req.body?.price);
    if (price === null) return res.status(400).json({ error: 'price must be a number of 0 or more' });
    const reason = req.body?.reason ? text(req.body.reason, 300) : null;
    const result = await changeCatalogPrice(req.params.itemId, { price, reason }, req.user);
    if (!result) return res.status(404).json({ error: 'Material not found' });
    // A price change can trip the "estimate moved by more than X%" warning.
    for (const p of result.projects || []) emitBudgetWarnings(p.projectId);
    res.json({
      item: result.item,
      unchanged: result.unchanged,
      previousPrice: result.previousPrice ?? result.item.currentPrice,
      newPrice: result.item.currentPrice,
      projects: result.projects || [],
    });
  } catch (err) {
    console.error('Change catalog price error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/catalog/:itemId/history - price changes, newest first.
router.get('/:itemId/history', async (req, res) => {
  try {
    const item = await prisma.materialCatalogItem.findUnique({ where: { id: req.params.itemId } });
    if (!item) return res.status(404).json({ error: 'Material not found' });
    const history = await prisma.materialPriceHistory.findMany({ where: { itemId: item.id }, orderBy: { changedAt: 'desc' }, take: 200 });
    const ids = [...new Set(history.map((h) => h.changedById).filter(Boolean))];
    const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
    const byId = new Map(users.map((u) => [u.id, u.name]));
    res.json({ item, history: history.map((h) => ({ ...h, changedBy: h.changedById ? byId.get(h.changedById) || null : null })) });
  } catch (err) {
    console.error('Catalog history error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
