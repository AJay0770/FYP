/**
 * Checks the database-level guarantees behind the estimation module, against
 * the configured database (creates and removes its own throwaway rows):
 *
 *   - material price history is append-only;
 *   - a FINALIZED estimate version can't be edited (only -> SUPERSEDED);
 *   - at most one DRAFT / one FINALIZED version per project;
 *   - actual expenses can't be edited in place, only voided once.
 *
 *   npm run verify:estimation
 */
require('dotenv').config();
const prisma = require('../src/utils/prisma');

let failures = 0;
const check = async (label, fn, { shouldFail }) => {
  try {
    await fn();
    if (shouldFail) { failures += 1; console.log(`FAIL  ${label} (was allowed)`); } else console.log(`PASS  ${label}`);
  } catch (err) {
    if (shouldFail) console.log(`PASS  ${label} (rejected)`);
    else { failures += 1; console.log(`FAIL  ${label}: ${err.message.split('\n').pop()}`); }
  }
};

(async () => {
  const project = await prisma.project.findFirst({ select: { id: true, createdById: true } });
  const item = await prisma.materialCatalogItem.findFirst();
  if (!project || !item) throw new Error('Needs at least one project and catalog item (run a seed first).');
  const base = { projectId: project.id, snapshot: {}, totals: {}, materialTotal: 0, laborTotal: 0, machineryTotal: 0, transportTotal: 0, otherTotal: 0, subtotal: 100, contingencyPct: 0, contingencyAmount: 0, taxPct: 0, taxAmount: 0, estimatedTotal: 100 };
  const max = await prisma.estimateVersion.aggregate({ where: { projectId: project.id }, _max: { versionNumber: true } });
  let n = (max._max.versionNumber || 0) + 100;
  const created = { versions: [], expenses: [] };

  try {
    // Price history - inside a transaction that is always rolled back, since
    // an append-only row can't be cleaned up afterwards (that's the point).
    const ROLLBACK = new Error('rollback');
    await prisma.$transaction(async (tx) => {
      const h = await tx.materialPriceHistory.create({ data: { itemId: item.id, oldPrice: 1, newPrice: 2, reason: 'integrity check' } });
      const attempt = async (label, sql) => {
        await tx.$executeRawUnsafe('SAVEPOINT integrity');
        await check(label, () => tx.$executeRawUnsafe(sql, h.id), { shouldFail: true });
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT integrity');
      };
      await attempt('price history row cannot be updated', 'UPDATE material_price_history SET "newPrice" = 3 WHERE id = $1');
      await attempt('price history row cannot be deleted', 'DELETE FROM material_price_history WHERE id = $1');
      throw ROLLBACK;
    }).catch((err) => { if (err !== ROLLBACK) throw err; });

    // Estimate versions (skip if the project already has a draft/finalized one)
    const existing = await prisma.estimateVersion.count({ where: { projectId: project.id, status: { in: ['DRAFT', 'FINALIZED'] } } });
    if (existing === 0) {
      const fin = await prisma.estimateVersion.create({ data: { ...base, versionNumber: n++, status: 'FINALIZED', finalizedAt: new Date() } });
      created.versions.push(fin.id);
      await check('finalized version total cannot change', () => prisma.estimateVersion.update({ where: { id: fin.id }, data: { estimatedTotal: 999 } }), { shouldFail: true });
      await check('finalized version snapshot cannot change', () => prisma.estimateVersion.update({ where: { id: fin.id }, data: { snapshot: { tampered: true } } }), { shouldFail: true });
      await check('finalized version cannot go back to DRAFT', () => prisma.estimateVersion.update({ where: { id: fin.id }, data: { status: 'DRAFT' } }), { shouldFail: true });
      await check('a second FINALIZED version is refused', async () => { const v = await prisma.estimateVersion.create({ data: { ...base, versionNumber: n++, status: 'FINALIZED' } }); created.versions.push(v.id); }, { shouldFail: true });
      const draft = await prisma.estimateVersion.create({ data: { ...base, versionNumber: n++, status: 'DRAFT' } });
      created.versions.push(draft.id);
      await check('a draft can be recomputed', () => prisma.estimateVersion.update({ where: { id: draft.id }, data: { estimatedTotal: 150 } }), { shouldFail: false });
      await check('a second DRAFT version is refused', async () => { const v = await prisma.estimateVersion.create({ data: { ...base, versionNumber: n++, status: 'DRAFT' } }); created.versions.push(v.id); }, { shouldFail: true });
      await check('finalized -> superseded is allowed', () => prisma.estimateVersion.update({ where: { id: fin.id }, data: { status: 'SUPERSEDED' } }), { shouldFail: false });
      await check('superseded version stays frozen', () => prisma.estimateVersion.update({ where: { id: fin.id }, data: { status: 'FINALIZED' } }), { shouldFail: true });
    } else {
      console.log('SKIP  version checks (project already has a draft/finalized version)');
    }

    // Actual expenses
    const exp = await prisma.actualExpense.create({ data: { projectId: project.id, category: 'OTHER', description: 'integrity check', amount: 100, date: new Date() } });
    created.expenses.push(exp.id);
    await check('actual expense amount cannot be edited', () => prisma.actualExpense.update({ where: { id: exp.id }, data: { amount: 200 } }), { shouldFail: true });
    await check('actual expense can be voided', () => prisma.actualExpense.update({ where: { id: exp.id }, data: { voidedAt: new Date(), voidReason: 'check' } }), { shouldFail: false });
    await check('a voided expense cannot change again', () => prisma.actualExpense.update({ where: { id: exp.id }, data: { voidReason: 'again' } }), { shouldFail: true });
  } finally {
    // Clean up (DELETE isn't guarded for versions or expenses).
    await prisma.estimateVersion.deleteMany({ where: { id: { in: created.versions } } });
    await prisma.actualExpense.deleteMany({ where: { id: { in: created.expenses } } });
    await prisma.$disconnect();
  }
  console.log(failures ? `\n${failures} check(s) failed` : '\nAll integrity checks passed');
  process.exitCode = failures ? 1 : 0;
})().catch(async (err) => {
  console.error('Integrity check error:', err.message);
  process.exitCode = 1;
  await prisma.$disconnect();
});
