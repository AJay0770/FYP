/**
 * Loads the estimation defaults (rules + SAMPLE material catalog) into the
 * current database without touching anything else. Insert-only: values an
 * admin already edited are kept.
 *
 *   npm run seed:estimation
 */
require('dotenv').config();
const prisma = require('../src/utils/prisma');
const { ensureEstimationDefaults } = require('../src/services/estimationSetup');

ensureEstimationDefaults(prisma)
  .then((r) => console.log(`Estimation defaults: ${r.rulesCreated} rule(s), ${r.catalogItemsCreated} catalog item(s) added (existing ones kept).`))
  .catch((err) => {
    console.error('Seeding estimation defaults failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
