// End-to-end safety chain on a simulated RTSP camera (MediaMTX on :8555).
const { io } = require('E:/Projects/FYP/node_modules/socket.io-client');
const seed = require('E:/Projects/FYP/server/tests/seed-output.json');
const B = seed.baseUrl, P = seed.ids.project1;
const AI = 'http://127.0.0.1:8554';
const t0 = Date.now();
const ts = () => `+${((Date.now() - t0) / 1000).toFixed(1)}s`;
const j = (r) => r.json().catch(() => null);
const login = async (email) => (await j(await fetch(`${B}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: 'password123' }) }))).accessToken;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const eng = await login('engineer1@test.com');
  const client = await login('client1@test.com');
  const cam = await j(await fetch(`${B}/projects/${P}/cameras`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${eng}` }, body: JSON.stringify({ name: 'Sim RTSP Work Area', zone: 'WORK_AREA', rtspUrl: 'rtsp://127.0.0.1:8555/site-cam' }) }));
  console.log(ts(), 'camera registered:', cam.id || JSON.stringify(cam));
  if (!cam.id) process.exit(1);

  const received = [];
  const sock = io('http://localhost:3000', { auth: { token: client }, transports: ['websocket'] });
  sock.on('connect', () => sock.emit('project:join', P));
  sock.on('project:joined', () => console.log(ts(), 'client1 socket joined project room'));
  sock.on('safety:alert', (a) => { received.push(a); console.log(ts(), 'SOCKET safety:alert', a.violationType, a.confidenceScore, 'camera', a.camera?.name, 'worker', a.worker?.name || 'UNIDENTIFIED', 'img', !!a.frameImageUrl); });

  // 1) Nobody watching: does detection run at all?
  await sleep(15000);
  const idle = await j(await fetch(`${AI}/cameras`));
  console.log(ts(), 'AI workers with nobody watching:', JSON.stringify(idle).slice(0, 200));

  // 2) Open the annotated stream like the Live Monitoring page does.
  const ctrl = new AbortController();
  let bytes = 0, firstByteAt = null;
  fetch(`${B}/stream/safety?cameraId=${cam.id}&token=${client}`, { signal: ctrl.signal })
    .then(async (r) => {
      console.log(ts(), 'stream response', r.status, r.headers.get('content-type'));
      for await (const chunk of r.body) { if (!firstByteAt) firstByteAt = ts(); bytes += chunk.length; }
    })
    .catch(() => {});
  await sleep(45000);
  const stats = await j(await fetch(`${AI}/cameras`));
  console.log(ts(), 'first frame at', firstByteAt, 'stream bytes', bytes);
  console.log(ts(), 'AI camera stats:', JSON.stringify(stats).slice(0, 900));
  const latest = await j(await fetch(`${B}/detections/latest?cameraId=${cam.id}`, { headers: { Authorization: `Bearer ${client}` } }));
  console.log(ts(), 'detections/latest:', JSON.stringify(latest).slice(0, 400));
  ctrl.abort();

  // 3) Persisted?
  const list = await j(await fetch(`${B}/projects/${P}/safety-alerts?limit=50`, { headers: { Authorization: `Bearer ${client}` } }));
  const mine = list.alerts.filter((a) => a.cameraId === cam.id);
  console.log(ts(), `DB alerts for this camera: ${mine.length}; socket alerts received: ${received.length}`);
  for (const a of mine) {
    const img = a.frameImageUrl ? (await fetch(a.frameImageUrl)).status : 'none';
    console.log('   ', a.createdAt, a.violationType, a.confidenceScore, a.worker?.name || 'UNIDENTIFIED', 'snapshot HTTP', img, a.frameImageUrl);
  }
  // 4) Analytics picks it up?
  const an = await j(await fetch(`${B}/projects/${P}/analytics`, { headers: { Authorization: `Bearer ${client}` } }));
  console.log(ts(), 'analytics keys:', Object.keys(an || {}).join(','), '| safety part:', JSON.stringify(an?.safety || an?.safetyAlerts || an?.violations || '').slice(0, 300));
  sock.close();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
