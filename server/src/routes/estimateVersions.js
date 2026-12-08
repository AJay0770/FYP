const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectCapability, capabilitiesFor } = require('../utils/estimationPermissions');
const { audit, jsonSafe } = require('../utils/audit');
const E = require('../services/estimation');
const S = require('../services/estimationService');
const { isNumericOverflow, OVERFLOW_MESSAGE } = require('../utils/validate');

/**
 * Estimate versions.
 *
 *   generate  -> a DRAFT version (recomputed in place while it is a draft)
 *   finalize  -> ADMIN freezes it (DB trigger: snapshot/totals immutable);
 *                any previous FINALIZED version becomes SUPERSEDED
 *   revision  -> after finalizing, changes produce a NEW draft version,
 *                which requires a reason and can be diffed against the
 *                finalized one
 *
 * The estimated budget never touches the client-assigned budget.
 */
const view = requireProjectCapability('viewEstimate');
const generate = requireProjectCapability('generateEstimate');
const finalize = requireProjectCapability('finalizeEstimate');
const bad = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

function sendError(res, err, context) {
  if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
  if (err.code === 'P2002') return res.status(409).json({ error: 'Another estimate change happened at the same time - please retry' });
  if (isNumericOverflow(err)) return res.status(400).json({ error: 'The estimate total is too large to store. Check the quantities and rates entered.' });
  if (err.name === 'MissingRuleError') return res.status(500).json({ error: 'An estimation rule is missing - ask an admin to check Estimation rules' });
  console.error(`${context} error:`, err);
  return res.status(500).json({ error: 'Internal server error' });
}

const SUMMARY_FIELDS = {
  id: true, versionNumber: true, status: true, estimatedTotal: true, subtotal: true, materialTotal: true, laborTotal: true,
  machineryTotal: true, transportTotal: true, otherTotal: true, contingencyPct: true, contingencyAmount: true, taxPct: true,
  taxAmount: true, reason: true, createdById: true, createdAt: true, updatedAt: true, finalizedById: true, finalizedAt: true,
};

