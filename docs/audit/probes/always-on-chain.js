// Always-on safety + entrance attendance on simulated RTSP cameras, with NOBODY
// watching a stream. Needs: API (e2e DB, seeded), storage, safety_stream.py,
// MediaMTX on :8555 publishing rtsp://127.0.0.1:8555/site-cam.
//   node docs/audit/probes/always-on-chain.js
const { io } = require('E:/Projects/FYP/node_modules/socket.io-client');
const seed = require('E:/Projects/FYP/server/tests/seed-output.json');
const B = seed.baseUrl, P = seed.ids.project1, AI = 'http://127.0.0.1:8554';
const t0 = Date.now();
const ts = () => `+${((Date.now() - t0) / 1000).toFixed(0)}s`;
const j = (r) => r.json().catch(() => null);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const login = async (email) => (await j(await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) }))).accessToken;
const WAIT_SECONDS = Number(process.argv[2] || 150);

(async () => {
  const [eng, client] = [await login('engineer1@test.com'), await login('client1@test.com')];
  const add = async (name, zone) => j(await fetch(`${B}/projects/${P}/cameras`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${eng}` }, body: JSON.stringify({ name, zone, rtspUrl: 'rtsp://127.0.0.1:8555/site-cam' }) }));
  const work = await add('Sim Work Area', 'WORK_AREA');
  const gate = await add('Sim Entrance Gate', 'ENTRANCE');
  console.log(ts(), 'cameras registered', work.id, gate.id);

  // Auth on the detection service itself.
  console.log(ts(), 'AI /detections/latest without token ->', (await fetch(`${AI}/detections/latest?cameraId=${work.id}`)).status);
  console.log(ts(), 'AI /health without token ->', (await fetch(`${AI}/health`)).status);

  const got = { staff: [], client: [], visitors: [] };
  const sock = (token, bucket) => {
    const s = io('http://localhost:3000', { auth: { token }, transports: ['websocket'] });
    s.on('connect', () => s.emit('project:join', P));
    s.on('safety:alert', (a) => got[bucket].push(a));
    if (bucket === 'staff') s.on('attendance:unknown-visitor', (v) => got.visitors.push(v));
    return s;
  };
  const sStaff = sock(eng, 'staff');
  const sClient = sock(client, 'client');

  // Nobody opens a stream. The monitor (refresh 60s) must pick the cameras up.
  for (let i = 0; i < WAIT_SECONDS; i += 15) {
    await sleep(15000);
    const health = await j(await fetch(`${AI}/health`));
    console.log(ts(), `monitored=${health.monitoredCameras} active=${health.activeCameras} | alerts staff=${got.staff.length} client=${got.client.length} visitors=${got.visitors.length}`);
  }

  const list = await j(await fetch(`${B}/projects/${P}/safety-alerts?limit=200`, { headers: { Authorization: `Bearer ${eng}` } }));
  const mine = list.alerts.filter((a) => a.cameraId === work.id || a.cameraId === gate.id);
  const byType = mine.reduce((m, a) => ({ ...m, [a.violationType]: (m[a.violationType] || 0) + 1 }), {});
  console.log(ts(), `DB alerts from the sim cameras: ${mine.length}`, JSON.stringify(byType));
  console.log('   client socket alerts carry a worker name?', got.client.some((a) => a.worker || a.workerId) ? 'YES (bug)' : 'no');
  const withImg = mine.find((a) => a.frameImageUrl);
  if (withImg) console.log('   sample snapshot:', withImg.frameImageUrl, '-> HTTP', (await fetch(withImg.frameImageUrl)).status);

  const vis = await j(await fetch(`${B}/projects/${P}/attendance/unknown-visitors`, { headers: { Authorization: `Bearer ${eng}` } }));
  console.log(ts(), `unknown visitors logged: ${vis.total}`);

  // The Node proxy still works with the token it now sends.
  const ctrl = new AbortController(); let bytes = 0;
  fetch(`${B}/stream/safety?cameraId=${work.id}&token=${client}`, { signal: ctrl.signal })
    .then(async (r) => { console.log(ts(), 'proxied stream via Node ->', r.status); for await (const c of r.body) bytes += c.length; }).catch(() => {});
  await sleep(6000); ctrl.abort();
  console.log(ts(), `proxied stream bytes in 6s: ${bytes}`);
  sStaff.close(); sClient.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
