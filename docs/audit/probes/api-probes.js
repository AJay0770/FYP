// Phase 1 audit probes. Run against the e2e database ONLY (it reseeds/mutates).
// Each probe prints: id | expected | actual | VERDICT
const path = require('path');
const SERVER = 'E:/Projects/FYP/server';
const seed = require(path.join(SERVER, 'tests/seed-output.json'));
const B = seed.baseUrl;
const PW = 'password123';
const ids = seed.ids;
const results = [];

async function call(method, url, { token, body, cookie, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = `Bearer ${token}`;
  if (cookie) h.Cookie = cookie;
  const res = await fetch(B + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  const text = await res.text();
  try { json = JSON.parse(text); } catch { json = text.slice(0, 120); }
  return { status: res.status, json, setCookie: res.headers.get('set-cookie') };
}
async function login(email, password = PW) {
  const r = await call('POST', '/auth/login', { body: { email, password } });
  const cookie = r.setCookie ? r.setCookie.split(';')[0] : null;
  return { ...r, token: r.json?.accessToken, cookie };
}
function record(id, expected, actual, pass, note = '') {
  results.push({ id, expected, actual, verdict: pass ? 'OK' : 'BUG', note });
}

(async () => {
  const admin = (await login('admin@test.com')).token;
  const client1 = (await login('client1@test.com')).token;

  // P1: logout must revoke the access token, not just the refresh cookie.
  const e1 = await login('engineer1@test.com');
  record('P1a cookie attrs', 'SameSite set (needed cross-site in prod)', e1.setCookie, /samesite/i.test(e1.setCookie || ''));
  await call('POST', '/auth/logout', { cookie: e1.cookie });
  const meAfter = await call('GET', '/auth/me', { token: e1.token });
  record('P1 logout revokes access token', 401, meAfter.status, meAfter.status === 401);
  const refreshAfter = await call('POST', '/auth/refresh', { cookie: e1.cookie });
  record('P1b refresh after logout', 401, refreshAfter.status, refreshAfter.status === 401);

  // P2: deactivating a user must cut off their live session.
  const d = await login('deactivate@test.com');
  const deact = await call('PATCH', `/admin/users/${ids.deactivatable}`, { token: admin, body: { isActive: false } });
  const projAfter = await call('GET', '/projects', { token: d.token });
  record('P2 deactivated user token', 401, `${projAfter.status} (patch ${deact.status})`, projAfter.status === 401 || projAfter.status === 403);
  await call('PATCH', `/admin/users/${ids.deactivatable}`, { token: admin, body: { isActive: true } });

  // P3: login must not reveal account existence/type without the password.
  const g = await call('POST', '/auth/login', { body: { email: 'googleonly@test.com', password: 'wrong-guess-1' } });
  const inv = await call('POST', '/auth/login', { body: { email: 'invited@test.com', password: 'wrong-guess-1' } });
  const none = await call('POST', '/auth/login', { body: { email: 'nobody-here@test.com', password: 'wrong-guess-1' } });
  record('P3 login enumeration (google acct, wrong pw)', `same as unknown email (${none.status})`, `${g.status} ${g.json?.code || ''}`, g.status === none.status);
  record('P3b login enumeration (invited acct, wrong pw)', `same as unknown email (${none.status})`, `${inv.status} ${inv.json?.code || ''}`, inv.status === none.status);

  // P4: password recovery + change password.
  for (const [p, b] of [['/auth/forgot-password', { email: 'client1@test.com' }], ['/auth/reset-password', { token: 'x', password: 'Abcdefg1' }], ['/auth/change-password', { currentPassword: PW, newPassword: 'Abcdefg12' }]]) {
    const r = await call('POST', p, { token: client1, body: b });
    record(`P4 ${p} exists`, 'not 404', r.status, r.status !== 404);
  }

  // P5: register role policy + validation.
  const stamp = Date.now();
  const reg = await call('POST', '/auth/register', { body: { name: 'Probe', email: `probe${stamp}@test.com`, password: 'Abcdefg1', role: 'ADMIN' } });
  record('P5 register ignores role=ADMIN', 'CLIENT', `${reg.status} ${reg.json?.role}`, reg.json?.role === 'CLIENT');
  const regMis = await call('POST', '/auth/register', { body: { name: 'Probe', email: `probe${stamp}b@test.com`, password: 'Abcdefg1', confirmPassword: 'Different1' } });
  record('P5b server checks confirmPassword', 400, regMis.status, regMis.status === 400);
  const regDup = await call('POST', '/auth/register', { body: { name: 'Probe', email: 'client1@test.com', password: 'Abcdefg1' } });
  record('P5c duplicate email', 409, regDup.status, regDup.status === 409);
  const regWeak = await call('POST', '/auth/register', { body: { name: 'Probe', email: `w${stamp}@test.com`, password: 'abcdefgh' } });
  record('P5d weak password (no digit)', 400, regWeak.status, regWeak.status === 400);
  const unv = await call('POST', '/auth/login', { body: { email: 'unverified@test.com', password: PW } });
  record('P5e unverified cannot log in', '403 EMAIL_NOT_VERIFIED', `${unv.status} ${unv.json?.code}`, unv.status === 403);

  // P6: unidentified-violation dedup. Two different unidentified people on the
  // same camera within the cooldown must BOTH be saved.
  const tiny = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64').toString('base64');
  const before = await call('GET', `/projects/${ids.project1}/safety-alerts?limit=1`, { token: admin });
  const hdr = { 'X-Internal-Token': seed.internalToken };
  const a1 = await call('POST', '/internal/safety-alert', { headers: hdr, body: { cameraId: ids.cameraWorkArea, violationType: 'NO_HELMET', confidence: 0.81, frameImageBase64: tiny } });
  const a2 = await call('POST', '/internal/safety-alert', { headers: hdr, body: { cameraId: ids.cameraWorkArea, violationType: 'NO_HELMET', confidence: 0.77, frameImageBase64: tiny } });
  const after = await call('GET', `/projects/${ids.project1}/safety-alerts?limit=1`, { token: admin });
  record('P6 2nd unidentified person same camera saved', 'both 201, +2 rows', `${a1.status}/${a2.status}, +${after.json.total - before.json.total} rows`, a2.status === 201);
  record('P6b alert snapshot stored', 'frameImageUrl set', a1.json?.frameImageUrl ? 'set' : 'empty', !!a1.json?.frameImageUrl);
  if (a1.json?.frameImageUrl) {
    const anon = await fetch(a1.json.frameImageUrl);
    record('P6c snapshot readable without auth', 'should require auth (biometric/PII)', anon.status, anon.status !== 200, 'public bucket read');
  }
  const aw = await call('POST', '/internal/safety-alert', { headers: hdr, body: { cameraId: ids.cameraWorkArea, workerId: ids.worker1, violationType: 'NO_HELMET', confidence: 0.9 } });
  record('P6d identified alert saved with workerId', 201, `${aw.status} worker=${aw.json?.worker?.name}`, aw.status === 201 && !!aw.json?.worker);
  const vest = await call('POST', '/internal/safety-alert', { headers: hdr, body: { cameraId: ids.cameraWorkArea, violationType: 'NO_VEST', confidence: 0.9 } });
  record('P6e NO_VEST accepted by API', 201, vest.status, vest.status === 201, 'API accepts; detector never produces it');

  // P7: per-worker violation history + alert assignment/ack.
  const wh = await call('GET', `/projects/${ids.project1}/workers/${ids.worker1}`, { token: admin });
  record('P7 worker detail/history endpoint', 200, wh.status, wh.status === 200);
  const fil = await call('GET', `/projects/${ids.project1}/safety-alerts?workerId=${ids.worker1}`, { token: admin });
  const onlyW = (fil.json.alerts || []).every((x) => x.workerId === ids.worker1);
  record('P7b alerts filter by worker', 'only worker1 alerts', onlyW ? 'filtered' : 'filter ignored', onlyW);
  const assign = await call('PATCH', `/projects/${ids.project1}/safety-alerts/${a1.json?.id}`, { token: admin, body: { workerId: ids.worker1 } });
  record('P7c assign unidentified alert to worker', 200, assign.status, assign.status === 200);

  // P8: role boundaries spot checks.
  const cCam = await call('POST', `/projects/${ids.project1}/cameras`, { token: client1, body: { name: 'x', zone: 'ENTRANCE', rtspUrl: 'rtsp://10.0.0.1/s' } });
  record('P8 client cannot add camera', 403, cCam.status, cCam.status === 403);
  const cClip = await call('POST', `/cameras/${ids.cameraEntrance}/record-clip`, { token: client1, body: { durationSeconds: 5 } });
  record('P8b client record clip', 'policy decision', cClip.status, true, JSON.stringify(cClip.json).slice(0, 90));
  const cWorkers = await call('GET', `/projects/${ids.project1}/workers`, { token: client1 });
  record('P8c client lists workers', 'policy decision', cWorkers.status, true);
  const cRep = await call('POST', `/projects/${ids.project1}/reports/generate-now`, { token: client1, body: { type: 'DAILY' } });
  record('P8d client cannot generate report', 403, cRep.status, cRep.status === 403);
  const noTok = await call('POST', '/internal/safety-alert', { body: { cameraId: ids.cameraWorkArea, violationType: 'NO_HELMET', confidence: 0.5 } });
  record('P8e internal route without token', 401, noTok.status, noTok.status === 401);

  // P9: report generation produces a PDF in storage.
  const rep = await call('POST', `/projects/${ids.project1}/reports/generate-now`, { token: admin, body: { type: 'DAILY' } });
  record('P9 generate DAILY report', '201 + pdfUrl', `${rep.status} ${rep.json?.pdfUrl ? 'pdf' : JSON.stringify(rep.json).slice(0, 80)}`, rep.status < 300 && !!(rep.json?.pdfUrl || rep.json?.report?.pdfUrl));

  // P10 (last): login rate limiting. Locks this IP's /login for 15 min.
  let firstLimited = null;
  for (let i = 1; i <= 105; i++) {
    const r = await call('POST', '/auth/login', { body: { email: 'client2@test.com', password: 'wrong-' + i } });
    if (r.status === 429) { firstLimited = i; break; }
  }
  record('P10 login rate limited', '429 within ~10 tries per account', firstLimited ? `429 at attempt ${firstLimited} (+ earlier logins)` : 'never', firstLimited !== null && firstLimited <= 20, 'limit is per-IP only, 100/15min');

  for (const r of results) console.log([r.verdict.padEnd(3), r.id.padEnd(46), String(r.expected).padEnd(36), String(r.actual).padEnd(34), r.note].join(' | '));
  console.log(`\n${results.filter((r) => r.verdict === 'BUG').length} BUG / ${results.length}`);
})().catch((e) => { console.error(e); process.exit(1); });