async function withNames(versions) {
  const ids = [...new Set(versions.flatMap((v) => [v.createdById, v.finalizedById]).filter(Boolean))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const byId = new Map(users.map((u) => [u.id, u.name]));
  return versions.map((v) => ({ ...v, createdBy: byId.get(v.createdById) || null, finalizedBy: byId.get(v.finalizedById) || null }));
}

/**
 * Creates or refreshes the DRAFT version from current data. A reason is
 * required when a finalized version exists (that makes it a revision).
 */
async function generateDraft(projectId, { reason }, user) {
  return prisma.$transaction(async (tx) => {
    const [draft, finalized, max] = await Promise.all([
      tx.estimateVersion.findFirst({ where: { projectId, status: 'DRAFT' } }),
      tx.estimateVersion.findFirst({ where: { projectId, status: 'FINALIZED' } }),
      tx.estimateVersion.aggregate({ where: { projectId }, _max: { versionNumber: true } }),
    ]);
    const built = await S.buildEstimate(projectId, tx);
    if (!built.items.length && !built.labor.length && !built.equipment.length && !built.expenses.length) {
      throw bad('Add at least one BOQ line, labor, equipment or expense before generating an estimate');
    }
    const figures = S.versionFigures(built.totals);
    const data = { ...figures, snapshot: jsonSafe(built.snapshot), totals: S.totalsJson(built.totals) };

    let version;
    if (draft) {
      version = await tx.estimateVersion.update({ where: { id: draft.id }, data: { ...data, ...(reason ? { reason } : {}) } });
    } else {
      if (finalized && !reason) throw bad('A reason is required for a revision of a finalized estimate');
      version = await tx.estimateVersion.create({
        data: { ...data, projectId, versionNumber: (max._max.versionNumber || 0) + 1, status: 'DRAFT', reason: reason || null, createdById: user.userId },
      });
    }
    await tx.project.update({ where: { id: projectId }, data: { estimationStatus: 'DRAFT' } });
    await audit(tx, { projectId, entityType: 'EstimateVersion', entityId: version.id, action: draft ? 'REGENERATE' : 'GENERATE', newValue: { versionNumber: version.versionNumber, estimatedTotal: version.estimatedTotal, reason: version.reason }, userId: user.userId });
    return version;
  }, { timeout: 30000 });
}

// GET /api/projects/:id/versions - timeline, live working totals, price impact.
router.get('/', authenticateToken, view, async (req, res) => {
  try {
    const projectId = req.params.id;
    const [versions, working, impact, project] = await Promise.all([
      prisma.estimateVersion.findMany({ where: { projectId }, select: SUMMARY_FIELDS, orderBy: { versionNumber: 'desc' } }),
      S.workingTotals(projectId),
      S.priceImpact(projectId),
      prisma.project.findUnique({ where: { id: projectId }, select: { estimationStatus: true, contingencyPct: true, taxPct: true } }),
    ]);
    const finalized = versions.find((v) => v.status === 'FINALIZED');
    // Has the working data moved away from the finalized estimate? (quantities,
    // structure, prices...). That is what a revision would capture.
    const drift = finalized && working ? E.money(E.d(working.grandTotal).minus(finalized.estimatedTotal)) : null;
    res.json({
      versions: await withNames(versions),
      working,
      priceImpact: impact,
      workingVsFinalized: drift === null ? null : { finalizedTotal: E.s(finalized.estimatedTotal), workingTotal: working.grandTotal, delta: E.s(drift) },
      project,
      capabilities: capabilitiesFor(req.user),
    });
  } catch (err) {
    sendError(res, err, 'List versions');
  }
});

// POST /api/projects/:id/versions/generate { reason? }
router.post('/generate', authenticateToken, generate, async (req, res) => {
  try {
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    const version = await generateDraft(req.params.id, { reason }, req.user);
    res.status(201).json(version);
  } catch (err) {
    sendError(res, err, 'Generate estimate');
  }
});

// POST /api/projects/:id/versions/revision-current-prices - one click from the
// "prices changed since finalized" banner: a revision at today's prices.
router.post('/revision-current-prices', authenticateToken, generate, async (req, res) => {
  try {
    const projectId = req.params.id;
    // Working lines already follow current prices; make sure they do before snapshotting.
    await prisma.$transaction((tx) => S.repriceLines(tx, projectId));
    const version = await generateDraft(projectId, { reason: 'Revision with current material prices' }, req.user);
    res.status(201).json(version);
  } catch (err) {
    sendError(res, err, 'Revision with current prices');
  }
});

// POST /api/projects/:id/versions/:versionId/finalize - ADMIN only.
router.post('/:versionId/finalize', authenticateToken, finalize, async (req, res) => {
  try {
    const projectId = req.params.id;
    const version = await prisma.$transaction(async (tx) => {
      const draft = await tx.estimateVersion.findFirst({ where: { id: req.params.versionId, projectId } });
      if (!draft) throw bad('Estimate version not found', 404);
      if (draft.status !== 'DRAFT') throw bad(`Only a draft can be finalized (this version is ${draft.status.toLowerCase()})`, 409);
      // Freeze exactly the current numbers (drafts track the working data).
      await S.refreshDraft(tx, projectId);
      const previous = await tx.estimateVersion.findFirst({ where: { projectId, status: 'FINALIZED' } });
      if (previous) await tx.estimateVersion.update({ where: { id: previous.id }, data: { status: 'SUPERSEDED' } });
      const done = await tx.estimateVersion.update({
        where: { id: draft.id },
        data: { status: 'FINALIZED', finalizedById: req.user.userId, finalizedAt: new Date() },
      });
      await tx.project.update({ where: { id: projectId }, data: { estimationStatus: 'FINALIZED' } });
      await audit(tx, { projectId, entityType: 'EstimateVersion', entityId: done.id, action: 'FINALIZE', oldValue: previous ? { supersededVersion: previous.versionNumber, total: previous.estimatedTotal } : undefined, newValue: { versionNumber: done.versionNumber, estimatedTotal: done.estimatedTotal }, userId: req.user.userId });
      return done;
    });
    res.json(version);
  } catch (err) {
    sendError(res, err, 'Finalize estimate');
  }
});

// DELETE /api/projects/:id/versions/:versionId - discard a draft only.
router.delete('/:versionId', authenticateToken, generate, async (req, res) => {
  try {
    const projectId = req.params.id;
    await prisma.$transaction(async (tx) => {
      const v = await tx.estimateVersion.findFirst({ where: { id: req.params.versionId, projectId } });
      if (!v) throw bad('Estimate version not found', 404);
      if (v.status !== 'DRAFT') throw bad('Finalized and superseded versions are permanent', 409);
      await tx.estimateVersion.delete({ where: { id: v.id } });
      const finalized = await tx.estimateVersion.findFirst({ where: { projectId, status: 'FINALIZED' } });
      await tx.project.update({ where: { id: projectId }, data: { estimationStatus: finalized ? 'FINALIZED' : 'DRAFT' } });
      await audit(tx, { projectId, entityType: 'EstimateVersion', entityId: v.id, action: 'DISCARD', oldValue: { versionNumber: v.versionNumber, estimatedTotal: v.estimatedTotal }, userId: req.user.userId });
    });
    res.status(204).end();
  } catch (err) {
    sendError(res, err, 'Discard draft');
  }
});

// GET /api/projects/:id/versions/diff?from=<id>&to=<id>
// Defaults: to = newest version, from = the one before it (or the finalized one).
router.get('/diff', authenticateToken, view, async (req, res) => {
  try {
    const projectId = req.params.id;
    const versions = await prisma.estimateVersion.findMany({ where: { projectId }, orderBy: { versionNumber: 'desc' } });
    const to = req.query.to ? versions.find((v) => v.id === req.query.to) : versions[0];
    const from = req.query.from ? versions.find((v) => v.id === req.query.from) : versions.find((v) => v.versionNumber < (to?.versionNumber ?? 0));
    if (!to || !from) return res.status(404).json({ error: 'Need two versions to compare' });
    const diff = E.diffSnapshots(from.snapshot, to.snapshot, { previousTotal: from.estimatedTotal, revisedTotal: to.estimatedTotal });
    res.json({
      from: { id: from.id, versionNumber: from.versionNumber, status: from.status, estimatedTotal: E.s(from.estimatedTotal) },
      to: { id: to.id, versionNumber: to.versionNumber, status: to.status, estimatedTotal: E.s(to.estimatedTotal), reason: to.reason },
      ...jsonSafe(diff),
    });
  } catch (err) {
    sendError(res, err, 'Diff versions');
  }
});

// GET /api/projects/:id/versions/:versionId - full snapshot + breakdowns.
router.get('/:versionId', authenticateToken, view, async (req, res) => {
  try {
    const v = await prisma.estimateVersion.findFirst({ where: { id: req.params.versionId, projectId: req.params.id } });
    if (!v) return res.status(404).json({ error: 'Estimate version not found' });
    const [named] = await withNames([v]);
    res.json(named);
  } catch (err) {
    sendError(res, err, 'Get version');
  }
});

module.exports = router;
