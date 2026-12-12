const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability } = require('../utils/estimationPermissions');
const { effectivePrices, setProjectPrice, priceImpact } = require('../services/estimationService');

const MAX_PRICE = 999999999999;

// GET /api/projects/:id/prices - every active catalog item with this
// project's effective price (override or catalog) and which one applies.
router.get('/', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    const [items, eff] = await Promise.all([
      prisma.materialCatalogItem.findMany({ where: { isActive: true }, orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
      effectivePrices(req.params.id),
    ]);
    res.json(items.map((i) => ({
      ...i,
      effectivePrice: eff.get(i.id)?.price.toString() ?? i.currentPrice.toString(),
      priceSource: eff.get(i.id)?.source ?? 'CATALOG',
    })));
  } catch (err) {
    console.error('Project prices error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/projects/:id/prices/:catalogItemId { price } - project-only price.
// DELETE the same path to go back to the catalog price.
async function save(req, res, price) {
  try {
    const item = await prisma.materialCatalogItem.findUnique({ where: { id: req.params.catalogItemId }, select: { id: true } });
    if (!item) return res.status(404).json({ error: 'Material not found' });
    const result = await setProjectPrice(req.params.id, item.id, price, req.user);
    res.json({
      linesChanged: result.linesChanged,
      draft: result.draft ? { previousTotal: result.draft.previousTotal.toString(), newTotal: result.draft.newTotal.toString() } : null,
    });
  } catch (err) {
    console.error('Project price override error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

router.put('/:catalogItemId', authenticateToken, requireProjectCapability('editPrices'), (req, res) => {
  const n = req.body?.price === null || req.body?.price === undefined || req.body?.price === '' ? NaN : Number(req.body.price);
  if (!Number.isFinite(n) || n < 0 || n > MAX_PRICE) return res.status(400).json({ error: 'price must be a number of 0 or more' });
  return save(req, res, String(req.body.price));
});

router.delete('/:catalogItemId', authenticateToken, requireProjectCapability('editPrices'), (req, res) => save(req, res, null));

// GET /api/projects/:id/prices/impact - how current prices would change the
// finalized estimate (null when nothing is finalized).
router.get('/impact', authenticateToken, requireProjectCapability('viewEstimate'), async (req, res) => {
  try {
    res.json({ impact: await priceImpact(req.params.id) });
  } catch (err) {
    console.error('Price impact error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
