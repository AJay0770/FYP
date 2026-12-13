#!/usr/bin/env node
/**
 * Every automated check in one command:   npm test   (from the repo root)
 *
 *   1. server unit tests              (node --test, estimation module)
 *   2. API end-to-end suite           (Postman/Newman, 700+ requests)
 *      - on a SEPARATE database: E2E_DATABASE_URL, or the DATABASE_URL from
 *        server/.env with "_e2e" appended to the database name. It is created
 *        and migrated if needed, and wiped + reseeded by the suite. Your dev
 *        data is never touched.
 *      - against a fresh API process on port E2E_PORT (default 3100), so
 *        in-memory state (rate limits, alert cooldowns) never leaks between
 *        runs, and a dev server on :3000 can keep running.
 *   3. client production build        (catches compile errors)
 *   4. AI integration suite           (ai-service/test_integration.py; stages
 *                                      whose service isn't running are SKIPPED)
 *
 * Prerequisites: PostgreSQL running; object storage running (`npm run storage`)
 * for the upload tests; ai-service/venv for step 4. Exit code is non-zero if
 * any step fails.
 */
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const SERVER = path.join(ROOT, 'server');
// Read only what this runner needs from server/.env - loading the whole file
// into process.env would leak server settings (e.g. a blank CAMERA_SOURCE)
// into the AI suite's environment. Each service still loads its own .env.
const serverEnvPath = path.join(SERVER, '.env');
const serverEnv = fs.existsSync(serverEnvPath) ? require('dotenv').parse(fs.readFileSync(serverEnvPath)) : {};

const E2E_PORT = process.env.E2E_PORT || '3100';
const results = [];
const isWin = process.platform === 'win32';

function e2eDatabaseUrl() {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  const devUrl = process.env.DATABASE_URL || serverEnv.DATABASE_URL;
  if (!devUrl) throw new Error('DATABASE_URL is not set in server/.env');
  const url = new URL(devUrl);
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = `/${/e2e|test/i.test(name) ? name : `${name}_e2e`}`;
  return url.toString();
}

function run(label, command, args, { cwd = ROOT, env = {}, allowFail = false } = {}) {
  process.stdout.write(`\n=== ${label} ===\n`);
  const started = Date.now();
  const res = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit', shell: isWin });
  const ok = res.status === 0;
  if (!allowFail) results.push({ label, ok, seconds: ((Date.now() - started) / 1000).toFixed(0) });
  return ok;
}

async function waitForHealth(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

(async () => {
  const dbUrl = e2eDatabaseUrl();
  const dbEnv = { DATABASE_URL: dbUrl };

  // 0. Test database: create if missing (ignore "already exists"), then migrate.
  const admin = new URL(dbUrl);
  const dbName = decodeURIComponent(admin.pathname.slice(1));
  admin.pathname = '/postgres';
  spawnSync('npx', ['prisma', 'db', 'execute', '--url', admin.toString(), '--stdin'], {
    cwd: SERVER, input: `CREATE DATABASE "${dbName.replace(/"/g, '')}";`, shell: isWin, stdio: ['pipe', 'ignore', 'ignore'],
  });
  if (!run('Migrate the test database', 'npx', ['prisma', 'migrate', 'deploy'], { cwd: SERVER, env: dbEnv })) {
    console.error('Could not migrate the test database. Is PostgreSQL running?');
    process.exit(1);
  }

  // 1. Unit tests.
  run('Server unit tests', 'node', ['--test', 'tests/unit/'], { cwd: SERVER });

  // 2. E2E against a dedicated API process.
  const server = spawn('node', ['src/index.js'], {
    cwd: SERVER,
    env: { ...process.env, ...dbEnv, PORT: E2E_PORT, DISABLE_CRON: 'true' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let serverErr = '';
  server.stderr.on('data', (d) => { serverErr = (serverErr + d).slice(-2000); });
  const up = await waitForHealth(`http://localhost:${E2E_PORT}/api/health`, 30000);
  if (!up) {
    console.error(`The test API did not start on :${E2E_PORT}.\n${serverErr}`);
    results.push({ label: 'API end-to-end suite', ok: false, seconds: '0' });
  } else {
    run('API end-to-end suite', 'node', ['scripts/run-e2e.js'], { cwd: SERVER, env: { ...dbEnv, PORT: E2E_PORT } });
  }
  server.kill();

  // 3. Client build.
  run('Client production build', 'npm', ['run', 'build', '--workspace=client']);

  // 4. AI integration (camera stage skipped: it needs physical hardware).
  const python = path.join(ROOT, 'ai-service', 'venv', isWin ? 'Scripts/python.exe' : 'bin/python');
  if (fs.existsSync(python)) {
    run('AI integration suite', python, ['test_integration.py', '--skip', 'camera'], { cwd: path.join(ROOT, 'ai-service') });
  } else {
    console.log('\n=== AI integration suite ===\nSKIPPED: ai-service/venv not found (see SETUP_INSTRUCTIONS.md).');
  }

  console.log('\n================ Summary ================');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.label} (${r.seconds}s)`);
  const failed = results.filter((r) => !r.ok).length;
  console.log(failed ? `\n${failed} step(s) failed.` : '\nAll steps passed.');
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
