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

module.exports = { loadRules, latestVersions, actualSpend, budgetOverview, setClientBudget };
