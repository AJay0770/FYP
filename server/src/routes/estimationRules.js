const express = require('express');
const router = express.Router();
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { can } = require('../utils/estimationPermissions');
const { audit } = require('../utils/audit');

router.use(authenticateToken);

// GET /api/estimation-rules - every coefficient the calculation module uses.
// Readable by everyone signed in (the numbers behind an estimate aren't secret).
router.get('/', async (req, res) => {
  try {
    const rules = await prisma.estimationRule.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] });
    res.json({ rules, canEdit: can(req.user, 'editRules') });
  } catch (err) {
    console.error('List estimation rules error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PUT /api/estimation-rules/:key { value } - ADMIN only, audited. Affects
// future suggestions/estimates only; finalized versions keep the rule values
// they were built with (stored in their snapshot).
router.put('/:key', async (req, res) => {
  try {
    if (!can(req.user, 'editRules')) return res.status(403).json({ error: 'Only an admin can edit estimation rules' });
    const n = req.body?.value === null || req.body?.value === undefined || req.body?.value === '' ? NaN : Number(req.body.value);
    if (!Number.isFinite(n) || n < 0 || n > 999999999999) return res.status(400).json({ error: 'value must be a number of 0 or more' });
    const updated = await prisma.$transaction(async (tx) => {
      const rule = await tx.estimationRule.findUnique({ where: { key: req.params.key } });
      if (!rule) return null;
      // Ratios used as divisors must stay positive.
      if (n === 0 && /PER_|COVERAGE|BAG_CFT|_PARTS|FACTOR/.test(rule.key) && !/^WASTAGE_/.test(rule.key)) {
        throw Object.assign(new Error('zero'), { statusCode: 400 });
      }
      const next = await tx.estimationRule.update({ where: { key: rule.key }, data: { value: String(req.body.value), updatedById: req.user.userId } });
      await audit(tx, { entityType: 'EstimationRule', entityId: rule.key, action: 'UPDATE', field: 'value', oldValue: rule.value, newValue: next.value, userId: req.user.userId });
      return next;
    });
    if (!updated) return res.status(404).json({ error: 'Rule not found' });
    res.json(updated);
  } catch (err) {
    if (err.statusCode === 400) return res.status(400).json({ error: 'This rule must be greater than 0' });
    console.error('Update estimation rule error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
