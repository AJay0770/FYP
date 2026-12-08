const express = require('express');
const router = express.Router({ mergeParams: true });
const { Prisma } = require('@prisma/client');
const prisma = require('../utils/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { isEngineerAssigned, userHasProjectAccess } = require('../utils/projectAccess');
const { emitBudgetWarnings } = require('../services/estimationService');

const ENTRY_TYPES = ['RECEIVED', 'CONSUMED'];
const NAME_MAX = 120;
const CATEGORY_MAX = 60;
// Keeps quantity x unit cost far inside what the Decimal columns and the
// budget roll-ups (Decimal(16,2)) can hold.
const MAX_QUANTITY = 1e12;
const MAX_UNIT_COST = 1e12;
// Entries record deliveries/consumption that happened; a date years out is a
// typo. One day of slack covers timezone differences between browser and server.
const MIN_DATE = new Date('2000-01-01T00:00:00Z');
const FUTURE_SLACK_MS = 24 * 60 * 60 * 1000;

const bad = (message, statusCode = 400, code) => Object.assign(new Error(message), { statusCode, code });

// "  Portland   cement " -> "Portland cement"
const cleanText = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');

function parseNumber(raw) {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean' || typeof raw === 'object') return NaN;
  return Number(raw);
}

/**
 * Validates a material entry body. Returns { data } or { error }.
 * Everything that reaches Prisma is a checked string/number/Date, so bad input
 * is a 400 here instead of a Prisma 500.
 */
function parseEntry(body) {
  const src = body || {};
  const name = cleanText(src.name);
  const category = cleanText(src.category);
  if (!name || !category || !src.entryType || src.quantity === undefined || src.unitCost === undefined || !src.date) {
    return { error: 'Missing required fields: name, category, entryType, quantity, unitCost and date are required' };
  }
  if (name.length > NAME_MAX) return { error: `Material name must be ${NAME_MAX} characters or fewer` };
  if (category.length > CATEGORY_MAX) return { error: `Category must be ${CATEGORY_MAX} characters or fewer` };
  if (!ENTRY_TYPES.includes(src.entryType)) return { error: 'entryType must be RECEIVED or CONSUMED' };

  const quantity = parseNumber(src.quantity);
  if (!Number.isFinite(quantity) || quantity <= 0) return { error: 'quantity must be a number greater than 0' };
  if (quantity > MAX_QUANTITY) return { error: 'quantity is too large' };
  const unitCost = parseNumber(src.unitCost);
  if (!Number.isFinite(unitCost) || unitCost < 0) return { error: 'unitCost must be a number of 0 or more' };
  if (unitCost > MAX_UNIT_COST) return { error: 'unitCost is too large' };

  const date = new Date(src.date);
  if (typeof src.date !== 'string' || Number.isNaN(date.getTime())) return { error: 'date must be a valid date' };
  if (date < MIN_DATE) return { error: 'date cannot be before the year 2000' };
  if (date.getTime() > Date.now() + FUTURE_SLACK_MS) return { error: 'date cannot be in the future' };

  let boqItemId;
  if (src.boqItemId !== undefined) {
    if (src.boqItemId !== null && src.boqItemId !== '' && typeof src.boqItemId !== 'string') return { error: 'boqItemId must be a BOQ line id' };
    boqItemId = src.boqItemId || null;
  }

  // Decimal strings, not floats, so nothing is rounded on the way in.
  return { data: { name, category, entryType: src.entryType, quantity: String(quantity), unitCost: String(unitCost), date, boqItemId } };
}

// Optional link to a BOQ line (for estimate vs received vs consumed). It must
// be a line of the same project.
async function checkBoqLink(db, projectId, boqItemId) {
  if (!boqItemId) return;
  const line = await db.boqItem.findFirst({ where: { id: boqItemId, projectId }, select: { id: true } });
  if (!line) throw bad('boqItemId must be a BOQ line of this project');
}

/**
 * Serialises stock changes per project for the rest of the transaction.
 * Without it two concurrent "consume 60" requests against 100 in stock would
 * both read 100 and both succeed, leaving -20.
 */
function lockProjectStock(tx, projectId) {
  return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`materials:${projectId}`}))`;
}

// Received minus consumed for one material (case-insensitive name), optionally
// ignoring one entry (the one being edited/deleted).
async function stockOf(tx, projectId, name, excludeId = null) {
  const rows = await tx.$queryRaw`
    SELECT COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE -quantity END), 0) AS balance,
           COUNT(*) FILTER (WHERE "entryType" = 'RECEIVED') AS receipts
    FROM material_entries
    WHERE "projectId" = ${projectId}
      AND lower(name) = lower(${name})
      AND (${excludeId}::text IS NULL OR id <> ${excludeId})
  `;
  return { balance: new Prisma.Decimal(rows[0].balance), receipts: Number(rows[0].receipts) };
}

// An existing material's spelling wins, so "cement" joins "Cement" instead of
// starting a second, separately-counted material.
async function canonicalName(tx, projectId, name, excludeId = null) {
  const existing = await tx.materialEntry.findFirst({
    where: { projectId, name: { equals: name, mode: 'insensitive' }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: { createdAt: 'asc' },
    select: { name: true },
  });
  return existing ? existing.name : name;
}

const fmt = (d) => new Prisma.Decimal(d).toDecimalPlaces(4).toString();

/**
 * Rejects a change that would leave a material with negative stock.
 * `before` is the balance with the change's own row excluded, `delta` what the
 * change adds back (+received / -consumed, 0 for a delete). A change that
 * doesn't make an already-inconsistent (legacy) balance any worse is allowed,
 * so old data can still be corrected.
 */
function assertStock(name, { balance, receipts }, delta, current) {
  const after = balance.plus(delta);
  if (after.gte(0) || (current && after.gte(current))) return;
  if (receipts === 0 && delta.lt(0)) {
    throw bad(`No "${name}" has been received on this project yet. Record the delivery before recording consumption.`, 409, 'INSUFFICIENT_STOCK');
  }
  throw bad(`Not enough "${name}" in stock: ${fmt(balance)} available, this change needs ${fmt(balance.minus(after))}.`, 409, 'INSUFFICIENT_STOCK');
}

const signed = (entryType, quantity) => (entryType === 'RECEIVED' ? new Prisma.Decimal(quantity) : new Prisma.Decimal(quantity).neg());

function sendError(res, err, context) {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message, ...(err.code ? { code: err.code } : {}) });
  // P2003: an ADMIN posted to a project id that doesn't exist.
  if (err.code === 'P2003') return res.status(404).json({ error: 'Project not found' });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}

// Membership, not just role: an ENGINEER must be assigned. ADMINs can reach
// any project, but it still has to exist.
async function checkWriteAccess(req) {
  const { id: projectId } = req.params;
  if (req.user.role === 'ENGINEER') {
    if (!(await isEngineerAssigned(projectId, req.user.userId))) throw bad('Forbidden: not assigned to this project', 403);
  } else if (!(await prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }))) {
    throw bad('Project not found', 404);
  }
}

// POST /api/projects/:id/materials (ADMIN, or ENGINEER assigned to project)
router.post('/', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId } = req.params;
    const { data, error } = parseEntry(req.body);
    if (error) return res.status(400).json({ error });
    await checkWriteAccess(req);

    const entry = await prisma.$transaction(async (tx) => {
      await lockProjectStock(tx, projectId);
      await checkBoqLink(tx, projectId, data.boqItemId);
      const name = await canonicalName(tx, projectId, data.name);
      if (data.entryType === 'CONSUMED') {
        assertStock(name, await stockOf(tx, projectId, name), signed('CONSUMED', data.quantity));
      }
      return tx.materialEntry.create({
        data: { ...data, name, projectId, loggedById: req.user.userId, boqItemId: data.boqItemId || null },
      });
    });

    res.status(201).json(entry);
    // Deliveries are actual material spend: re-check budget warnings.
    if (entry.entryType === 'RECEIVED') emitBudgetWarnings(projectId);
  } catch (err) {
    sendError(res, err, 'Create material entry');
  }
});

// PUT /api/projects/:id/materials/:materialId (ADMIN, or ENGINEER assigned to project)
router.put('/:materialId', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId, materialId } = req.params;
    const { data, error } = parseEntry(req.body);
    if (error) return res.status(400).json({ error });
    await checkWriteAccess(req);

    const entry = await prisma.$transaction(async (tx) => {
      await lockProjectStock(tx, projectId);
      // Scoped by projectId as well as id: an id alone can't confirm the entry
      // belongs to *this* project.
      const old = await tx.materialEntry.findFirst({ where: { id: materialId, projectId } });
      if (!old) throw bad('Material entry not found', 404);
      await checkBoqLink(tx, projectId, data.boqItemId);
      const name = await canonicalName(tx, projectId, data.name, old.id);

      // The material this entry now belongs to...
      const target = await stockOf(tx, projectId, name, old.id);
      const targetCurrent = old.name.toLowerCase() === name.toLowerCase() ? target.balance.plus(signed(old.entryType, old.quantity)) : target.balance;
      assertStock(name, target, signed(data.entryType, data.quantity), targetCurrent);
      // ...and, if it was renamed, the material it used to count towards.
      if (old.name.toLowerCase() !== name.toLowerCase()) {
        const previous = await stockOf(tx, projectId, old.name, old.id);
        assertStock(old.name, previous, new Prisma.Decimal(0), previous.balance.plus(signed(old.entryType, old.quantity)));
      }

      return tx.materialEntry.update({
        where: { id: old.id },
        // boqItemId: absent leaves the link alone; null/'' clears it.
        data: { name, category: data.category, entryType: data.entryType, quantity: data.quantity, unitCost: data.unitCost, date: data.date, ...(data.boqItemId !== undefined ? { boqItemId: data.boqItemId } : {}) },
      });
    });

    res.json(entry);
    emitBudgetWarnings(projectId);
  } catch (err) {
    sendError(res, err, 'Update material entry');
  }
});

// DELETE /api/projects/:id/materials/:materialId (ADMIN, or ENGINEER assigned to project)
router.delete('/:materialId', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId, materialId } = req.params;
    await checkWriteAccess(req);

    const removed = await prisma.$transaction(async (tx) => {
      await lockProjectStock(tx, projectId);
      const old = await tx.materialEntry.findFirst({ where: { id: materialId, projectId } });
      if (!old) throw bad('Material entry not found', 404);
      // Deleting a delivery whose stock was already consumed would leave the
      // consumption with nothing behind it.
      if (old.entryType === 'RECEIVED') {
        const rest = await stockOf(tx, projectId, old.name, old.id);
        assertStock(old.name, rest, new Prisma.Decimal(0), rest.balance.plus(signed(old.entryType, old.quantity)));
      }
      await tx.materialEntry.delete({ where: { id: old.id } });
      return old;
    });

    res.status(204).end();
    if (removed.entryType === 'RECEIVED') emitBudgetWarnings(projectId);
  } catch (err) {
    sendError(res, err, 'Delete material entry');
  }
});

// GET /api/projects/:id/materials (role-scoped, newest-first)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const entries = await prisma.materialEntry.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: { loggedBy: { select: { id: true, name: true, email: true, role: true } } },
    });

    res.json(entries);
  } catch (err) {
    console.error('Get material entries error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/materials/summary (role-scoped, aggregated in the database)
//
// Grouped case-insensitively so legacy rows typed as "cement" and "Cement"
// count as one material (new entries are already stored under one spelling).
router.get('/summary', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const summary = await prisma.$queryRaw`
      SELECT
        MIN(name) AS name,
        COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE 0 END), 0)::float AS "totalReceived",
        COALESCE(SUM(CASE WHEN "entryType" = 'CONSUMED' THEN quantity ELSE 0 END), 0)::float AS "totalConsumed",
        (
          COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE 0 END), 0)
          - COALESCE(SUM(CASE WHEN "entryType" = 'CONSUMED' THEN quantity ELSE 0 END), 0)
        )::float AS "difference",
        (
          COALESCE(SUM(CASE WHEN "entryType" = 'CONSUMED' THEN quantity ELSE 0 END), 0)
          > COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE 0 END), 0)
        ) AS "discrepancy",
        COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity * "unitCost" ELSE 0 END), 0)::float AS "totalCost"
      FROM material_entries
      WHERE "projectId" = ${projectId}
      GROUP BY lower(name)
      ORDER BY lower(name)
    `;

    res.json(summary);
  } catch (err) {
    console.error('Get material summary error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
