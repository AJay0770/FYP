// Phase 4.1: a violation by an ENROLLED person is saved against that worker.
// Enrols one person from 6 photos (via the real API -> AI /enroll), checks
// the multi-face and duplicate-face refusals, then registers an RTSP camera
// showing other photos of the same person bare-headed, and waits for the
// always-on monitor to raise the alert.
//   node docs/audit/probes/attribution-chain.js <enrolDir> <groupPhoto> <rtspUrl>
const fs = require('fs');
const path = require('path');
const seed = require('E:/Projects/FYP/server/tests/seed-output.json');
const B = seed.baseUrl, P = seed.ids.project1;
const [enrolDir, groupPhoto, rtspUrl] = process.argv.slice(2);
const j = (r) => r.json().catch(() => null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const b64 = (f) => fs.readFileSync(f).toString('base64');

(async () => {
  const eng = (await j(await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'engineer1@test.com', password: 'password123' }) }))).accessToken;
  const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${eng}` };
  const enrol = (name, employeeId, photos) => fetch(`${B}/projects/${P}/workers/enroll`, { method: 'POST', headers: H, body: JSON.stringify({ name, employeeId, photos }) }).then(async (r) => ({ status: r.status, body: await j(r) }));

  const group = await enrol('Group Photo', `GRP-${Date.now() % 100000}`, [b64(groupPhoto)]);
  console.log('enrol a group photo (several faces) ->', group.status, group.body?.error);

  const photos = fs.readdirSync(enrolDir).filter((f) => f.endsWith('.jpg')).map((f) => b64(path.join(enrolDir, f)));
  const id = `ATT-${Date.now() % 100000}`;
  const ok = await enrol('Attribution Test Worker', id, photos);
  console.log(`enrol ${photos.length} photos ->`, ok.status, ok.body?.id ? `worker ${ok.body.id}` : JSON.stringify(ok.body));
  const dup = await enrol('Same Face Other Name', `${id}-B`, photos.slice(0, 3));
  console.log('enrol the same face under another ID ->', dup.status, dup.body?.code || '', dup.body?.error || '');
  if (!ok.body?.id) process.exit(1);

  const cam = await j(await fetch(`${B}/projects/${P}/cameras`, { method: 'POST', headers: H, body: JSON.stringify({ name: 'Face Cam', zone: 'WORK_AREA', rtspUrl }) }));
  console.log('camera registered', cam.id);
  for (let waited = 0; waited <= 150; waited += 15) {
    await sleep(15000);
    const list = await j(await fetch(`${B}/projects/${P}/safety-alerts?cameraId=${cam.id}&limit=20`, { headers: H }));
    const named = list.alerts.filter((a) => a.workerId === ok.body.id);
    console.log(`+${waited + 15}s alerts on Face Cam: ${list.total} (attributed to the enrolled worker: ${named.length})`);
    if (named.length) {
      const hist = await j(await fetch(`${B}/projects/${P}/workers/${ok.body.id}`, { headers: H }));
      console.log('   worker history shows', hist.safety.totalViolations, 'violation(s):', hist.safety.alerts.map((a) => a.violationType).join(', '));
      process.exit(0);
    }
  }
  console.log('no attributed alert within the time limit');
  process.exit(2);
})().catch((e) => { console.error(e); process.exit(1); });
