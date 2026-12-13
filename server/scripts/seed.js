require('dotenv').config();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { PrismaClient } = require('@prisma/client');
const { ensureEstimationDefaults, ensureProjectPhases } = require('../src/services/estimationSetup');
const { createSampleResidentialProject } = require('./sampleResidentialProject');

const prisma = new PrismaClient();

const issueToken = (user) =>
  jwt.sign({ userId: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '24h' });

async function clearTables() {
  // Delete child tables before parent tables to respect FK constraints.
  await prisma.report.deleteMany();
  await prisma.safetyAlert.deleteMany();
  await prisma.camera.deleteMany();
  await prisma.chatMessage.deleteMany();
  await prisma.materialEntry.deleteMany();
  await prisma.siteUpdate.deleteMany();
  await prisma.attendanceRecord.deleteMany();
  await prisma.worker.deleteMany();
  await prisma.projectEngineer.deleteMany();
  await prisma.subscription.deleteMany();
  await prisma.project.deleteMany(); // cascades to every estimation table
  await prisma.user.deleteMany();
  // Catalog, price history and rules aren't project-scoped. TRUNCATE (not
  // DELETE) because price history is append-only by trigger.
  await prisma.$executeRawUnsafe('TRUNCATE TABLE material_price_history, project_material_prices, material_catalog_items, estimation_rules CASCADE');
}

// On a hosted (production) database this script must be deliberate: it wipes
// every table, and its accounts must not share a publicly known password.
const PRODUCTION = process.env.NODE_ENV === 'production';
const SEED_PASSWORD = process.env.SEED_PASSWORD || (PRODUCTION ? null : 'password123');

async function main() {
  if (PRODUCTION && process.env.SEED_ALLOW_WIPE !== '1') {
    throw new Error('Refusing to wipe a production database. Set SEED_ALLOW_WIPE=1 (fresh demo database only).');
  }
  if (!SEED_PASSWORD || SEED_PASSWORD.length < 10) {
    throw new Error('Set SEED_PASSWORD (10+ characters) for the demo accounts when seeding a production database.');
  }
  console.log('Clearing existing data...');
  await clearTables();

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);

  console.log('Creating users...');
  const admin = await prisma.user.create({
    data: { name: 'Admin User', email: 'admin@test.com', passwordHash, role: 'ADMIN', emailVerified: true },
  });

  const engineer1 = await prisma.user.create({
    data: { name: 'Engineer One', email: 'engineer1@test.com', passwordHash, role: 'ENGINEER', emailVerified: true },
  });

  const engineer2 = await prisma.user.create({
    data: { name: 'Engineer Two', email: 'engineer2@test.com', passwordHash, role: 'ENGINEER', emailVerified: true },
  });

  const client1 = await prisma.user.create({
    data: { name: 'Client One', email: 'client1@test.com', passwordHash, role: 'CLIENT', emailVerified: true },
  });

  const client2 = await prisma.user.create({
    data: { name: 'Client Two', email: 'client2@test.com', passwordHash, role: 'CLIENT', emailVerified: true },
  });

  console.log('Creating projects...');
  const project1 = await prisma.project.create({
    data: {
      name: 'Riverside Tower',
      gpsLat: 40.7128,
      gpsLng: -74.006,
      address: '123 Riverside Dr, New York, NY',
      clientId: client1.id,
      startDate: new Date('2026-01-01'),
      expectedCompletionDate: new Date('2026-12-31'),
      status: 'ACTIVE',
      clientBudget: 500000,
      clientBudgetEntries: { create: [{ amount: 500000, notes: 'Seeded client budget', setById: admin.id }] },
      createdById: admin.id,
      engineers: { create: [{ engineerId: engineer1.id }] },
    },
  });

  const project2 = await prisma.project.create({
    data: {
      name: 'Lakeside Villas',
      gpsLat: 34.0522,
      gpsLng: -118.2437,
      address: '456 Lakeside Ave, Los Angeles, CA',
      clientId: client2.id,
      startDate: new Date('2026-02-01'),
      expectedCompletionDate: new Date('2026-11-30'),
      status: 'PLANNING',
      clientBudget: 750000,
      clientBudgetEntries: { create: [{ amount: 750000, notes: 'Seeded client budget', setById: admin.id }] },
      createdById: admin.id,
      engineers: { create: [{ engineerId: engineer2.id }] },
    },
  });

  console.log('Loading estimation defaults (rules + sample catalog) and phases...');
  await ensureEstimationDefaults(prisma);
  await ensureProjectPhases(prisma, project1.id);
  await ensureProjectPhases(prisma, project2.id);

  console.log('Creating the sample residential project (10 marla house: estimate, revision, actuals)...');
  const sampleClient = await prisma.user.create({
    data: { name: 'Sample Client (Mr. Khan)', email: 'sampleclient@test.com', passwordHash, role: 'CLIENT', emailVerified: true },
  });
  const sample = await createSampleResidentialProject(prisma, { adminId: admin.id, engineerId: engineer1.id, clientId: sampleClient.id });

  const users = { admin, engineer1, engineer2, client1, client2, sampleClient };

  console.log('\n=== Seed complete ===\n');

  console.log('User IDs:');
  for (const [key, user] of Object.entries(users)) {
    console.log(`  ${key}: ${user.id} (${user.email})`);
  }

  console.log('\nProject IDs:');
  console.log(`  project1 (Riverside Tower, client1, engineer1): ${project1.id}`);
  console.log(`  project2 (Lakeside Villas, client2, engineer2): ${project2.id}`);
  console.log(`  sample   (10 marla house, sampleclient, engineer1): ${sample.projectId}`);
  console.log(`           v1 ${sample.v1Total} finalized -> v2 ${sample.v2Total} draft (cement 1,400 -> 1,500), client budget ${sample.clientBudget}`);

  console.log('\nSample JWT access tokens (24h expiry, payload: userId + role):');
  for (const [key, user] of Object.entries(users)) {
    console.log(`  ${key}: ${issueToken(user)}`);
  }

  console.log(PRODUCTION ? '\nAll seeded users share the SEED_PASSWORD you provided.\n' : '\nAll seeded users share the password: password123\n');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
