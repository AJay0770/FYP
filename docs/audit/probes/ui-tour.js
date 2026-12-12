// UI tour: each role x viewport. Records console errors, failed API calls,
// horizontal overflow, and screenshots. Run against the seeded e2e server.
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');
const seed = require('E:/Projects/FYP/server/tests/seed-output.json');
const OUT = path.join(__dirname, '..', 'ui');
fs.mkdirSync(OUT, { recursive: true });
const APP = 'http://localhost:5173';
const P = seed.ids.project1;
const SECTIONS = ['Overview', 'Live monitoring', 'Attendance', 'Site updates', 'Estimate & budget', 'Budget dashboard', 'Materials', 'Media', 'Chat', 'Reports'];
const ROLES = [['admin', 'admin@test.com'], ['engineer', 'engineer1@test.com'], ['client', 'client1@test.com']];
const VIEWPORTS = [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]];
const rows = [];

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  for (const [role, email] of ROLES) {
    for (const [vp, size] of VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, isMobile: vp === 'phone', hasTouch: vp === 'phone' });
      const page = await ctx.newPage();
      let errors = [], failed = [];
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 160)); });
      page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message.slice(0, 160)));
      page.on('response', (r) => { if (r.url().includes(':3000/api') && r.status() >= 400 && !r.url().includes('/auth/refresh')) failed.push(`${r.status()} ${r.request().method()} ${r.url().replace(/.*\/api/, '')}`.slice(0, 120)); });
      const snap = async (name) => {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await page.screenshot({ path: path.join(OUT, `${role}-${vp}-${name}.png`) });
        rows.push({ role, vp, name, overflow, errors: [...new Set(errors)], failed: [...new Set(failed)] });
        errors = []; failed = [];
      };
      await page.goto(`${APP}/login`);
      await page.fill('input[type=email]', email);
      await page.fill('input[type=password]', 'password123');
      await page.click('button[type=submit]');
      await page.waitForURL('**/app', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2000);
      await snap('dashboard');
      await page.reload(); await page.waitForTimeout(2500);
      rows.push({ role, vp, name: 'reload keeps session', note: page.url().includes('/app') ? 'yes' : `NO -> ${page.url()}` });
      await page.goto(`${APP}/app/projects/${P}`); await page.waitForTimeout(2500);
      for (const s of SECTIONS) {
        let clicked = false;
        for (let attempt = 0; attempt < 2 && !clicked; attempt++) {
          const link = page.locator('nav, aside').getByText(s, { exact: true }).first();
          if (await link.isVisible().catch(() => false)) { await link.click(); clicked = true; break; }
          // phone: open the menu drawer and retry
          const menu = page.locator('button[aria-label*="menu" i], button[aria-label*="navigation" i]').first();
          if (await menu.isVisible().catch(() => false)) { await menu.click(); await page.waitForTimeout(400); }
        }
        if (!clicked) { rows.push({ role, vp, name: s, note: 'nav item not reachable' }); continue; }
        await page.waitForTimeout(2200);
        await snap(s.replace(/[^a-z]+/gi, '_').toLowerCase());
      }
      for (const v of ['/app/team', '/app/billing', '/app/estimation-rules']) {
        await page.goto(APP + v); await page.waitForTimeout(1500);
        const denied = await page.getByText(/not allowed|permission|access|forbidden|only/i).first().isVisible().catch(() => false);
        rows.push({ role, vp, name: v, note: denied ? 'blocked message shown' : 'page rendered' });
      }
      await ctx.close();
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'tour.json'), JSON.stringify(rows, null, 1));
  for (const r of rows) {
    const bits = [];
    if (r.note) bits.push(r.note);
    if (r.overflow > 2) bits.push(`H-OVERFLOW ${r.overflow}px`);
    if (r.errors?.length) bits.push(`console: ${r.errors.join(' || ')}`);
    if (r.failed?.length) bits.push(`api: ${r.failed.join(' ; ')}`);
    console.log(`${r.role.padEnd(8)} ${r.vp.padEnd(7)} ${String(r.name).padEnd(24)} ${bits.join(' | ') || 'ok'}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
