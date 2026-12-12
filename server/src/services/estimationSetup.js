const { DEFAULT_RULES, DEFAULT_CATALOG, PHASES } = require('./estimation/defaults');

/**
 * Loads the editable defaults (estimation rules + sample material catalog).
 *
 * Insert-only: an existing rule or catalog item is never overwritten, so
 * re-running this after an ADMIN has tuned a value keeps their value. Safe to
 * run on every seed and from `npm run seed:estimation`.
 */
async function ensureEstimationDefaults(prisma) {
  let rules = 0;
  let items = 0;
  for (const r of DEFAULT_RULES) {
    const existing = await prisma.estimationRule.findUnique({ where: { key: r.key }, select: { id: true } });
    if (!existing) {
      await prisma.estimationRule.create({ data: r });
      rules += 1;
    }
  }
  for (const c of DEFAULT_CATALOG) {
    const existing = await prisma.materialCatalogItem.findUnique({ where: { name: c.name }, select: { id: true } });
    if (!existing) {
      await prisma.materialCatalogItem.create({ data: { ...c, isCustom: false } });
      items += 1;
    }
  }
  return { rulesCreated: rules, catalogItemsCreated: items };
}

/**
 * Every project has the same three phases. Created lazily (and idempotently)
 * so projects that predate estimation get them the first time they're used,
 * with the default task templates. `db` may be a transaction client.
 */
async function ensureProjectPhases(db, projectId) {
  const existing = await db.phase.findMany({ where: { projectId }, select: { type: true } });
  const have = new Set(existing.map((p) => p.type));
  for (const [index, def] of PHASES.entries()) {
    if (have.has(def.type)) continue;
    try {
      await db.phase.create({
        data: {
          projectId,
          type: def.type,
          name: def.name,
          sortOrder: index,
          tasks: { create: def.tasks.map((name, i) => ({ name, sortOrder: i })) },
        },
      });
    } catch (err) {
      // P2002: a concurrent request created it first - that's the goal anyway.
      if (err.code !== 'P2002') throw err;
    }
  }
  return db.phase.findMany({ where: { projectId }, orderBy: { sortOrder: 'asc' } });
}

module.exports = { ensureEstimationDefaults, ensureProjectPhases };
