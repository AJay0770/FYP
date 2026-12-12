/**
 * Generates tests/e2e.postman_collection.json.
 *
 * Generated rather than hand-written so the ~150 tests stay consistent with the
 * fixed IDs in seed-comprehensive.js — hand-maintaining that many requests is
 * where collections drift out of sync with the API.
 *
 *   node scripts/build-postman-collection.js
 */
const fs = require('fs');
const path = require('path');

const V = (name) => `{{${name}}}`;

let counter = 0;

/**
 * @param name   human-readable test name
 * @param method HTTP verb
 * @param url    path after {{baseUrl}}
 * @param opts   { auth, body, headers, expect, extra }
 */
function test(name, method, url, opts = {}) {
  counter++;
  const { auth, body, headers = {}, expect, extra = [], clearCookies = false } = opts;

  const requestHeaders = Object.entries(headers).map(([key, value]) => ({ key, value }));
  if (auth) requestHeaders.push({ key: 'Authorization', value: `Bearer ${V(auth)}` });
  if (body) requestHeaders.push({ key: 'Content-Type', value: 'application/json' });

  const assertions = [
    `pm.test("${name.replace(/"/g, "'")} -> ${expect}", function () {`,
    // A list means any of these is correct (e.g. created, or suppressed by a cooldown).
    Array.isArray(expect) ? `  pm.expect(${JSON.stringify(expect)}).to.include(pm.response.code);` : `  pm.response.to.have.status(${expect});`,
    '});',
    ...extra,
  ];

  const events = [];

  // The runner shares one cookie jar across the whole collection, so a login
  // earlier in the run leaves a valid refreshToken behind. Any test that claims
  // to exercise the "no cookie" path has to clear it first, or it silently
  // asserts the opposite of what its name says.
  if (clearCookies) {
    events.push({
      listen: 'prerequest',
      script: {
        type: 'text/javascript',
        exec: [
          'const jar = pm.cookies.jar();',
          'jar.clear(pm.request.url, function () {});',
        ],
      },
    });
  }

  events.push({ listen: 'test', script: { type: 'text/javascript', exec: assertions } });

  return {
    name: `${String(counter).padStart(3, '0')}. ${name}`,
    event: events,
    request: {
      method,
      header: requestHeaders,
      url: `${V('baseUrl')}${url}`,
      ...(body ? { body: { mode: 'raw', raw: JSON.stringify(body) } } : {}),
    },
  };
}

const NO_LEAK = [
  'pm.test("does not leak passwordHash", function () {',
  '  pm.expect(pm.response.text()).to.not.include("passwordHash");',
  '});',
];

// Roles and the outcome each should get on a project1-scoped read.
const READ_SCOPE = [
  ['adminToken', 200, 'ADMIN'],
  ['engineer1Token', 200, 'assigned ENGINEER'],
  ['client1Token', 200, 'owner CLIENT'],
  ['engineer2Token', 404, 'unassigned ENGINEER'],
  ['client2Token', 404, 'other CLIENT'],
];

const folders = [];

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
folders.push({
  name: '01 Auth',
  item: [
    // Must run before any login in this folder: the runner shares one cookie jar,
    // so a prior login would leave a valid refreshToken and this would pass for
    // the wrong reason. Ordering is the reliable fix — jar.clear() is async and
    // newman does not await it.
    test('Refresh without cookie', 'POST', '/auth/refresh', { expect: 401 }),
    // role: ADMIN in the body must be ignored - self sign-up is always CLIENT,
    // and no tokens are issued until the email is verified.
    test('Register new user (role in body ignored)', 'POST', '/auth/register',
      { body: { name: 'Postman User', email: 'postman-{{$timestamp}}@test.com', password: 'Riverside2026', role: 'ADMIN' }, expect: 201,
        extra: [...NO_LEAK, 'pm.test("created as CLIENT, no tokens issued", function () { const b = pm.response.json(); pm.expect(b.role).to.equal("CLIENT"); pm.expect(b).to.not.have.property("accessToken"); pm.expect(pm.response.text()).to.not.include("emailVerifyTokenHash"); });'] }),
    test('Register password too short', 'POST', '/auth/register', { body: { name: 'N', email: 'short-{{$timestamp}}@test.com', password: 'abc1' }, expect: 400 }),
    test('Register password without a number', 'POST', '/auth/register', { body: { name: 'N', email: 'nonum-{{$timestamp}}@test.com', password: 'nonumbershere' }, expect: 400 }),
    test('Register password without a letter', 'POST', '/auth/register', { body: { name: 'N', email: 'noletter-{{$timestamp}}@test.com', password: '1234567890' }, expect: 400 }),
    test('Register missing fields', 'POST', '/auth/register', { body: { email: 'x@y.com' }, expect: 400 }),
    test('Register duplicate email', 'POST', '/auth/register',
      { body: { name: 'Dup', email: 'admin@test.com', password: 'Riverside2026' }, expect: 409 }),
    test('Login valid', 'POST', '/auth/login',
      { body: { email: 'admin@test.com', password: 'password123' }, expect: 200,
        extra: ['pm.collectionVariables.set("liveToken", pm.response.json().accessToken);',
                'pm.test("returns accessToken", function () { pm.expect(pm.response.json()).to.have.property("accessToken"); });'] }),
    test('Login wrong password', 'POST', '/auth/login', { body: { email: 'admin@test.com', password: 'nope' }, expect: 401 }),
    test('Login unknown email', 'POST', '/auth/login', { body: { email: 'nobody@test.com', password: 'password123' }, expect: 401 }),
    test('Login missing fields', 'POST', '/auth/login', { body: { email: 'admin@test.com' }, expect: 400 }),
    test('Me with valid token', 'GET', '/auth/me', { auth: 'adminToken', expect: 200, extra: NO_LEAK }),
    test('Me without token', 'GET', '/auth/me', { expect: 401 }),
    test('Me with expired token', 'GET', '/auth/me', { auth: 'expiredToken', expect: 401 }),
    test('Me with malformed token', 'GET', '/auth/me', { headers: { Authorization: 'Bearer not.a.jwt' }, expect: 401 }),
    test('Logout', 'POST', '/auth/logout', { expect: 200 }),
    // After logout the refresh token is revoked server-side (tokenVersion bump),
    // so replaying the now-stale cookie must fail even though the cookie jar
    // still holds it.
    test('Refresh with revoked cookie after logout', 'POST', '/auth/refresh', { expect: 401 }),
  ],
});

// ---------------------------------------------------------------------------
// Auth: email verification, Google, invitations, deactivation, admin users
// ---------------------------------------------------------------------------
// Raw one-time tokens for seeded accounts - TEST FIXTURES mirrored from
// seed-comprehensive.js (only their hashes are in the database).
const E2E_TOKENS = {
  verifyValid: 'e2e-verify-token-valid',
  verifyExpired: 'e2e-verify-token-expired',
  inviteValid: 'e2e-invite-token-valid',
  inviteExpired: 'e2e-invite-token-expired',
  resetValid: 'e2e-reset-token-valid',
  resetExpired: 'e2e-reset-token-expired',
};
const codeIs = (code) => `pm.test("code is ${code}", function () { pm.expect(pm.response.json().code).to.equal("${code}"); });`;

folders.push({
  name: '01b Auth: verification, Google, invites, admin users',
  item: [
    // Email verification
    test('Login before verifying email', 'POST', '/auth/login', { body: { email: 'unverified@test.com', password: 'password123' }, expect: 403, extra: [codeIs('EMAIL_NOT_VERIFIED')] }),
    test('Unverified login with wrong password reveals nothing', 'POST', '/auth/login', { body: { email: 'unverified@test.com', password: 'wrongpass1' }, expect: 401 }),
    test('Verify email with unknown token', 'POST', '/auth/verify-email', { body: { token: 'not-a-real-token' }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
    test('Verify email missing token', 'POST', '/auth/verify-email', { body: {}, expect: 400 }),
    test('Verify email with expired token', 'POST', '/auth/verify-email', { body: { token: E2E_TOKENS.verifyExpired }, expect: 400, extra: [codeIs('TOKEN_EXPIRED')] }),
    test('Verify email with valid token', 'POST', '/auth/verify-email', { body: { token: E2E_TOKENS.verifyValid }, expect: 200 }),
    test('Verification link is single-use', 'POST', '/auth/verify-email', { body: { token: E2E_TOKENS.verifyValid }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
    test('Login after verifying email', 'POST', '/auth/login', { body: { email: 'unverified@test.com', password: 'password123' }, expect: 200, extra: NO_LEAK }),
    // Resend: identical answer for unknown and known addresses; per-address limit.
    test('Resend verification unknown email', 'POST', '/auth/resend-verification', { body: { email: 'nobody-{{$timestamp}}@test.com' }, expect: 200,
      extra: ['pm.collectionVariables.set("resendGeneric", pm.response.json().message);'] }),
    test('Resend verification known email (same answer)', 'POST', '/auth/resend-verification', { body: { email: 'expiredverify@test.com' }, expect: 200,
      extra: ['pm.test("does not reveal whether the email exists", function () { pm.expect(pm.response.json().message).to.equal(pm.collectionVariables.get("resendGeneric")); });'] }),
    test('Resend verification again within a minute', 'POST', '/auth/resend-verification', { body: { email: 'expiredverify@test.com' }, expect: 429 }),
    test('Resend verification missing email', 'POST', '/auth/resend-verification', { body: {}, expect: 400 }),
    // Google. Real ID tokens can't be minted here; these cover validation and
    // the "not configured" path (503 when GOOGLE_CLIENT_ID is unset).
    test('Google sign-in without credential', 'POST', '/auth/google', { body: {}, expect: [400, 503] }),
    test('Google sign-in with forged credential', 'POST', '/auth/google', { body: { credential: 'eyJhbGciOiJSUzI1NiJ9.e30.forged' }, expect: [401, 503] }),
    // Answers exactly like a wrong password, so the account type isn't revealed.
    test('Password login on Google-only account', 'POST', '/auth/login', { body: { email: 'googleonly@test.com', password: 'password123' }, expect: 401,
      extra: ['pm.test("generic message, no code", function () { const b = pm.response.json(); pm.expect(b.error).to.equal("Invalid email or password"); pm.expect(b.code).to.equal(undefined); });'] }),
    // Admin user management (/api/admin/users): ADMIN only.
    test('Admin list users as ADMIN', 'GET', '/admin/users', { auth: 'adminToken', expect: 200,
      extra: [...NO_LEAK, 'pm.test("no token hashes", function () { const t = pm.response.text(); pm.expect(t).to.not.include("inviteTokenHash"); pm.expect(t).to.not.include("emailVerifyTokenHash"); pm.expect(t).to.not.include("tokenVersion"); });'] }),
    test('Admin list users filtered by role', 'GET', '/admin/users?role=ENGINEER', { auth: 'adminToken', expect: 200,
      extra: ['pm.test("only engineers", function () { pm.response.json().forEach(function (u) { pm.expect(u.role).to.equal("ENGINEER"); }); });'] }),
    test('Admin list users bad role filter', 'GET', '/admin/users?role=OWNER', { auth: 'adminToken', expect: 400 }),
    test('Admin list users as ENGINEER', 'GET', '/admin/users', { auth: 'engineer1Token', expect: 403 }),
    test('Admin list users as CLIENT', 'GET', '/admin/users', { auth: 'client1Token', expect: 403 }),
    test('Admin list users unauthenticated', 'GET', '/admin/users', { expect: 401 }),
    test('Admin create engineer (invite)', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'Invited Via API', email: 'invite.{{$timestamp}}@example.com', role: 'ENGINEER', password: 'ShouldBeIgnored1' }, expect: 201,
      extra: [...NO_LEAK, 'pm.test("engineer, verified, invite pending, no password or token returned", function () { const b = pm.response.json(); pm.expect(b.user.role).to.equal("ENGINEER"); pm.expect(b.user.emailVerified).to.equal(true); pm.expect(b.user.invitePending).to.equal(true); pm.expect(pm.response.text()).to.not.include("ShouldBeIgnored1"); pm.expect(pm.response.text()).to.not.include("inviteTokenHash"); });',
        'pm.collectionVariables.set("invitedViaApi", pm.response.json().user.id);'] }),
    test('Admin create CLIENT via admin endpoint (not allowed)', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'X', email: 'xclient.{{$timestamp}}@example.com', role: 'CLIENT' }, expect: 400 }),
    test('Admin create ADMIN via admin endpoint (not allowed)', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'X', email: 'xadmin.{{$timestamp}}@example.com', role: 'ADMIN' }, expect: 400 }),
    test('Admin create engineer duplicate email', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'X', email: 'engineer1@test.com', role: 'ENGINEER' }, expect: 409 }),
    test('Admin create engineer bad email', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'X', email: 'not-an-email', role: 'ENGINEER' }, expect: 400 }),
    test('Admin create engineer as ENGINEER', 'POST', '/admin/users', { auth: 'engineer1Token', body: { name: 'X', email: 'x.{{$timestamp}}@example.com', role: 'ENGINEER' }, expect: 403 }),
    test('Admin create engineer as CLIENT', 'POST', '/admin/users', { auth: 'client1Token', body: { name: 'X', email: 'x.{{$timestamp}}@example.com', role: 'ENGINEER' }, expect: 403 }),
    test('Admin resend invite', 'POST', '/admin/users/{{invitedViaApi}}/resend-invite', { auth: 'adminToken', expect: 200 }),
    test('Admin resend invite to active account', 'POST', `/admin/users/${V('engineer1')}/resend-invite`, { auth: 'adminToken', expect: 400 }),
    // Accepting an invitation
    test('Login as invited engineer before setting password', 'POST', '/auth/login', { body: { email: 'invited@test.com', password: 'anything1' }, expect: 401,
      extra: ['pm.test("generic message, no code", function () { pm.expect(pm.response.json().code).to.equal(undefined); });'] }),
    test('Accept invite with mismatched passwords', 'POST', '/auth/accept-invite', { body: { token: E2E_TOKENS.inviteValid, password: 'NewPassword1', confirmPassword: 'NewPassword2' }, expect: 400 }),
    test('Accept invite with weak password', 'POST', '/auth/accept-invite', { body: { token: E2E_TOKENS.inviteValid, password: 'short', confirmPassword: 'short' }, expect: 400 }),
    test('Accept invite with unknown token', 'POST', '/auth/accept-invite', { body: { token: 'nope', password: 'NewPassword1', confirmPassword: 'NewPassword1' }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
    test('Accept invite with expired token', 'POST', '/auth/accept-invite', { body: { token: E2E_TOKENS.inviteExpired, password: 'NewPassword1', confirmPassword: 'NewPassword1' }, expect: 400, extra: [codeIs('TOKEN_EXPIRED')] }),
    test('Accept invite', 'POST', '/auth/accept-invite', { body: { token: E2E_TOKENS.inviteValid, password: 'NewPassword1', confirmPassword: 'NewPassword1' }, expect: 200 }),
    test('Invite link is single-use', 'POST', '/auth/accept-invite', { body: { token: E2E_TOKENS.inviteValid, password: 'OtherPassword1', confirmPassword: 'OtherPassword1' }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
    test('Login as engineer after accepting invite', 'POST', '/auth/login', { body: { email: 'invited@test.com', password: 'NewPassword1' }, expect: 200,
      extra: ['pm.test("is an ENGINEER", function () { pm.expect(pm.response.json().user.role).to.equal("ENGINEER"); });'] }),
    // Deactivation. Logging in first leaves this user's refresh cookie in the
    // jar, so the refresh test below proves the cookie dies on deactivation.
    test('Admin cannot deactivate themselves', 'PATCH', `/admin/users/${V('admin')}`, { auth: 'adminToken', body: { isActive: false }, expect: 400 }),
    test('Admin cannot demote themselves', 'PATCH', `/admin/users/${V('admin')}`, { auth: 'adminToken', body: { role: 'ENGINEER' }, expect: 400 }),
    test('Deactivate as ENGINEER', 'PATCH', `/admin/users/${V('deactivatable')}`, { auth: 'engineer1Token', body: { isActive: false }, expect: 403 }),
    test('Deactivate invalid body', 'PATCH', `/admin/users/${V('deactivatable')}`, { auth: 'adminToken', body: { isActive: 'no' }, expect: 400 }),
    test('Deactivate unknown user', 'PATCH', '/admin/users/00000000-0000-4000-8000-999999999999', { auth: 'adminToken', body: { isActive: false }, expect: 404 }),
    test('Login as user to be deactivated', 'POST', '/auth/login', { body: { email: 'deactivate@test.com', password: 'password123' }, expect: 200 }),
    test('Deactivate user as ADMIN', 'PATCH', `/admin/users/${V('deactivatable')}`, { auth: 'adminToken', body: { isActive: false }, expect: 200,
      extra: [...NO_LEAK, 'pm.test("now inactive", function () { pm.expect(pm.response.json().isActive).to.equal(false); });'] }),
    test('Deactivated user cannot refresh', 'POST', '/auth/refresh', { expect: [401, 403] }),
    test('Deactivated user cannot log in', 'POST', '/auth/login', { body: { email: 'deactivate@test.com', password: 'password123' }, expect: 403, extra: [codeIs('ACCOUNT_DISABLED')] }),
    test('Reactivate user as ADMIN', 'PATCH', `/admin/users/${V('deactivatable')}`, { auth: 'adminToken', body: { isActive: true }, expect: 200 }),
    test('Reactivated user can log in', 'POST', '/auth/login', { body: { email: 'deactivate@test.com', password: 'password123' }, expect: 200 }),
  ],
});

// ---------------------------------------------------------------------------
// Projects
// ---------------------------------------------------------------------------
const projectItems = [
  test('List projects as ADMIN', 'GET', '/projects', { auth: 'adminToken', expect: 200, extra: NO_LEAK }),
  test('List projects as ENGINEER (scoped)', 'GET', '/projects', { auth: 'engineer1Token', expect: 200 }),
  test('List projects as CLIENT (scoped)', 'GET', '/projects', { auth: 'client1Token', expect: 200 }),
  test('List projects unauthenticated', 'GET', '/projects', { expect: 401 }),
];
READ_SCOPE.forEach(([tok, code, label]) => {
  projectItems.push(test(`Get project1 as ${label}`, 'GET', `/projects/${V('project1')}`, { auth: tok, expect: code, extra: code === 200 ? NO_LEAK : [] }));
});
projectItems.push(
  test('Get nonexistent project', 'GET', '/projects/00000000-0000-4000-8000-999999999999', { auth: 'adminToken', expect: 404 }),
  // Engineer project creation. engineer1 is assigned to project1, whose client is client1.
  test('Project quota as ENGINEER', 'GET', '/projects/quota', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("reports usage", function () { const q = pm.response.json(); pm.expect(q.current).to.be.a("number"); pm.expect(q.allowed).to.be.a("boolean"); });'] }),
  test('Project quota as CLIENT', 'GET', '/projects/quota', { auth: 'client1Token', expect: 403 }),
  test('List clients as ENGINEER (own projects only)', 'GET', '/users/clients', { auth: 'engineer1Token', expect: 200,
    extra: [...NO_LEAK, `pm.test("only clients of engineer1's projects", function () { const ids = pm.response.json().map(function (c) { return c.id; }); pm.expect(ids).to.include(pm.variables.get("client1")); pm.expect(ids).to.not.include(pm.variables.get("client2")); });`] }),
  test('List clients as ADMIN', 'GET', '/users/clients', { auth: 'adminToken', expect: 200, extra: NO_LEAK }),
  test('List clients as CLIENT', 'GET', '/users/clients', { auth: 'client1Token', expect: 403 }),
  test('List clients unauthenticated', 'GET', '/users/clients', { expect: 401 }),
  test('Create project as ENGINEER (existing client, 2 cameras)', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'Engineer Project', address: '12 Canal Road, Lahore', startDate: '2026-10-01', expectedCompletionDate: '2027-06-30',
      clientId: V('client1'), cameras: [{ name: 'North Side' }, { name: 'West Side', zone: 'ENTRANCE' }] },
    expect: 201,
    extra: [...NO_LEAK, 'pm.test("cameras created on the webcam, engineer assigned, no GPS needed", function () { const p = pm.response.json(); pm.expect(p.cameras.length).to.equal(2); pm.expect(p.cameras[0].rtspUrl).to.equal("0"); pm.expect(p.engineers.map(function (e) { return e.engineerId; })).to.include(pm.variables.get("engineer1")); pm.expect(p.gpsLat).to.equal(null); });',
      'pm.test("created without a budget; estimation not started", function () { const p = pm.response.json(); pm.expect(p.clientBudget).to.equal(null); pm.expect(p.estimationStatus).to.equal("NOT_STARTED"); pm.expect(p).to.not.have.property("budgetEstimate"); });',
      'pm.environment.set("engineerProject", pm.response.json().id);'] }),
  test('Create project as ADMIN with a new engineer', 'POST', '/projects', { auth: 'adminToken',
    body: { name: 'Admin Project', address: 'Main Boulevard, Gulberg', startDate: '2026-10-01', expectedCompletionDate: '2027-02-28',
      clientId: V('client1'), engineerIds: [V('engineer2')], newEngineer: { name: 'Site Engineer', email: 'site.{{$timestamp}}@example.com', password: 'Engineer#2026', role: 'ADMIN' } },
    expect: 201,
    extra: [...NO_LEAK, 'pm.test("new engineer created as ENGINEER and assigned with the existing one", function () { const p = pm.response.json(); pm.expect(p.engineers.length).to.equal(2); const emails = p.engineers.map(function (e) { return e.engineer.email; }); pm.expect(emails.join(",")).to.include("site."); pm.expect(pm.response.text()).to.not.include("Engineer#2026"); });',
      'pm.environment.set("adminProject", pm.response.json().id);'] }),
  test('Create project new engineer as ENGINEER (admin only)', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client1'), newEngineer: { name: 'N', email: 'neweng.{{$timestamp}}@example.com', password: 'LongEnough1' } }, expect: 403 }),
  test('Create project new engineer duplicate email', 'POST', '/projects', { auth: 'adminToken',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client1'), newEngineer: { name: 'N', email: 'engineer1@test.com', password: 'LongEnough1' } }, expect: 409 }),
  test('Create project new engineer weak password', 'POST', '/projects', { auth: 'adminToken',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client1'), newEngineer: { name: 'N', email: 'weakeng.{{$timestamp}}@example.com', password: 'short' } }, expect: 400 }),
  test('Create project new client and engineer with one email', 'POST', '/projects', { auth: 'adminToken',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', newClient: { name: 'C', email: 'same.{{$timestamp}}@example.com', password: 'LongEnough1' }, newEngineer: { name: 'E', email: 'same.{{$timestamp}}@example.com', password: 'LongEnough1' } }, expect: 400 }),
  test("Create project as ENGINEER with another engineer's client", 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client2') }, expect: 403 }),
  test('Create project as ENGINEER with new client', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'New Client Project', address: 'Plot 7, DHA', startDate: '2026-10-01', expectedCompletionDate: '2027-03-31',
      newClient: { name: 'Fresh Client', email: 'fresh.{{$timestamp}}@example.com', password: 'Client#2026', role: 'ADMIN' } },
    expect: 201,
    extra: [...NO_LEAK, 'pm.test("new client is always a CLIENT and the password is not echoed", function () { pm.expect(pm.response.json().client.role).to.equal("CLIENT"); pm.expect(pm.response.text()).to.not.include("Client#2026"); });'] }),
  test('Create project new client weak password', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', newClient: { name: 'N', email: 'weak.{{$timestamp}}@example.com', password: 'short' } }, expect: 400 }),
  test('Create project new client password without a number', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', newClient: { name: 'N', email: 'nonum.{{$timestamp}}@example.com', password: 'nonumbershere' } }, expect: 400 }),
  test('Create project new client duplicate email', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', newClient: { name: 'N', email: 'client1@test.com', password: 'LongEnough1' } }, expect: 409 }),
  test('Create project with both clientId and newClient', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client1'), newClient: { name: 'N', email: 'both@example.com', password: 'LongEnough1' } }, expect: 400 }),
  test('Create project with bad camera source', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2026-10-01', expectedCompletionDate: '2027-01-01', clientId: V('client1'), cameras: [{ name: 'Cam', source: 'not a camera' }] }, expect: 400 }),
  test('Create project completion before start', 'POST', '/projects', { auth: 'engineer1Token',
    body: { name: 'X', address: 'A', startDate: '2027-01-01', expectedCompletionDate: '2026-01-01', clientId: V('client1') }, expect: 400 }),
  test('Create project as CLIENT', 'POST', '/projects', { auth: 'client1Token', body: { name: 'X' }, expect: 403 }),
  test('Create project missing fields', 'POST', '/projects', { auth: 'adminToken', body: { name: 'X' }, expect: 400 }),
  test('Update project as ADMIN', 'PUT', `/projects/${V('project1')}`, { auth: 'adminToken', body: { status: 'ACTIVE' }, expect: 200 }),
  test('Update project invalid status', 'PUT', `/projects/${V('project1')}`, { auth: 'adminToken', body: { status: 'ACTIV' }, expect: 400 }),
  test('Update nonexistent project', 'PUT', '/projects/00000000-0000-4000-8000-999999999999', { auth: 'adminToken', body: { status: 'ACTIVE' }, expect: 404 }),
  // Status: ADMIN or an ENGINEER assigned to the project. Ends back on ACTIVE
  // so later tests see project1 as seeded.
  test('Set status as assigned ENGINEER', 'PATCH', `/projects/${V('project1')}/status`, { auth: 'engineer1Token', body: { status: 'ON_HOLD' }, expect: 200,
    extra: ['pm.test("status changed", function () { pm.expect(pm.response.json().status).to.equal("ON_HOLD"); });'] }),
  test('Set status as ADMIN', 'PATCH', `/projects/${V('project1')}/status`, { auth: 'adminToken', body: { status: 'ACTIVE' }, expect: 200 }),
  test('Set status as unassigned ENGINEER', 'PATCH', `/projects/${V('project1')}/status`, { auth: 'engineer2Token', body: { status: 'COMPLETED' }, expect: 404 }),
  test('Set status as CLIENT', 'PATCH', `/projects/${V('project1')}/status`, { auth: 'client1Token', body: { status: 'COMPLETED' }, expect: 403 }),
  test('Set status invalid value', 'PATCH', `/projects/${V('project1')}/status`, { auth: 'engineer1Token', body: { status: 'DONE' }, expect: 400 }),
  test('Set status unauthenticated', 'PATCH', `/projects/${V('project1')}/status`, { body: { status: 'ACTIVE' }, expect: 401 }),
  test('Set status nonexistent project', 'PATCH', '/projects/00000000-0000-4000-8000-999999999999/status', { auth: 'adminToken', body: { status: 'ACTIVE' }, expect: 404 }),
  // Edit: ADMIN or an assigned ENGINEER; partial bodies change only what is sent.
  test('Update project details as assigned ENGINEER', 'PUT', '/projects/{{engineerProject}}', { auth: 'engineer1Token',
    body: { name: 'Engineer Project (renamed)', address: '14 Canal Road, Lahore', expectedCompletionDate: '2027-07-31' }, expect: 200,
    extra: [...NO_LEAK, 'pm.test("details changed, start date kept", function () { const p = pm.response.json(); pm.expect(p.name).to.equal("Engineer Project (renamed)"); pm.expect(p.address).to.equal("14 Canal Road, Lahore"); pm.expect(p.startDate).to.include("2026-10-01"); });'] }),
  test('Update project as unassigned ENGINEER', 'PUT', `/projects/${V('project1')}`, { auth: 'engineer2Token', body: { name: 'Hijacked' }, expect: 404 }),
  test('Update project as CLIENT', 'PUT', `/projects/${V('project1')}`, { auth: 'client1Token', body: { status: 'ON_HOLD' }, expect: 403 }),
  test('Update project completion before stored start', 'PUT', '/projects/{{engineerProject}}', { auth: 'engineer1Token', body: { expectedCompletionDate: '2020-01-01' }, expect: 400 }),
  test('Update project empty name', 'PUT', '/projects/{{engineerProject}}', { auth: 'engineer1Token', body: { name: '   ' }, expect: 400 }),
  test('Update project budget via PUT is refused (use /budget/client)', 'PUT', '/projects/{{engineerProject}}', { auth: 'adminToken', body: { budgetEstimate: 2750000 }, expect: 400 }),
  test('Update project bad GPS', 'PUT', '/projects/{{engineerProject}}', { auth: 'adminToken', body: { gpsLat: 200, gpsLng: 10 }, expect: 400 }),
  // The plan limit counts open projects only: completing one frees a slot.
  test('Quota before completing', 'GET', '/projects/quota', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.environment.set("openBefore", pm.response.json().current);'] }),
  test('Complete project as assigned ENGINEER', 'PATCH', '/projects/{{engineerProject}}/status', { auth: 'engineer1Token', body: { status: 'COMPLETED' }, expect: 200 }),
  test('Completed project frees a slot', 'GET', '/projects/quota', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("one fewer open project", function () { pm.expect(pm.response.json().current).to.equal(Number(pm.environment.get("openBefore")) - 1); });'] }),
  test('Reopen completed project within the limit', 'PATCH', '/projects/{{engineerProject}}/status', { auth: 'engineer1Token', body: { status: 'ACTIVE' }, expect: 200 }),
  // Delete: ADMIN only. Engineers complete projects instead.
  test('Delete project as assigned ENGINEER', 'DELETE', '/projects/{{engineerProject}}', { auth: 'engineer1Token', expect: 403 }),
  test('Delete project as CLIENT', 'DELETE', `/projects/${V('project1')}`, { auth: 'client1Token', expect: 403 }),
  test('Delete project unauthenticated', 'DELETE', '/projects/{{engineerProject}}', { expect: 401 }),
  test('Delete engineer project as ADMIN', 'DELETE', '/projects/{{engineerProject}}', { auth: 'adminToken', expect: 200 }),
  test('Deleted project is gone', 'GET', '/projects/{{engineerProject}}', { auth: 'adminToken', expect: 404 }),
  test('Delete project as ADMIN', 'DELETE', '/projects/{{adminProject}}', { auth: 'adminToken', expect: 200 }),
  test('Delete nonexistent project', 'DELETE', '/projects/00000000-0000-4000-8000-999999999999', { auth: 'adminToken', expect: 404 }),
  // Admin user management: ADMIN creates ENGINEER/CLIENT accounts, never ADMIN.
  test('Create engineer as ADMIN', 'POST', '/users', { auth: 'adminToken', body: { name: 'New Engineer', email: 'eng.{{$timestamp}}@example.com', password: 'Engineer2026', role: 'ENGINEER' }, expect: 201,
    extra: [...NO_LEAK, 'pm.test("role is ENGINEER", function () { pm.expect(pm.response.json().role).to.equal("ENGINEER"); });', 'pm.environment.set("newEngineer", pm.response.json().id);'] }),
  test('Create client as ADMIN', 'POST', '/users', { auth: 'adminToken', body: { name: 'New Client', email: 'cli.{{$timestamp}}@example.com', password: 'Client2026', role: 'CLIENT' }, expect: 201, extra: NO_LEAK }),
  test('Create admin as ADMIN (not allowed)', 'POST', '/users', { auth: 'adminToken', body: { name: 'X', email: 'adm.{{$timestamp}}@example.com', password: 'Admin20266', role: 'ADMIN' }, expect: 400 }),
  test('Create user weak password', 'POST', '/users', { auth: 'adminToken', body: { name: 'X', email: 'weak.{{$timestamp}}@example.com', password: 'weakpassword', role: 'CLIENT' }, expect: 400 }),
  test('Create user duplicate email', 'POST', '/users', { auth: 'adminToken', body: { name: 'X', email: 'client1@test.com', password: 'Client2026', role: 'CLIENT' }, expect: 409 }),
  test('Create user as ENGINEER', 'POST', '/users', { auth: 'engineer1Token', body: { name: 'X', email: 'x@example.com', password: 'Client2026', role: 'CLIENT' }, expect: 403 }),
  test('Create user as CLIENT', 'POST', '/users', { auth: 'client1Token', body: { name: 'X', email: 'x@example.com', password: 'Client2026', role: 'CLIENT' }, expect: 403 }),
  test('List users as ADMIN', 'GET', '/users', { auth: 'adminToken', expect: 200, extra: NO_LEAK }),
  test('List users as ENGINEER', 'GET', '/users', { auth: 'engineer1Token', expect: 403 }),
  test('Assign the new engineer as ADMIN', 'POST', `/projects/${V('project2')}/assign-engineer`, { auth: 'adminToken', body: { engineerId: '{{newEngineer}}' }, expect: 201 }),
  test('Assign a CLIENT as engineer', 'POST', `/projects/${V('project1')}/assign-engineer`, { auth: 'adminToken', body: { engineerId: V('client1') }, expect: 400 }),
  test('Assign engineer to nonexistent project', 'POST', '/projects/00000000-0000-4000-8000-999999999999/assign-engineer', { auth: 'adminToken', body: { engineerId: V('engineer1') }, expect: 404 }),
  test('Assign engineer as ADMIN (duplicate)', 'POST', `/projects/${V('project1')}/assign-engineer`, { auth: 'adminToken', body: { engineerId: V('engineer1') }, expect: 409 }),
  test('Assign engineer as ENGINEER', 'POST', `/projects/${V('project1')}/assign-engineer`, { auth: 'engineer1Token', body: { engineerId: V('engineer2') }, expect: 403 }),
  test('Assign engineer missing body', 'POST', `/projects/${V('project1')}/assign-engineer`, { auth: 'adminToken', body: {}, expect: 400 }),
  // Unassign: ADMIN only; the engineer loses access to the project at once.
  test('Unassign engineer as ENGINEER', 'DELETE', `/projects/${V('project2')}/engineers/{{newEngineer}}`, { auth: 'engineer1Token', expect: 403 }),
  test('Unassign engineer as CLIENT', 'DELETE', `/projects/${V('project2')}/engineers/{{newEngineer}}`, { auth: 'client1Token', expect: 403 }),
  test('Unassign engineer as ADMIN', 'DELETE', `/projects/${V('project2')}/engineers/{{newEngineer}}`, { auth: 'adminToken', expect: 204 }),
  test('Unassign engineer not on the project', 'DELETE', `/projects/${V('project2')}/engineers/{{newEngineer}}`, { auth: 'adminToken', expect: 404 }),
  test('Unassign engineer from nonexistent project', 'DELETE', `/projects/00000000-0000-4000-8000-999999999999/engineers/${V('engineer1')}`, { auth: 'adminToken', expect: 404 })
);
folders.push({ name: '02 Projects', item: projectItems });

// ---------------------------------------------------------------------------
// Site updates
// ---------------------------------------------------------------------------
const updateItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  updateItems.push(test(`List updates as ${label}`, 'GET', `/projects/${V('project1')}/updates`, { auth: tok, expect: code }));
});
updateItems.push(
  test('Updates are newest-first', 'GET', `/projects/${V('project1')}/updates`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("ordered newest first", function () {',
            '  const u = pm.response.json();',
            '  for (var i = 1; i < u.length; i++) {',
            '    pm.expect(new Date(u[i].createdAt).getTime()).to.be.at.most(new Date(u[i-1].createdAt).getTime());',
            '  }',
            '});',
            'pm.test("seeded newest update is first", function () {',
            '  const u = pm.response.json();',
            '  pm.expect(u[0].description).to.include("Steel framing");',
            '});'] }),
  test('Create update as assigned ENGINEER', 'POST', `/projects/${V('project1')}/updates`, { auth: 'engineer1Token', body: { description: 'Postman update', mediaUrls: [] }, expect: 201 }),
  test('Create update as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/updates`, { auth: 'engineer2Token', body: { description: 'x' }, expect: 403 }),
  test('Create update as ADMIN (engineer-only)', 'POST', `/projects/${V('project1')}/updates`, { auth: 'adminToken', body: { description: 'x' }, expect: 403 }),
  test('Create update as CLIENT', 'POST', `/projects/${V('project1')}/updates`, { auth: 'client1Token', body: { description: 'x' }, expect: 403 }),
  test('Create update missing description', 'POST', `/projects/${V('project1')}/updates`, { auth: 'engineer1Token', body: {}, expect: 400 }),
  test('Presign valid jpg', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 200,
    extra: ['pm.test("15 minute expiry", function () { pm.expect(pm.response.json().presignedUrl).to.include("X-Amz-Expires=900"); });'] }),
  test('Presign valid mp4', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.mp4', contentType: 'video/mp4', fileSize: 1024 }, expect: 200 }),
  test('Presign rejects .exe', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'bad.exe', contentType: 'application/octet-stream', fileSize: 1024 }, expect: 400 }),
  test('Presign rejects oversized', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.mp4', contentType: 'video/mp4', fileSize: 60000000 }, expect: 400 }),
  test('Presign missing fields', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer1Token', body: {}, expect: 400 }),
  test('Presign as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'engineer2Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 403 }),
  test('Presign as CLIENT', 'POST', `/projects/${V('project1')}/updates/presign`, { auth: 'client1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 403 })
);
folders.push({ name: '03 Site Updates', item: updateItems });

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------
const materialItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  materialItems.push(test(`List materials as ${label}`, 'GET', `/projects/${V('project1')}/materials`, { auth: tok, expect: code }));
  materialItems.push(test(`Materials summary as ${label}`, 'GET', `/projects/${V('project1')}/materials/summary`, { auth: tok, expect: code }));
});
materialItems.push(
  test('Summary flags the seeded Bricks discrepancy', 'GET', `/projects/${V('project1')}/materials/summary`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("Bricks flagged as a discrepancy", function () {',
            '  const bricks = pm.response.json().find(function (m) { return m.name === "Bricks"; });',
            '  pm.expect(bricks, "Bricks row present").to.not.be.undefined;',
            '  pm.expect(bricks.discrepancy).to.eql(true);',
            '  pm.expect(bricks.totalConsumed).to.be.above(bricks.totalReceived);',
            '});',
            'pm.test("Cement is not flagged", function () {',
            '  const cement = pm.response.json().find(function (m) { return m.name === "Cement"; });',
            '  pm.expect(cement.discrepancy).to.eql(false);',
            '});'] }),
  test('Create material as assigned ENGINEER', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer1Token', body: { name: 'Sand', category: 'Aggregate', entryType: 'RECEIVED', quantity: 50, unitCost: 3, date: '2026-06-01' }, expect: 201 }),
  test('Create material as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer2Token', body: { name: 'Sand', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 403 }),
  test('Create material as ADMIN', 'POST', `/projects/${V('project1')}/materials`, { auth: 'adminToken', body: { name: 'Sand', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 201 }),
  test('Create material invalid entryType', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer1Token', body: { name: 'S', category: 'X', entryType: 'STOLEN', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 400 }),
  test('Create material missing fields', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer1Token', body: { name: 'S' }, expect: 400 }),
  // Update/delete need a real row to act on, created and captured mid-run - the
  // fixed seed IDs don't cover materials since these tests mutate/remove one.
  test('Create material for update/delete', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer1Token', body: { name: 'Postman Gravel', category: 'Aggregate', entryType: 'RECEIVED', quantity: 10, unitCost: 2, date: '2026-06-01' }, expect: 201,
    extra: ['pm.collectionVariables.set("materialId", pm.response.json().id);'] }),
  test('Update material as unassigned ENGINEER', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer2Token', body: { name: 'X', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 403 }),
  test('Update material as ADMIN', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'adminToken', body: { name: 'X', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 200 }),
  test('Update material as CLIENT', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'client1Token', body: { name: 'X', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 403 }),
  test('Update material missing fields', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer1Token', body: { name: 'X' }, expect: 400 }),
  test('Update material invalid entryType', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer1Token', body: { name: 'X', category: 'X', entryType: 'STOLEN', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 400 }),
  test('Update material nonexistent id', 'PUT', `/projects/${V('project1')}/materials/00000000-0000-4000-8000-999999999999`, { auth: 'engineer1Token', body: { name: 'X', category: 'X', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2026-06-01' }, expect: 404 }),
  test('Update material as assigned ENGINEER', 'PUT', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer1Token', body: { name: 'Postman Gravel (updated)', category: 'Aggregate', entryType: 'RECEIVED', quantity: 15, unitCost: 2.5, date: '2026-06-02' }, expect: 200,
    extra: ['pm.test("reflects the update", function () { pm.expect(pm.response.json().name).to.eql("Postman Gravel (updated)"); });'] }),
  test('Delete material as unassigned ENGINEER', 'DELETE', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer2Token', expect: 403 }),
  test('Delete material as CLIENT', 'DELETE', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'client1Token', expect: 403 }),
  test('Delete material nonexistent id', 'DELETE', `/projects/${V('project1')}/materials/00000000-0000-4000-8000-999999999999`, { auth: 'engineer1Token', expect: 404 }),
  test('Delete material as assigned ENGINEER', 'DELETE', `/projects/${V('project1')}/materials/${V('materialId')}`, { auth: 'engineer1Token', expect: 204 }),
  test('Get deleted material is gone', 'GET', `/projects/${V('project1')}/materials`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("deleted material no longer listed", function () {',
            '  const ids = pm.response.json().map(function (m) { return m.id; });',
            '  pm.expect(ids).to.not.include(pm.collectionVariables.get("materialId"));',
            '});'] }),
  // A second, disposable row - ADMIN's delete access is otherwise untested,
  // and reusing materialId above would break the ENGINEER-delete lifecycle.
  test('Create material for admin-delete test', 'POST', `/projects/${V('project1')}/materials`, { auth: 'engineer1Token', body: { name: 'Postman Rebar', category: 'Steel', entryType: 'RECEIVED', quantity: 5, unitCost: 4, date: '2026-06-01' }, expect: 201,
    extra: ['pm.collectionVariables.set("materialId2", pm.response.json().id);'] }),
  test('Delete material as ADMIN', 'DELETE', `/projects/${V('project1')}/materials/${V('materialId2')}`, { auth: 'adminToken', expect: 204 }),
  test('Get admin-deleted material is gone', 'GET', `/projects/${V('project1')}/materials`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("admin-deleted material no longer listed", function () {',
            '  const ids = pm.response.json().map(function (m) { return m.id; });',
            '  pm.expect(ids).to.not.include(pm.collectionVariables.get("materialId2"));',
            '});'] })
);
folders.push({ name: '04 Materials', item: materialItems });

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------
const chatItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  chatItems.push(test(`Chat history as ${label}`, 'GET', `/projects/${V('project1')}/chat/history`, { auth: tok, expect: code }));
});
chatItems.push(
  test('Chat history is chronological', 'GET', `/projects/${V('project1')}/chat/history`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("oldest first", function () {',
            '  const m = pm.response.json();',
            '  for (var i = 1; i < m.length; i++) {',
            '    pm.expect(new Date(m[i].createdAt).getTime()).to.be.at.least(new Date(m[i-1].createdAt).getTime());',
            '  }',
            '});',
            'pm.test("includes sender role", function () {',
            '  const m = pm.response.json();',
            '  if (m.length) pm.expect(m[0].sender).to.have.property("role");',
            '});',
            'pm.test("seeded oldest message is first", function () {',
            '  pm.expect(pm.response.json()[0].content).to.include("Morning standup");',
            '});'] }),
  test('Chat presign as CLIENT', 'POST', `/projects/${V('project1')}/chat/presign`, { auth: 'client1Token', body: { fileName: 'notes.pdf', contentType: 'application/pdf', fileSize: 1024 }, expect: 200 }),
  test('Chat presign as ADMIN', 'POST', `/projects/${V('project1')}/chat/presign`, { auth: 'adminToken', body: { fileName: 'photo.png', contentType: 'image/png', fileSize: 1024 }, expect: 200 }),
  test('Chat presign rejects .exe', 'POST', `/projects/${V('project1')}/chat/presign`, { auth: 'client1Token', body: { fileName: 'bad.exe', contentType: 'application/octet-stream', fileSize: 1024 }, expect: 400 }),
  test('Chat presign rejects oversized', 'POST', `/projects/${V('project1')}/chat/presign`, { auth: 'client1Token', body: { fileName: 'a.pdf', contentType: 'application/pdf', fileSize: 40000000 }, expect: 400 }),
  test('Chat presign cross-tenant', 'POST', `/projects/${V('project1')}/chat/presign`, { auth: 'client2Token', body: { fileName: 'a.pdf', contentType: 'application/pdf', fileSize: 1024 }, expect: 404 })
);
folders.push({ name: '05 Chat', item: chatItems });

// ---------------------------------------------------------------------------
// Cameras
// ---------------------------------------------------------------------------
const cameraItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  cameraItems.push(test(`List cameras as ${label}`, 'GET', `/projects/${V('project1')}/cameras`, { auth: tok, expect: code }));
});
cameraItems.push(
  test('Create camera as ADMIN', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'adminToken', body: { name: 'Postman Cam', zone: 'STORAGE', rtspUrl: 'rtsp://127.0.0.1:8554/testcam' }, expect: 201 }),
  test('Create camera as assigned ENGINEER', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'engineer1Token', body: { name: 'Eng Cam', zone: 'WORK_AREA', rtspUrl: 'rtsp://127.0.0.1:8554/testcam' }, expect: 201 }),
  test('Create camera with invalid source', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'adminToken', body: { name: 'Bad', zone: 'STORAGE', rtspUrl: 'not a camera' }, expect: 400 }),
  test('Create camera as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'engineer2Token', body: { name: 'X', zone: 'WORK_AREA', rtspUrl: 'rtsp://x' }, expect: 403 }),
  test('Create camera as CLIENT', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'client1Token', body: { name: 'X', zone: 'WORK_AREA', rtspUrl: 'rtsp://x' }, expect: 403 }),
  test('Create camera invalid zone', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'adminToken', body: { name: 'X', zone: 'ROOF', rtspUrl: 'rtsp://x' }, expect: 400 }),
  test('Create camera missing fields', 'POST', `/projects/${V('project1')}/cameras`, { auth: 'adminToken', body: { name: 'X' }, expect: 400 }),
  // Re-sets the seeded source, so later stream/detection tests see an unchanged camera.
  test('Update camera source as ADMIN', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'adminToken', body: { rtspUrl: 'rtsp://127.0.0.1:8554/testcam' }, expect: 200 }),
  test('Update camera source as assigned ENGINEER', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'engineer1Token', body: { rtspUrl: 'rtsp://127.0.0.1:8554/testcam' }, expect: 200 }),
  test('Update camera source as unassigned ENGINEER', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'engineer2Token', body: { rtspUrl: '0' }, expect: 403 }),
  test('Update camera source as CLIENT', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'client1Token', body: { rtspUrl: '0' }, expect: 403 }),
  test('Update camera source unauthenticated', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { body: { rtspUrl: '0' }, expect: 401 }),
  test('Update camera source unrecognised', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'adminToken', body: { rtspUrl: 'not a camera' }, expect: 400 }),
  test('Update camera source missing', 'PATCH', `/projects/${V('project1')}/cameras/${V('cameraWorkArea')}`, { auth: 'adminToken', body: {}, expect: 400 }),
  test('Update camera via another project', 'PATCH', `/projects/${V('project2')}/cameras/${V('cameraWorkArea')}`, { auth: 'adminToken', body: { rtspUrl: '0' }, expect: 404 }),
  // Webcam assignment endpoints. Seeded cameras are RTSP, so these cover the
  // auth/scoping/validation paths without needing the AI service running.
  test('Device status unauthenticated', 'GET', `/cameras/${V('cameraWorkArea')}/device`, { expect: 401 }),
  test('Device status cross-tenant', 'GET', `/cameras/${V('cameraWorkArea')}/device`, { auth: 'client2Token', expect: 404 }),
  test('Device status nonexistent camera', 'GET', '/cameras/00000000-0000-4000-8000-999999999999/device', { auth: 'adminToken', expect: 404 }),
  test('Device status on non-webcam camera', 'GET', `/cameras/${V('cameraWorkArea')}/device`, { auth: 'adminToken', expect: 400 }),
  test('Assign device on non-webcam camera', 'POST', `/cameras/${V('cameraWorkArea')}/device/assign`, { auth: 'adminToken', body: {}, expect: 400 }),
  test('Assign device cross-tenant', 'POST', `/cameras/${V('cameraWorkArea')}/device/assign`, { auth: 'client2Token', body: {}, expect: 404 }),
  test('Release device unauthenticated', 'POST', `/cameras/${V('cameraWorkArea')}/device/release`, { expect: 401 }),
  test('Stream unauthenticated', 'GET', `/cameras/${V('cameraWorkArea')}/stream`, { expect: 401 }),
  test('Stream nonexistent camera', 'GET', '/cameras/00000000-0000-4000-8000-999999999999/stream', { auth: 'adminToken', expect: 404 }),
  test('Record clip unauthenticated', 'POST', `/cameras/${V('cameraWorkArea')}/record-clip`, { expect: 401 }),
  test('Record clip cross-tenant', 'POST', `/cameras/${V('cameraWorkArea')}/record-clip`, { auth: 'client2Token', expect: 404 })
);
folders.push({ name: '06 Cameras', item: cameraItems });

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------
const safetyItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  safetyItems.push(test(`Safety alerts as ${label}`, 'GET', `/projects/${V('project1')}/safety-alerts`, { auth: tok, expect: code }));
});
safetyItems.push(
  test('Safety alerts paginated newest-first', 'GET', `/projects/${V('project1')}/safety-alerts?limit=2`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("respects limit and reports total", function () {',
            '  const b = pm.response.json();',
            '  pm.expect(b.alerts.length).to.be.at.most(2);',
            '  pm.expect(b).to.have.property("total");',
            '});',
            'pm.test("newest first", function () {',
            '  const a = pm.response.json().alerts;',
            '  for (var i = 1; i < a.length; i++) {',
            '    pm.expect(new Date(a[i].createdAt).getTime()).to.be.at.most(new Date(a[i-1].createdAt).getTime());',
            '  }',
            '});'] }),
  test('Internal safety-alert without token', 'POST', '/internal/safety-alert', { body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 0.9 }, expect: 401 }),
  test('Internal safety-alert wrong token', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': 'wrong' }, body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 0.9 }, expect: 401 }),
  test('Internal safety-alert with user JWT', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('adminToken') }, body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 0.9 }, expect: 401 }),
  test('Internal safety-alert invalid violationType', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_BOOTS', confidence: 0.9 }, expect: 400 }),
  test('Internal safety-alert confidence out of range', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 5 }, expect: 400 }),
  test('Internal safety-alert unknown camera', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: '00000000-0000-4000-8000-999999999999', workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 0.9 }, expect: 404 }),
  // A named worker must be a real, enrolled worker in the camera's own
  // project - not just any id string the caller supplies.
  test('Internal safety-alert unknown worker', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: V('cameraWorkArea'), workerId: '00000000-0000-4000-8000-999999999999', violationType: 'NO_HELMET', confidence: 0.9 }, expect: 404 }),
  // No workerId: recorded as an unidentified violation (a bare head the AI
  // service could not match to an enrolled worker), not rejected.
  test('Internal safety-alert unidentified (no workerId)', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: V('cameraWorkArea'), violationType: 'NO_HELMET', confidence: 0.9 },
    // 202 when a previous run on the same server process is still in its
    // in-memory cooldown - the suite stays re-runnable without a restart.
    expect: [201, 202],
    extra: ['pm.test("recorded without a worker", function () { if (pm.response.code === 201) pm.expect(pm.response.json().workerId).to.equal(null); });'] }),
  test('Internal safety-alert missing fields', 'POST', '/internal/safety-alert', { headers: { 'X-Internal-Token': V('internalToken') }, body: { cameraId: V('cameraWorkArea') }, expect: 400 })
);
folders.push({ name: '07 Safety', item: safetyItems });

// ---------------------------------------------------------------------------
// Workers & attendance
// ---------------------------------------------------------------------------
const attendanceItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  attendanceItems.push(test(`Attendance (daily) as ${label}`, 'GET', `/projects/${V('project1')}/attendance?range=daily`, { auth: tok, expect: code }));
});
['weekly', 'monthly'].forEach((range) => {
  attendanceItems.push(test(`Attendance (${range}) as ADMIN`, 'GET', `/projects/${V('project1')}/attendance?range=${range}`, { auth: 'adminToken', expect: 200,
    extra: [`pm.test("range echoed as ${range}", function () { pm.expect(pm.response.json().range).to.eql("${range}"); });`] }));
});
attendanceItems.push(
  // Detect & mark attendance: security/validation only (a real scan needs a camera and a face).
  test('Attendance scan unauthenticated', 'POST', `/projects/${V('project1')}/attendance/scan`, { body: { cameraId: V('cameraEntrance') }, expect: 401 }),
  test('Attendance scan as CLIENT', 'POST', `/projects/${V('project1')}/attendance/scan`, { auth: 'client1Token', body: { cameraId: V('cameraEntrance') }, expect: 403 }),
  test('Attendance scan as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/attendance/scan`, { auth: 'engineer2Token', body: { cameraId: V('cameraEntrance') }, expect: 404 }),
  test('Attendance scan missing cameraId', 'POST', `/projects/${V('project1')}/attendance/scan`, { auth: 'engineer1Token', body: {}, expect: 400 }),
  test('Attendance scan camera from another project', 'POST', `/projects/${V('project2')}/attendance/scan`, { auth: 'adminToken', body: { cameraId: V('cameraEntrance') }, expect: 404 }),
  test('Attendance invalid range', 'GET', `/projects/${V('project1')}/attendance?range=yearly`, { auth: 'adminToken', expect: 400 }),
  test('Weekly count >= daily count', 'GET', `/projects/${V('project1')}/attendance?range=weekly`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("seeded 3 days of attendance are visible weekly", function () {',
            '  pm.expect(pm.response.json().totalCheckins).to.be.at.least(2);',
            '});'] }),
  test('List workers as ADMIN', 'GET', `/projects/${V('project1')}/workers`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("never exposes faceEmbedding", function () {',
            '  pm.expect(pm.response.text()).to.not.include("faceEmbedding");',
            '});'] }),
  test('List workers cross-tenant', 'GET', `/projects/${V('project1')}/workers`, { auth: 'client2Token', expect: 404 }),
  test('Enroll worker as CLIENT', 'POST', `/projects/${V('project1')}/workers/enroll`, { auth: 'client1Token', body: { name: 'X', employeeId: 'E', photos: ['aGk='] }, expect: 403 }),
  test('Enroll worker missing photos', 'POST', `/projects/${V('project1')}/workers/enroll`, { auth: 'adminToken', body: { name: 'X', employeeId: 'E', photos: [] }, expect: 400 }),
  test('Internal attendance without token', 'POST', '/internal/attendance-record', { body: { workerId: V('worker1'), confidence: 0.9 }, expect: 401 }),
  test('Internal attendance wrong token', 'POST', '/internal/attendance-record', { headers: { 'X-Internal-Token': 'wrong' }, body: { workerId: V('worker1'), confidence: 0.9 }, expect: 401 }),
  test('Internal attendance with user JWT', 'POST', '/internal/attendance-record', { headers: { 'X-Internal-Token': V('adminToken') }, body: { workerId: V('worker1'), confidence: 0.9 }, expect: 401 }),
  test('Internal attendance unknown worker', 'POST', '/internal/attendance-record', { headers: { 'X-Internal-Token': V('internalToken') }, body: { workerId: '00000000-0000-4000-8000-999999999999', confidence: 0.9 }, expect: 404 }),
  test('Internal attendance invalid confidence', 'POST', '/internal/attendance-record', { headers: { 'X-Internal-Token': V('internalToken') }, body: { workerId: V('worker1'), confidence: -1 }, expect: 400 }),
  test('Internal attendance duplicate same day', 'POST', '/internal/attendance-record', { headers: { 'X-Internal-Token': V('internalToken') }, body: { workerId: V('worker1'), confidence: 0.9 }, expect: 200,
    extra: ['pm.test("flagged as duplicate (seed already checked in today)", function () {',
            '  pm.expect(pm.response.json().duplicate).to.eql(true);',
            '});'] }),
  // Consumed by services/attendance_detector.py (?projectId=) and
  // safety_stream.py's per-worker violation attribution (?cameraId=, which
  // Node resolves to the owning project server-side).
  test('Internal workers without token', 'GET', `/internal/workers?projectId=${V('project1')}`, { expect: 401 }),
  test('Internal workers wrong token', 'GET', `/internal/workers?projectId=${V('project1')}`, { headers: { 'X-Internal-Token': 'wrong' }, expect: 401 }),
  test('Internal workers missing projectId and cameraId', 'GET', '/internal/workers', { headers: { 'X-Internal-Token': V('internalToken') }, expect: 400 }),
  test('Internal workers unknown camera', 'GET', '/internal/workers?cameraId=00000000-0000-4000-8000-999999999999', { headers: { 'X-Internal-Token': V('internalToken') }, expect: 404 }),
  test('Internal workers by projectId', 'GET', `/internal/workers?projectId=${V('project1')}`, { headers: { 'X-Internal-Token': V('internalToken') }, expect: 200,
    extra: ['pm.test("includes the seeded worker with a real embedding", function () {',
            '  const workers = pm.response.json();',
            '  const w = workers.find(function (x) { return x.id === pm.collectionVariables.get("worker1"); });',
            '  pm.expect(w, "worker1 present").to.not.be.undefined;',
            '  pm.expect(w.faceEmbedding).to.be.an("array").that.is.not.empty;',
            '});'] }),
  test('Internal workers by cameraId resolves project', 'GET', `/internal/workers?cameraId=${V('cameraWorkArea')}`, { headers: { 'X-Internal-Token': V('internalToken') }, expect: 200,
    extra: ['pm.test("same result as querying by projectId directly", function () {',
            '  const workers = pm.response.json();',
            '  pm.expect(workers.some(function (x) { return x.id === pm.collectionVariables.get("worker1"); })).to.eql(true);',
            '});'] }),
  // worker2 is seeded specifically as disposable (no attendance/alert
  // history) so this lifecycle doesn't disturb worker1's aggregates.
  test('Delete worker as unassigned ENGINEER', 'DELETE', `/projects/${V('project1')}/workers/${V('worker2')}`, { auth: 'engineer2Token', expect: 403 }),
  test('Delete worker as CLIENT', 'DELETE', `/projects/${V('project1')}/workers/${V('worker2')}`, { auth: 'client1Token', expect: 403 }),
  test('Delete worker cross-tenant', 'DELETE', `/projects/${V('project2')}/workers/${V('worker2')}`, { auth: 'adminToken', expect: 404 }),
  test('Delete worker unknown id', 'DELETE', `/projects/${V('project1')}/workers/00000000-0000-4000-8000-999999999999`, { auth: 'adminToken', expect: 404 }),
  test('Delete worker as assigned ENGINEER', 'DELETE', `/projects/${V('project1')}/workers/${V('worker2')}`, { auth: 'engineer1Token', expect: 204 }),
  test('Deleted worker no longer listed', 'GET', `/projects/${V('project1')}/workers`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("worker2 is gone", function () {',
            '  const ids = pm.response.json().map(function (w) { return w.id; });',
            '  pm.expect(ids).to.not.include(pm.collectionVariables.get("worker2"));',
            '});'] })
);
folders.push({ name: '08 Workers & Attendance', item: attendanceItems });

// ---------------------------------------------------------------------------
// Analytics & reports
// ---------------------------------------------------------------------------
const analyticsItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  analyticsItems.push(test(`Analytics as ${label}`, 'GET', `/projects/${V('project1')}/analytics`, { auth: tok, expect: code }));
  analyticsItems.push(test(`Reports list as ${label}`, 'GET', `/projects/${V('project1')}/reports`, { auth: tok, expect: code }));
});
analyticsItems.push(
  test('Analytics has all sections', 'GET', `/projects/${V('project1')}/analytics`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("all sections present", function () {',
            '  const b = pm.response.json();',
            '  ["project","range","siteUpdates","attendance","safety","materials"].forEach(function (k) {',
            '    pm.expect(b, k).to.have.property(k);',
            '  });',
            '});'] }),
  test('Analytics honours date range', 'GET', `/projects/${V('project1')}/analytics?startDate=2020-01-01&endDate=2020-12-31`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("empty window yields zero counts", function () {',
            '  pm.expect(pm.response.json().siteUpdates.total).to.eql(0);',
            '});'] }),
  test('Generate report as ADMIN', 'POST', `/projects/${V('project1')}/reports/generate-now`, { auth: 'adminToken', body: { reportType: 'DAILY' }, expect: 201,
    extra: ['pm.test("returns a PDF url", function () { pm.expect(pm.response.json().pdfUrl).to.include(".pdf"); });'] }),
  test('Generate report as assigned ENGINEER', 'POST', `/projects/${V('project1')}/reports/generate-now`, { auth: 'engineer1Token', body: { reportType: 'DAILY' }, expect: 201 }),
  test('Generate report as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/reports/generate-now`, { auth: 'engineer2Token', body: { reportType: 'DAILY' }, expect: 404 }),
  test('Generate report as CLIENT', 'POST', `/projects/${V('project1')}/reports/generate-now`, { auth: 'client1Token', body: { reportType: 'DAILY' }, expect: 403 }),
  test('Generate report invalid type', 'POST', `/projects/${V('project1')}/reports/generate-now`, { auth: 'adminToken', body: { reportType: 'HOURLY' }, expect: 400 })
);
folders.push({ name: '09 Analytics & Reports', item: analyticsItems });

// ---------------------------------------------------------------------------
// Media
// ---------------------------------------------------------------------------
const mediaItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  mediaItems.push(test(`List media as ${label}`, 'GET', `/projects/${V('project1')}/media`, { auth: tok, expect: code }));
});
mediaItems.push(
  test('Presign as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'engineer2Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 403 }),
  test('Presign as CLIENT', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'client1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 403 }),
  test('Presign as ADMIN', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'adminToken', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 200 }),
  test('Presign rejects unsupported type', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'engineer1Token', body: { fileName: 'notes.pdf', contentType: 'application/pdf', fileSize: 1024 }, expect: 400 }),
  test('Presign rejects oversized', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'engineer1Token', body: { fileName: 'a.mp4', contentType: 'video/mp4', fileSize: 300000000 }, expect: 400 }),
  test('Presign missing fields', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'engineer1Token', body: {}, expect: 400 }),
  test('Presign valid jpg', 'POST', `/projects/${V('project1')}/media/presign`, { auth: 'engineer1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 1024 }, expect: 200 }),
  // Records a library entry directly against a fixed sample URL rather than
  // actually uploading a file - this suite only exercises the API contract,
  // not S3/storage itself (the presign tests above already cover that call).
  test('Record media as unassigned ENGINEER', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer2Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'IMAGE' }, expect: 403 }),
  test('Record media as CLIENT', 'POST', `/projects/${V('project1')}/media`, { auth: 'client1Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'IMAGE' }, expect: 403 }),
  test('Record media invalid type', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer1Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'AUDIO' }, expect: 400 }),
  test('Record media missing fields', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer1Token', body: { type: 'IMAGE' }, expect: 400 }),
  test('Record media cross-tenant camera', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer1Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'IMAGE', cameraId: '00000000-0000-4000-8000-999999999999' }, expect: 404 }),
  test('Record media as assigned ENGINEER', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer1Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'IMAGE', caption: 'Postman sample' }, expect: 201,
    extra: ['pm.collectionVariables.set("mediaAssetId", pm.response.json().id);',
            'pm.test("source defaults to MANUAL_UPLOAD", function () { pm.expect(pm.response.json().source).to.eql("MANUAL_UPLOAD"); });'] }),
  test('New media appears in the list', 'GET', `/projects/${V('project1')}/media`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("includes the just-created asset", function () {',
            '  const ids = pm.response.json().map(function (m) { return m.id; });',
            '  pm.expect(ids).to.include(pm.collectionVariables.get("mediaAssetId"));',
            '});'] }),
  test('Delete media as unassigned ENGINEER', 'DELETE', `/projects/${V('project1')}/media/${V('mediaAssetId')}`, { auth: 'engineer2Token', expect: 403 }),
  test('Delete media as CLIENT', 'DELETE', `/projects/${V('project1')}/media/${V('mediaAssetId')}`, { auth: 'client1Token', expect: 403 }),
  test('Delete media unknown id', 'DELETE', `/projects/${V('project1')}/media/00000000-0000-4000-8000-999999999999`, { auth: 'engineer1Token', expect: 404 }),
  test('Delete media as assigned ENGINEER', 'DELETE', `/projects/${V('project1')}/media/${V('mediaAssetId')}`, { auth: 'engineer1Token', expect: 204 }),
  test('Deleted media no longer listed', 'GET', `/projects/${V('project1')}/media`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("deleted asset is gone", function () {',
            '  const ids = pm.response.json().map(function (m) { return m.id; });',
            '  pm.expect(ids).to.not.include(pm.collectionVariables.get("mediaAssetId"));',
            '});'] }),
  // A second, disposable asset - ADMIN's delete access is otherwise untested,
  // and reusing mediaAssetId above would break the ENGINEER-delete lifecycle.
  test('Record second media for admin-delete test', 'POST', `/projects/${V('project1')}/media`, { auth: 'engineer1Token', body: { url: '{{storagePrefix}}sample.jpg', type: 'IMAGE', caption: 'Admin delete target' }, expect: 201,
    extra: ['pm.collectionVariables.set("mediaAssetId2", pm.response.json().id);'] }),
  test('Delete media as ADMIN', 'DELETE', `/projects/${V('project1')}/media/${V('mediaAssetId2')}`, { auth: 'adminToken', expect: 204 }),
  test('Admin-deleted media no longer listed', 'GET', `/projects/${V('project1')}/media`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("admin-deleted asset is gone", function () {',
            '  const ids = pm.response.json().map(function (m) { return m.id; });',
            '  pm.expect(ids).to.not.include(pm.collectionVariables.get("mediaAssetId2"));',
            '});'] })
);
folders.push({ name: '10 Media', item: mediaItems });

// ---------------------------------------------------------------------------
// Billing
// ---------------------------------------------------------------------------
folders.push({
  name: '11 Billing',
  item: [
    test('List plans', 'GET', '/billing/plans', { expect: 200,
      extra: ['pm.test("three plans", function () { pm.expect(pm.response.json().length).to.eql(3); });'] }),
    test('Subscription as ADMIN', 'GET', '/billing/subscription', { auth: 'adminToken', expect: 200 }),
    test('Subscription as ENGINEER', 'GET', '/billing/subscription', { auth: 'engineer1Token', expect: 403 }),
    test('Subscription as CLIENT', 'GET', '/billing/subscription', { auth: 'client1Token', expect: 403 }),
    test('Subscription unauthenticated', 'GET', '/billing/subscription', { expect: 401 }),
    test('Checkout as ADMIN', 'POST', '/billing/checkout', { auth: 'adminToken', body: { plan: 'PRO', provider: 'EASYPAISA' }, expect: 201,
      extra: ['pm.test("sandbox URL returned", function () {',
              '  const b = pm.response.json();',
              '  pm.expect(b.sandbox).to.eql(true);',
              '  pm.expect(b.checkoutUrl).to.include("sandbox");',
              '});'] }),
    test('Checkout as ENGINEER', 'POST', '/billing/checkout', { auth: 'engineer1Token', body: { plan: 'PRO', provider: 'EASYPAISA' }, expect: 403 }),
    test('Checkout as CLIENT', 'POST', '/billing/checkout', { auth: 'client1Token', body: { plan: 'PRO', provider: 'EASYPAISA' }, expect: 403 }),
    test('Checkout invalid plan', 'POST', '/billing/checkout', { auth: 'adminToken', body: { plan: 'GOLD', provider: 'EASYPAISA' }, expect: 400 }),
    test('Checkout invalid provider', 'POST', '/billing/checkout', { auth: 'adminToken', body: { plan: 'PRO', provider: 'BITCOIN' }, expect: 400 }),
    test('Webhook without signature', 'POST', '/billing/webhook/easypaisa', { body: { orderRefNum: 'X', responseCode: '0000' }, expect: 401 }),
    test('Webhook forged signature', 'POST', '/billing/webhook/easypaisa', { headers: { 'x-easypaisa-signature': 'deadbeef' }, body: { orderRefNum: 'X', responseCode: '0000' }, expect: 401 }),
  ],
});

// ---------------------------------------------------------------------------
// Budget: estimated vs client-assigned vs actual
// ---------------------------------------------------------------------------
const budgetItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  budgetItems.push(test(`Budget overview as ${label}`, 'GET', `/projects/${V('project1')}/budget`, { auth: tok, expect: code }));
});
budgetItems.push(
  test('Migrated/seeded project has a client budget but no estimate yet', 'GET', `/projects/${V('project1')}/budget`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("client budget kept, no estimate", function () { const b = pm.response.json(); pm.expect(Number(b.clientBudget)).to.equal(500000); pm.expect(b.hasEstimate).to.equal(false); pm.expect(b.estimatedTotal).to.equal(null); pm.expect(b.capabilities.setClientBudget).to.equal(true); });'] }),
  test('Set client budget as assigned ENGINEER (not allowed)', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'engineer1Token', body: { amount: 1 }, expect: 403 }),
  test('Set client budget as other CLIENT', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'client2Token', body: { amount: 1 }, expect: 404 }),
  test('Set client budget negative', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'client1Token', body: { amount: -5 }, expect: 400 }),
  test('Set client budget not a number', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'client1Token', body: { amount: 'lots' }, expect: 400 }),
  test('Set client budget as owner CLIENT', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'client1Token', body: { amount: '650000.50', notes: 'Approved by client board' }, expect: 200,
    extra: ['pm.test("new value, exact decimals", function () { pm.expect(pm.response.json().clientBudget).to.equal("650000.5"); });'] }),
  test('Set client budget as ADMIN', 'PUT', `/projects/${V('project1')}/budget/client`, { auth: 'adminToken', body: { amount: 500000 }, expect: 200 }),
  test('Client budget history keeps every change', 'GET', `/projects/${V('project1')}/budget/client/history`, { auth: 'client1Token', expect: 200,
    extra: [...NO_LEAK, 'pm.test("three entries, newest first", function () { const h = pm.response.json(); pm.expect(h.length).to.be.at.least(3); pm.expect(Number(h[0].amount)).to.equal(500000); pm.expect(Number(h[0].previousAmount)).to.equal(650000.5); pm.expect(h[1].notes).to.equal("Approved by client board"); });'] }),
  test('Client budget history as other CLIENT', 'GET', `/projects/${V('project1')}/budget/client/history`, { auth: 'client2Token', expect: 404 }),
);
folders.push({ name: '13 Budget', item: budgetItems });

// ---------------------------------------------------------------------------
// Material catalog, price history, project price overrides, estimation rules
// ---------------------------------------------------------------------------
const catalogItems = [
  test('Catalog as ADMIN', 'GET', '/catalog', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("seeded sample catalog", function () { const c = pm.response.json(); pm.expect(c.length).to.be.at.least(20); const cement = c.find(function (i) { return i.category === "CEMENT"; }); pm.collectionVariables.set("cementId", cement.id); pm.expect(Number(cement.currentPrice)).to.equal(1500); });'] }),
  // The sample residential project's seed raised cement 1,400 -> 1,500; reset it so the
  // checks below start from a known price (the reset itself is another history row).
  test('Reset cement price to 1400', 'PUT', '/catalog/{{cementId}}/price', { auth: 'adminToken', body: { price: 1400, reason: 'e2e reset' }, expect: 200 }),
  test('Catalog as CLIENT (read-only)', 'GET', '/catalog?q=cement', { auth: 'client1Token', expect: 200 }),
  test('Catalog unauthenticated', 'GET', '/catalog', { expect: 401 }),
  test('Catalog categories', 'GET', '/catalog/categories', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("standard categories listed", function () { pm.expect(pm.response.json().standard).to.include.members(["BRICKS","CEMENT","LABOR","MACHINERY"]); });'] }),
  test('Add custom material as CLIENT', 'POST', '/catalog', { auth: 'client1Token', body: { name: 'X', category: 'OTHER', unit: 'nos', currentPrice: 1 }, expect: 403 }),
  test('Add custom material invalid', 'POST', '/catalog', { auth: 'engineer1Token', body: { name: 'Marble', category: 'MARBLE', unit: 'sqft', currentPrice: -1 }, expect: 400 }),
  test('Add custom material as ENGINEER', 'POST', '/catalog', { auth: 'engineer1Token', body: { name: 'Marble (Ziarat white) {{$timestamp}}', category: 'Marble', unit: 'sqft', currentPrice: '650', supplier: 'Local quarry' }, expect: 201,
    extra: ['pm.test("custom, category normalised", function () { const i = pm.response.json(); pm.expect(i.isCustom).to.equal(true); pm.expect(i.category).to.equal("MARBLE"); });', 'pm.collectionVariables.set("customMaterialId", pm.response.json().id);'] }),
  test('Add duplicate material', 'POST', '/catalog', { auth: 'engineer1Token', body: { name: 'Cement (50 kg bag)', category: 'CEMENT', unit: 'bag', currentPrice: 1 }, expect: 409 }),
  test('Edit material price via PATCH is refused', 'PATCH', '/catalog/{{customMaterialId}}', { auth: 'engineer1Token', body: { currentPrice: 1 }, expect: 400 }),
  test('Edit material supplier', 'PATCH', '/catalog/{{customMaterialId}}', { auth: 'engineer1Token', body: { supplier: 'New supplier' }, expect: 200 }),
  test('Change price as CLIENT', 'PUT', '/catalog/{{cementId}}/price', { auth: 'client1Token', body: { price: 1500 }, expect: 403 }),
  test('Change price invalid', 'PUT', '/catalog/{{cementId}}/price', { auth: 'engineer1Token', body: { price: 'cheap' }, expect: 400 }),
  test('Change price unknown material', 'PUT', '/catalog/00000000-0000-4000-8000-999999999999/price', { auth: 'engineer1Token', body: { price: 10 }, expect: 404 }),
  test('Change cement price 1400 -> 1450', 'PUT', '/catalog/{{cementId}}/price', { auth: 'engineer1Token', body: { price: 1450, reason: 'Postman' }, expect: 200,
    extra: ['pm.test("previous vs new, project draft line re-priced", function () { const b = pm.response.json(); pm.expect(Number(b.previousPrice)).to.equal(1400); pm.expect(Number(b.newPrice)).to.equal(1450); const p = b.projects.find(function (x) { return x.projectId === pm.variables.get("project1"); }); pm.expect(p.linesChanged).to.equal(1); });'] }),
  test('Same price again is a no-op', 'PUT', '/catalog/{{cementId}}/price', { auth: 'engineer1Token', body: { price: '1450.00' }, expect: 200,
    extra: ['pm.test("unchanged", function () { pm.expect(pm.response.json().unchanged).to.equal(true); });'] }),
  test('Price history records the change', 'GET', '/catalog/{{cementId}}/history', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("newest history row has who and why", function () { const h = pm.response.json().history; pm.expect(h.length).to.equal(3); pm.expect(Number(h[0].oldPrice)).to.equal(1400); pm.expect(Number(h[0].newPrice)).to.equal(1450); pm.expect(h[0].changedBy).to.equal("Engineer One"); pm.expect(h[0].reason).to.equal("Postman"); });'] }),
  test('Project prices as owner CLIENT', 'GET', '/projects/{{project1}}/prices', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("cement follows the catalog", function () { const c = pm.response.json().find(function (i) { return i.id === pm.collectionVariables.get("cementId"); }); pm.expect(c.priceSource).to.equal("CATALOG"); pm.expect(Number(c.effectivePrice)).to.equal(1450); });'] }),
  test('Project prices as other CLIENT', 'GET', '/projects/{{project1}}/prices', { auth: 'client2Token', expect: 404 }),
  test('Override price as CLIENT', 'PUT', '/projects/{{project1}}/prices/{{cementId}}', { auth: 'client1Token', body: { price: 1300 }, expect: 403 }),
  test('Override price as unassigned ENGINEER', 'PUT', '/projects/{{project1}}/prices/{{cementId}}', { auth: 'engineer2Token', body: { price: 1300 }, expect: 404 }),
  test('Override price invalid', 'PUT', '/projects/{{project1}}/prices/{{cementId}}', { auth: 'engineer1Token', body: { price: -3 }, expect: 400 }),
  test('Override cement price for project1', 'PUT', '/projects/{{project1}}/prices/{{cementId}}', { auth: 'engineer1Token', body: { price: 1380 }, expect: 200,
    extra: ['pm.test("the project line is re-priced", function () { pm.expect(pm.response.json().linesChanged).to.equal(1); });'] }),
  test('Override does not change the global price', 'GET', '/catalog?q=Cement', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("catalog still 1450", function () { const c = pm.response.json().find(function (i) { return i.id === pm.collectionVariables.get("cementId"); }); pm.expect(Number(c.currentPrice)).to.equal(1450); });'] }),
  test('Project prices show the override', 'GET', '/projects/{{project1}}/prices', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("override applies", function () { const c = pm.response.json().find(function (i) { return i.id === pm.collectionVariables.get("cementId"); }); pm.expect(c.priceSource).to.equal("OVERRIDE"); pm.expect(Number(c.effectivePrice)).to.equal(1380); });'] }),
  test('Remove the project override', 'DELETE', '/projects/{{project1}}/prices/{{cementId}}', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("line back on the catalog price", function () { pm.expect(pm.response.json().linesChanged).to.equal(1); });'] }),
  test('Price impact with nothing finalized', 'GET', '/projects/{{project1}}/prices/impact', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("null impact", function () { pm.expect(pm.response.json().impact).to.equal(null); });'] }),
  test('Estimation rules as CLIENT', 'GET', '/estimation-rules', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("rules listed, client cannot edit", function () { const b = pm.response.json(); pm.expect(b.rules.length).to.be.at.least(40); pm.expect(b.canEdit).to.equal(false); });'] }),
  test('Edit rule as ENGINEER', 'PUT', '/estimation-rules/SQFT_PER_MARLA', { auth: 'engineer1Token', body: { value: 225 }, expect: 403 }),
  test('Edit rule invalid value', 'PUT', '/estimation-rules/SQFT_PER_MARLA', { auth: 'adminToken', body: { value: 'big' }, expect: 400 }),
  test('Edit divisor rule to zero', 'PUT', '/estimation-rules/PAINT_COVERAGE_SQFT_PER_LITRE', { auth: 'adminToken', body: { value: 0 }, expect: 400 }),
  test('Edit unknown rule', 'PUT', '/estimation-rules/NOPE', { auth: 'adminToken', body: { value: 1 }, expect: 404 }),
  test('Edit rule as ADMIN', 'PUT', '/estimation-rules/SQFT_PER_MARLA', { auth: 'adminToken', body: { value: 225 }, expect: 200,
    extra: ['pm.test("saved", function () { pm.expect(Number(pm.response.json().value)).to.equal(225); });'] }),
  test('Restore rule as ADMIN', 'PUT', '/estimation-rules/SQFT_PER_MARLA', { auth: 'adminToken', body: { value: '272.25' }, expect: 200 }),
];
folders.push({ name: '14 Catalog & prices', item: catalogItems });

// ---------------------------------------------------------------------------
// Estimate wizard inputs: land, building, floors, rooms, walls, structure
// ---------------------------------------------------------------------------
const inputItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  inputItems.push(test(`Estimate inputs as ${label}`, 'GET', '/projects/{{project1}}/estimate/inputs', { auth: tok, expect: code }));
});
inputItems.push(
  test('Inputs include the three phases with tasks', 'GET', '/projects/{{project1}}/estimate/inputs', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("phases + tasks, editable", function () { const b = pm.response.json(); pm.expect(b.phases.map(function (p) { return p.type; })).to.eql(["ARCHITECTURE_PLANNING","GREY_STRUCTURE","FINISHING"]); pm.expect(b.phases[1].tasks.length).to.be.above(3); pm.expect(b.capabilities.editEstimate).to.equal(true); pm.expect(b.capabilities.setClientBudget).to.equal(false); });'] }),
  test('Save land as CLIENT', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'client1Token', body: { plotAreaInput: 10 }, expect: 403 }),
  test('Save land invalid number', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'engineer1Token', body: { plotAreaInput: 'ten' }, expect: 400 }),
  test('Save land negative', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'engineer1Token', body: { coveredAreaSqft: -1 }, expect: 400 }),
  test('Save land bad unit', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'engineer1Token', body: { plotAreaUnit: 'ACRE' }, expect: 400 }),
  test('Save land: 10 marla', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'engineer1Token', body: { plotAreaInput: 10, plotAreaUnit: 'MARLA', numberOfFloors: 2, coveredAreaSqft: 2200, hasBasement: false }, expect: 200,
    extra: ['pm.test("canonical sq ft from the marla rule", function () { pm.expect(Number(pm.response.json().plotAreaSqft)).to.equal(2722.5); });'] }),
  test('Save land partial update keeps other fields', 'PUT', '/projects/{{project1}}/estimate/land', { auth: 'engineer1Token', body: { plotAreaUnit: 'KANAL', plotAreaInput: 1 }, expect: 200,
    extra: ['pm.test("1 kanal = 5445 sq ft, floors kept", function () { const l = pm.response.json(); pm.expect(Number(l.plotAreaSqft)).to.equal(5445); pm.expect(l.numberOfFloors).to.equal(2); });'] }),
  test('Project moved to DRAFT estimation', 'GET', '/projects/{{project1}}/estimate/inputs', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("DRAFT", function () { pm.expect(pm.response.json().project.estimationStatus).to.equal("DRAFT"); });'] }),
  test('Save building counts and custom spaces', 'PUT', '/projects/{{project1}}/estimate/building', { auth: 'engineer1Token', body: { buildingType: 'RESIDENTIAL_HOUSE', scope: 'COMPLETE', bedrooms: 4, bathrooms: 5, customSpaces: [{ name: 'Prayer room', quantity: 1 }] }, expect: 200 }),
  test('Save building bad count', 'PUT', '/projects/{{project1}}/estimate/building', { auth: 'engineer1Token', body: { bedrooms: 2.5 }, expect: 400 }),
  test('Save building bad custom space', 'PUT', '/projects/{{project1}}/estimate/building', { auth: 'engineer1Token', body: { customSpaces: [{ name: '', quantity: 1 }] }, expect: 400 }),
  test('Add ground floor', 'POST', '/projects/{{project1}}/estimate/floors', { auth: 'engineer1Token', body: { name: 'Ground floor', level: 0, areaSqft: 1100 }, expect: 201,
    extra: ['pm.collectionVariables.set("floorId", pm.response.json().id);'] }),
  test('Add duplicate floor level', 'POST', '/projects/{{project1}}/estimate/floors', { auth: 'engineer1Token', body: { name: 'Again', level: 0 }, expect: 409 }),
  test('Add room as CLIENT', 'POST', '/projects/{{project1}}/estimate/rooms', { auth: 'client1Token', body: { name: 'X' }, expect: 403 }),
  test('Add room missing name', 'POST', '/projects/{{project1}}/estimate/rooms', { auth: 'engineer1Token', body: { lengthFt: 10 }, expect: 400 }),
  test('Add room with floor from another project', 'POST', '/projects/{{project1}}/estimate/rooms', { auth: 'adminToken', body: { name: 'X', floorId: '00000000-0000-4000-8000-999999999999' }, expect: 400 }),
  test('Add room with dimensions', 'POST', '/projects/{{project1}}/estimate/rooms', { auth: 'engineer1Token', body: { name: 'Master bedroom', type: 'BEDROOM', floorId: '{{floorId}}', lengthFt: 12, widthFt: 10, heightFt: 10, doorCount: 1, doorWidthFt: 3, doorHeightFt: 7, windowCount: 2, windowWidthFt: 4, windowHeightFt: 4 }, expect: 201,
    extra: ['pm.test("metrics computed on the server", function () { const m = pm.response.json().metrics; pm.expect(Number(m.floorArea)).to.equal(120); pm.expect(Number(m.netWallArea)).to.equal(387); pm.expect(Number(m.paintArea)).to.equal(507); pm.expect(Number(m.volume)).to.equal(1200); });',
      'pm.collectionVariables.set("roomId", pm.response.json().id);'] }),
  test('Add room with only a name (partial info)', 'POST', '/projects/{{project1}}/estimate/rooms', { auth: 'engineer1Token', body: { name: 'Store' }, expect: 201,
    extra: ['pm.test("metrics are null, not zero", function () { pm.expect(pm.response.json().metrics.floorArea).to.equal(null); });'] }),
  test('Update room dimension', 'PATCH', '/projects/{{project1}}/estimate/rooms/{{roomId}}', { auth: 'engineer1Token', body: { lengthFt: 14 }, expect: 200,
    extra: ['pm.test("recomputed", function () { pm.expect(Number(pm.response.json().metrics.floorArea)).to.equal(140); });'] }),
  test('Update room invalid', 'PATCH', '/projects/{{project1}}/estimate/rooms/{{roomId}}', { auth: 'engineer1Token', body: { doorCount: -1 }, expect: 400 }),
  test('Update room via another project', 'PATCH', '/projects/{{project2}}/estimate/rooms/{{roomId}}', { auth: 'adminToken', body: { lengthFt: 1 }, expect: 404 }),
  test('Update room as unassigned ENGINEER', 'PATCH', '/projects/{{project1}}/estimate/rooms/{{roomId}}', { auth: 'engineer2Token', body: { lengthFt: 1 }, expect: 404 }),
  test('Duplicate room', 'POST', '/projects/{{project1}}/estimate/rooms/{{roomId}}/duplicate', { auth: 'engineer1Token', expect: 201,
    extra: ['pm.test("copy keeps dimensions", function () { const r = pm.response.json(); pm.expect(r.name).to.include("(copy)"); pm.expect(Number(r.metrics.floorArea)).to.equal(140); });', 'pm.collectionVariables.set("roomCopyId", pm.response.json().id);'] }),
  test('Delete duplicated room', 'DELETE', '/projects/{{project1}}/estimate/rooms/{{roomCopyId}}', { auth: 'engineer1Token', expect: 204 }),
  test('Delete room again', 'DELETE', '/projects/{{project1}}/estimate/rooms/{{roomCopyId}}', { auth: 'engineer1Token', expect: 404 }),
  test('Add wall missing dimensions', 'POST', '/projects/{{project1}}/estimate/walls', { auth: 'engineer1Token', body: { name: 'W' }, expect: 400 }),
  test('Add wall zero thickness', 'POST', '/projects/{{project1}}/estimate/walls', { auth: 'engineer1Token', body: { name: 'W', lengthFt: 10, heightFt: 10, thicknessIn: 0 }, expect: 400 }),
  test('Add external wall', 'POST', '/projects/{{project1}}/estimate/walls', { auth: 'engineer1Token', body: { name: 'North wall', kind: 'EXTERNAL', lengthFt: 20, heightFt: 10, thicknessIn: 9, openingsAreaSqft: 21 }, expect: 201,
    extra: ['pm.test("area, deduction, volume", function () { const m = pm.response.json().metrics; pm.expect(Number(m.grossArea)).to.equal(200); pm.expect(Number(m.netArea)).to.equal(179); pm.expect(Number(m.volume)).to.equal(134.25); });'] }),
  test('Add structure bad type', 'POST', '/projects/{{project1}}/estimate/structure', { auth: 'engineer1Token', body: { type: 'TOWER', name: 'X' }, expect: 400 }),
  test('Add columns', 'POST', '/projects/{{project1}}/estimate/structure', { auth: 'engineer1Token', body: { type: 'COLUMN', name: 'Columns C1', count: 12, lengthFt: 1, widthFt: 1.5, depthFt: 10 }, expect: 201,
    extra: ['pm.test("volume = count x L x W x D", function () { pm.expect(Number(pm.response.json().volumeCft)).to.equal(180); });'] }),
  test('Settings: wizard step', 'PATCH', '/projects/{{project1}}/estimate/settings', { auth: 'engineer1Token', body: { wizardStep: 4 }, expect: 200 }),
  test('Settings: bad step', 'PATCH', '/projects/{{project1}}/estimate/settings', { auth: 'engineer1Token', body: { wizardStep: 12 }, expect: 400 }),
  test('Settings: contingency as CLIENT', 'PATCH', '/projects/{{project1}}/estimate/settings', { auth: 'client1Token', body: { contingencyPct: 10 }, expect: 403 }),
  test('Settings: contingency over 100', 'PATCH', '/projects/{{project1}}/estimate/settings', { auth: 'engineer1Token', body: { contingencyPct: 120 }, expect: 400 }),
);
folders.push({ name: '15 Estimate inputs', item: inputItems });

// ---------------------------------------------------------------------------
// BOQ lines, suggested BOQ, labor / equipment / other costs, phases
// ---------------------------------------------------------------------------
const boqItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  boqItems.push(test(`BOQ as ${label}`, 'GET', '/projects/{{project1}}/boq', { auth: tok, expect: code }));
});
boqItems.push(
  test('BOQ lists phases and the seeded catalog line', 'GET', '/projects/{{project1}}/boq', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("phases + seeded line + server totals", function () { const b = pm.response.json(); pm.expect(b.phases.length).to.equal(3); const greyId = b.phases.find(function (p) { return p.type === "GREY_STRUCTURE"; }).id; pm.collectionVariables.set("greyPhaseId", greyId); pm.collectionVariables.set("finishPhaseId", b.phases.find(function (p) { return p.type === "FINISHING"; }).id); const line = b.items.find(function (i) { return i.id === pm.variables.get("boqCement"); }); pm.expect(line.catalogItemId).to.equal(pm.collectionVariables.get("cementId")); pm.expect(Number(b.totals.subtotal)).to.equal(Number(line.amount)); });'] }),
  test('Add BOQ line as CLIENT', 'POST', '/projects/{{project1}}/boq', { auth: 'client1Token', body: { phaseId: '{{greyPhaseId}}', category: 'OTHER', name: 'X', unit: 'lot', quantity: 1, rate: 1 }, expect: 403 }),
  test('Add BOQ line without rate or catalog item', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'OTHER', name: 'X', unit: 'lot', quantity: 1 }, expect: 400 }),
  test('Add BOQ line with another project phase', 'POST', '/projects/{{project1}}/boq', { auth: 'adminToken', body: { phaseId: '00000000-0000-4000-8000-999999999999', category: 'OTHER', name: 'X', unit: 'lot', quantity: 1, rate: 1 }, expect: 400 }),
  test('Add BOQ line negative quantity', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'OTHER', name: 'X', unit: 'lot', quantity: -1, rate: 1 }, expect: 400 }),
  test('Add BOQ line wastage over 100%', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'OTHER', name: 'X', unit: 'lot', quantity: 1, rate: 1, wastagePct: 150 }, expect: 400 }),
  test('Add BOQ line bad category', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: '<script>', name: 'X', unit: 'lot', quantity: 1, rate: 1 }, expect: 400 }),
  test('Add custom BOQ line (custom category)', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'Site office', name: 'Temporary site office', unit: 'lot', quantity: 1, rate: '50000', supplier: 'Local' }, expect: 201,
    extra: ['pm.test("amount + custom category normalised", function () { const b = pm.response.json(); pm.expect(Number(b.item.amount)).to.equal(50000); pm.expect(b.item.category).to.equal("SITE_OFFICE"); pm.expect(b.item.source).to.equal("MANUAL"); pm.expect(b.totals).to.have.property("grandTotal"); });', 'pm.collectionVariables.set("boqManualId", pm.response.json().item.id);'] }),
  test('Add catalog line (rate follows catalog)', 'POST', '/projects/{{project1}}/boq', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', catalogItemId: '{{cementId}}', category: 'CEMENT', name: 'Cement - plinth', unit: 'bag', quantity: 10, wastagePct: 5 }, expect: 201,
    extra: ['pm.test("rate = catalog price, unlocked, wastage applied once", function () { const i = pm.response.json().item; pm.expect(Number(i.rate)).to.equal(1450); pm.expect(i.rateLocked).to.equal(false); pm.expect(Number(i.totalQuantity)).to.equal(10.5); pm.expect(Number(i.amount)).to.equal(15225); });', 'pm.collectionVariables.set("boqCatalogId", pm.response.json().item.id);'] }),
  test('Typing a rate locks it', 'PATCH', '/projects/{{project1}}/boq/{{boqCatalogId}}', { auth: 'engineer1Token', body: { rate: 1500 }, expect: 200,
    extra: ['pm.test("locked at 1500", function () { const i = pm.response.json().item; pm.expect(i.rateLocked).to.equal(true); pm.expect(Number(i.amount)).to.equal(15750); });'] }),
  test('Back to the catalog price', 'PATCH', '/projects/{{project1}}/boq/{{boqCatalogId}}', { auth: 'engineer1Token', body: { rateLocked: false }, expect: 200,
    extra: ['pm.test("unlocked at 1450", function () { const i = pm.response.json().item; pm.expect(i.rateLocked).to.equal(false); pm.expect(Number(i.rate)).to.equal(1450); });'] }),
  test('Edit quantity recomputes on the server', 'PATCH', '/projects/{{project1}}/boq/{{boqCatalogId}}', { auth: 'engineer1Token', body: { quantity: '20' }, expect: 200,
    extra: ['pm.test("21 bags x 1450", function () { pm.expect(Number(pm.response.json().item.amount)).to.equal(30450); });'] }),
  test('Edit BOQ line empty name', 'PATCH', '/projects/{{project1}}/boq/{{boqCatalogId}}', { auth: 'engineer1Token', body: { name: '' }, expect: 400 }),
  test('Edit BOQ line via another project', 'PATCH', '/projects/{{project2}}/boq/{{boqCatalogId}}', { auth: 'adminToken', body: { quantity: 1 }, expect: 404 }),
  test('Duplicate BOQ line', 'POST', '/projects/{{project1}}/boq/{{boqCatalogId}}/duplicate', { auth: 'engineer1Token', expect: 201,
    extra: ['pm.test("manual copy", function () { const i = pm.response.json().item; pm.expect(i.source).to.equal("MANUAL"); pm.expect(i.name).to.include("(copy)"); });', 'pm.collectionVariables.set("boqCopyId", pm.response.json().item.id);'] }),
  test('Delete duplicated line', 'DELETE', '/projects/{{project1}}/boq/{{boqCopyId}}', { auth: 'engineer1Token', expect: 200 }),
  test('Delete it again', 'DELETE', '/projects/{{project1}}/boq/{{boqCopyId}}', { auth: 'engineer1Token', expect: 404 }),
  // Suggested BOQ (project1 has a room, an external wall and columns from folder 15)
  test('Suggestions preview as CLIENT (read-only)', 'GET', '/projects/{{project1}}/boq/suggestions', { auth: 'client1Token', expect: 200 }),
  test('Suggestions from walls, rooms and structure', 'GET', '/projects/{{project1}}/boq/suggestions', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("new masonry, paint, approximate steel; priced from the catalog", function () { const plan = pm.response.json().plan; const p = plan.find(function (x) { return x.generationKey === "gen:masonry:bricks"; }); pm.expect(p.action).to.equal("NEW"); pm.expect(p.catalogItemName).to.include("Bricks"); const steel = plan.find(function (x) { return x.generationKey === "gen:steel"; }); pm.expect(steel.isApproximate).to.equal(true); pm.expect(Number(steel.quantity)).to.equal(810); pm.expect(plan.find(function (x) { return x.generationKey === "gen:paint"; }).action).to.equal("NEW"); });'] }),
  test('Apply suggestions as CLIENT', 'POST', '/projects/{{project1}}/boq/suggestions/apply', { auth: 'client1Token', body: { accept: [] }, expect: 403 }),
  test('Apply unknown suggestion', 'POST', '/projects/{{project1}}/boq/suggestions/apply', { auth: 'engineer1Token', body: { accept: [{ generationKey: 'gen:nope' }] }, expect: 400 }),
  test('Apply suggestions (paint quantity edited)', 'POST', '/projects/{{project1}}/boq/suggestions/apply', { auth: 'engineer1Token',
    body: { accept: [{ generationKey: 'gen:masonry:bricks' }, { generationKey: 'gen:masonry:cement' }, { generationKey: 'gen:masonry:sand' }, { generationKey: 'gen:paint', quantity: '99' }, { generationKey: 'gen:steel' }, { generationKey: 'gen:flooring:tiles' }] }, expect: 200,
    extra: ['pm.test("six created", function () { pm.expect(pm.response.json().result.created).to.equal(6); });'] }),
  test('Re-plan: edited paint kept, others unchanged', 'GET', '/projects/{{project1}}/boq/suggestions', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("KEPT / UNCHANGED / NEW", function () { const plan = pm.response.json().plan; const a = function (k) { return plan.find(function (x) { return x.generationKey === k; }).action; }; pm.expect(a("gen:paint")).to.equal("KEPT"); pm.expect(a("gen:masonry:bricks")).to.equal("UNCHANGED"); pm.expect(a("gen:plaster:cement")).to.equal("NEW"); });'] }),
  test('Editing a generated line marks it overridden', 'GET', '/projects/{{project1}}/boq', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("bricks line found", function () { const i = pm.response.json().items.find(function (x) { return x.generationKey === "gen:masonry:bricks"; }); pm.expect(i.source).to.equal("RULE_GENERATED"); pm.expect(i.isOverridden).to.equal(false); pm.collectionVariables.set("boqBricksId", i.id); });'] }),
  test('Override bricks quantity', 'PATCH', '/projects/{{project1}}/boq/{{boqBricksId}}', { auth: 'engineer1Token', body: { quantity: 2000 }, expect: 200,
    extra: ['pm.test("isOverridden", function () { pm.expect(pm.response.json().item.isOverridden).to.equal(true); });'] }),
  test('Regenerating never touches the overridden line', 'POST', '/projects/{{project1}}/boq/suggestions/apply', { auth: 'engineer1Token', body: { accept: [{ generationKey: 'gen:masonry:bricks' }, { generationKey: 'gen:paint' }] }, expect: 200,
    extra: ['pm.test("both kept", function () { pm.expect(pm.response.json().result.kept).to.equal(2); });'] }),
  test('Bricks still at the user quantity', 'GET', '/projects/{{project1}}/boq', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("2000", function () { const i = pm.response.json().items.find(function (x) { return x.id === pm.collectionVariables.get("boqBricksId"); }); pm.expect(Number(i.quantity)).to.equal(2000); });'] }),
  // Costs
  test('Costs as other CLIENT', 'GET', '/projects/{{project1}}/costs', { auth: 'client2Token', expect: 404 }),
  test('Costs as owner CLIENT', 'GET', '/projects/{{project1}}/costs', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("read-only for client", function () { pm.expect(pm.response.json().capabilities.editEstimate).to.equal(false); });'] }),
  test('Add labor as CLIENT', 'POST', '/projects/{{project1}}/costs/labor', { auth: 'client1Token', body: { phaseId: '{{greyPhaseId}}', trade: 'MASON', workers: 1, dailyWage: 1, days: 1 }, expect: 403 }),
  test('Add labor fractional workers', 'POST', '/projects/{{project1}}/costs/labor', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', trade: 'MASON', workers: 2.5, dailyWage: 1500, days: 10 }, expect: 400 }),
  test('Add labor bad trade', 'POST', '/projects/{{project1}}/costs/labor', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', trade: 'WIZARD', workers: 2, dailyWage: 1500, days: 10 }, expect: 400 }),
  test('Add labor', 'POST', '/projects/{{project1}}/costs/labor', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', trade: 'MASON', description: 'Brickwork', workers: 4, dailyWage: 1500, days: 10 }, expect: 201,
    extra: ['pm.test("total = 4 x 1500 x 10", function () { pm.expect(Number(pm.response.json().item.total)).to.equal(60000); });', 'pm.collectionVariables.set("laborId", pm.response.json().item.id);'] }),
  test('Edit labor days', 'PATCH', '/projects/{{project1}}/costs/labor/{{laborId}}', { auth: 'engineer1Token', body: { days: '12.5' }, expect: 200,
    extra: ['pm.test("total recomputed", function () { pm.expect(Number(pm.response.json().item.total)).to.equal(75000); });'] }),
  test('Edit labor as unassigned ENGINEER', 'PATCH', '/projects/{{project1}}/costs/labor/{{laborId}}', { auth: 'engineer2Token', body: { days: 1 }, expect: 404 }),
  test('Add equipment (purchase)', 'POST', '/projects/{{project1}}/costs/equipment', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', name: 'Water pump', mode: 'PURCHASE', quantity: 2, fixedPrice: 18000 }, expect: 201,
    extra: ['pm.test("2 x 18000", function () { pm.expect(Number(pm.response.json().item.total)).to.equal(36000); });'] }),
  test('Add equipment (rental)', 'POST', '/projects/{{project1}}/costs/equipment', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', name: 'Concrete mixer', mode: 'RENTAL', quantity: 1, durationDays: 10, dailyRate: 3500 }, expect: 201,
    extra: ['pm.test("1 x 10 x 3500", function () { pm.expect(Number(pm.response.json().item.total)).to.equal(35000); });', 'pm.collectionVariables.set("equipmentId", pm.response.json().item.id);'] }),
  test('Delete equipment', 'DELETE', '/projects/{{project1}}/costs/equipment/{{equipmentId}}', { auth: 'engineer1Token', expect: 200 }),
  test('Add other expense bad category', 'POST', '/projects/{{project1}}/costs/expenses', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'BRIBES', description: 'X', amount: 1 }, expect: 400 }),
  test('Add other expense', 'POST', '/projects/{{project1}}/costs/expenses', { auth: 'engineer1Token', body: { phaseId: '{{greyPhaseId}}', category: 'TRANSPORTATION', description: 'Material transport', amount: '25000' }, expect: 201,
    extra: ['pm.test("transport bucket in totals", function () { pm.expect(Number(pm.response.json().totals.transportTotal)).to.be.at.least(25000); });'] }),
  test('Set phase allocation', 'PATCH', '/projects/{{project1}}/costs/phases/{{greyPhaseId}}', { auth: 'engineer1Token', body: { allocatedBudget: '400000', status: 'IN_PROGRESS' }, expect: 200 }),
  test('Set phase status invalid', 'PATCH', '/projects/{{project1}}/costs/phases/{{greyPhaseId}}', { auth: 'engineer1Token', body: { status: 'DONE' }, expect: 400 }),
  test('Set phase as CLIENT', 'PATCH', '/projects/{{project1}}/costs/phases/{{greyPhaseId}}', { auth: 'client1Token', body: { status: 'COMPLETED' }, expect: 403 }),
  test('Add custom phase task', 'POST', '/projects/{{project1}}/costs/phases/{{finishPhaseId}}/tasks', { auth: 'engineer1Token', body: { name: 'Solar panels' }, expect: 201,
    extra: ['pm.collectionVariables.set("taskId", pm.response.json().id);'] }),
  test('Tick task done', 'PATCH', '/projects/{{project1}}/costs/phases/{{finishPhaseId}}/tasks/{{taskId}}', { auth: 'engineer1Token', body: { isDone: true }, expect: 200 }),
  test('Delete task', 'DELETE', '/projects/{{project1}}/costs/phases/{{finishPhaseId}}/tasks/{{taskId}}', { auth: 'engineer1Token', expect: 204 }),
  test('Working totals: contingency applied once', 'GET', '/projects/{{project1}}/boq', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("grand = subtotal + contingency + tax", function () { const t = pm.response.json().totals; const sum = Number(t.subtotal) + Number(t.contingencyAmount) + Number(t.taxAmount); pm.expect(Math.abs(sum - Number(t.grandTotal))).to.be.below(0.01); pm.expect(Math.abs(Number(t.contingencyAmount) - Number(t.subtotal) * Number(t.contingencyPct) / 100)).to.be.below(0.01); });'] }),
);
folders.push({ name: '16 BOQ & costs', item: boqItems });

// ---------------------------------------------------------------------------
// Estimate versions: generate, finalize, revisions, diffs; two budgets
// ---------------------------------------------------------------------------
const versionItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  versionItems.push(test(`Versions as ${label}`, 'GET', '/projects/{{project1}}/versions', { auth: tok, expect: code }));
});
versionItems.push(
  test('Generate estimate as CLIENT', 'POST', '/projects/{{project1}}/versions/generate', { auth: 'client1Token', body: {}, expect: 403 }),
  test('Generate estimate on an empty project', 'POST', '/projects/{{project2}}/versions/generate', { auth: 'adminToken', body: {}, expect: 400 }),
  test('Generate draft v1 as ENGINEER', 'POST', '/projects/{{project1}}/versions/generate', { auth: 'engineer1Token', body: {}, expect: 201,
    extra: ['pm.test("draft v1", function () { const v = pm.response.json(); pm.expect(v.status).to.equal("DRAFT"); pm.expect(v.versionNumber).to.equal(1); pm.expect(Number(v.estimatedTotal)).to.be.above(0); });', 'pm.collectionVariables.set("v1", pm.response.json().id); pm.collectionVariables.set("v1Total", pm.response.json().estimatedTotal);'] }),
  test('Regenerate refreshes the same draft', 'POST', '/projects/{{project1}}/versions/generate', { auth: 'engineer1Token', body: {}, expect: 201,
    extra: ['pm.test("still v1", function () { pm.expect(pm.response.json().id).to.equal(pm.collectionVariables.get("v1")); });'] }),
  test('Draft total equals the working total', 'GET', '/projects/{{project1}}/versions', { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("same figure from one engine", function () { const b = pm.response.json(); const d = b.versions.find(function (v) { return v.status === "DRAFT"; }); pm.expect(Number(d.estimatedTotal)).to.equal(Number(b.working.grandTotal)); pm.expect(b.capabilities.finalizeEstimate).to.equal(false); });'] }),
  test('Finalize as ENGINEER (admin only)', 'POST', '/projects/{{project1}}/versions/{{v1}}/finalize', { auth: 'engineer1Token', expect: 403 }),
  test('Finalize as CLIENT', 'POST', '/projects/{{project1}}/versions/{{v1}}/finalize', { auth: 'client1Token', expect: 403 }),
  test('Finalize v1 as ADMIN', 'POST', '/projects/{{project1}}/versions/{{v1}}/finalize', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("finalized", function () { const v = pm.response.json(); pm.expect(v.status).to.equal("FINALIZED"); pm.expect(v.finalizedAt).to.be.a("string"); pm.collectionVariables.set("v1Total", v.estimatedTotal); });'] }),
  test('Finalize v1 again', 'POST', '/projects/{{project1}}/versions/{{v1}}/finalize', { auth: 'adminToken', expect: 409 }),
  test('Discard a finalized version', 'DELETE', '/projects/{{project1}}/versions/{{v1}}', { auth: 'adminToken', expect: 409 }),
  test('Budget overview uses the finalized estimate', 'GET', '/projects/{{project1}}/budget', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("estimate vs client budget, never synced", function () { const b = pm.response.json(); pm.expect(b.estimateIsDraft).to.equal(false); pm.expect(Number(b.estimatedTotal)).to.equal(Number(pm.collectionVariables.get("v1Total"))); pm.expect(Number(b.clientBudget)).to.equal(500000); pm.expect(Number(b.difference)).to.equal(500000 - Number(b.estimatedTotal)); pm.expect(Number(b.potentialOverBudget)).to.equal(Math.max(0, Number(b.estimatedTotal) - 500000)); });'] }),
  test('Project shows FINALIZED estimation', 'GET', '/projects/{{project1}}', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("estimatedBudget from v1", function () { const p = pm.response.json(); pm.expect(p.estimationStatus).to.equal("FINALIZED"); pm.expect(Number(p.estimatedBudget)).to.equal(Number(pm.collectionVariables.get("v1Total"))); pm.expect(p.estimatedBudgetIsDraft).to.equal(false); });'] }),
  test('A revision needs a reason', 'POST', '/projects/{{project1}}/versions/generate', { auth: 'engineer1Token', body: {}, expect: 400 }),
  // Cement price change: finalized v1 must stay untouched.
  test('Change cement price 1450 -> 1500', 'PUT', '/catalog/{{cementId}}/price', { auth: 'adminToken', body: { price: 1500, reason: 'Market increase' }, expect: 200,
    extra: ['pm.test("finalized impact reported, no draft touched", function () { const p = pm.response.json().projects.find(function (x) { return x.projectId === pm.variables.get("project1"); }); pm.expect(p.draft).to.equal(null); pm.expect(Number(p.finalizedImpact.finalizedTotal)).to.equal(Number(pm.collectionVariables.get("v1Total"))); pm.expect(Number(p.finalizedImpact.delta)).to.be.above(0); });'] }),
  test('Finalized v1 is unchanged after the price change', 'GET', '/projects/{{project1}}/versions/{{v1}}', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("same total, old cement rate in snapshot", function () { const v = pm.response.json(); pm.expect(v.estimatedTotal).to.equal(pm.collectionVariables.get("v1Total")); const cement = v.snapshot.items.find(function (i) { return i.id === pm.variables.get("boqCement"); }); pm.expect(Number(cement.rate)).to.equal(1450); });'] }),
  test('Price impact banner data', 'GET', '/projects/{{project1}}/prices/impact', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("cement lines listed as changed", function () { const i = pm.response.json().impact; pm.expect(i.versionNumber).to.equal(1); pm.expect(i.changedItems.length).to.be.at.least(2); pm.expect(Number(i.changedItems[0].currentRate)).to.equal(1500); });'] }),
  test('Create revision with current prices', 'POST', '/projects/{{project1}}/versions/revision-current-prices', { auth: 'engineer1Token', expect: 201,
    extra: ['pm.test("draft v2 with a reason", function () { const v = pm.response.json(); pm.expect(v.versionNumber).to.equal(2); pm.expect(v.status).to.equal("DRAFT"); pm.expect(v.reason).to.include("current material prices"); pm.expect(Number(v.estimatedTotal)).to.be.above(Number(pm.collectionVariables.get("v1Total"))); });', 'pm.collectionVariables.set("v2", pm.response.json().id);'] }),
  test('Diff v1 -> v2 shows the cause', 'GET', '/projects/{{project1}}/versions/diff?from={{v1}}&to={{v2}}', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("difference driven by cement price", function () { const d = pm.response.json(); pm.expect(Number(d.difference)).to.be.above(0); pm.expect(d.categories[0].category).to.equal("CEMENT"); const top = d.items[0]; pm.expect(top.cause).to.equal("RATE"); pm.expect(Number(top.previousRate)).to.equal(1450); pm.expect(Number(top.revisedRate)).to.equal(1500); });'] }),
  test('Finalize v2 supersedes v1', 'POST', '/projects/{{project1}}/versions/{{v2}}/finalize', { auth: 'adminToken', expect: 200 }),
  test('Version timeline', 'GET', '/projects/{{project1}}/versions', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("v2 finalized, v1 superseded, authors named", function () { const vs = pm.response.json().versions; pm.expect(vs[0].status).to.equal("FINALIZED"); pm.expect(vs[1].status).to.equal("SUPERSEDED"); pm.expect(vs[0].createdBy).to.equal("Engineer One"); pm.expect(vs[0].finalizedBy).to.equal("Admin User"); pm.expect(pm.response.json().priceImpact.delta).to.equal("0"); });'] }),
  test('Superseded v1 still unchanged', 'GET', '/projects/{{project1}}/versions/{{v1}}', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("v1 total frozen", function () { pm.expect(pm.response.json().estimatedTotal).to.equal(pm.collectionVariables.get("v1Total")); });'] }),
  test('Start revision v3', 'POST', '/projects/{{project1}}/versions/generate', { auth: 'engineer1Token', body: { reason: 'Trying an option' }, expect: 201,
    extra: ['pm.collectionVariables.set("v3", pm.response.json().id);'] }),
  test('Discard draft v3 as CLIENT', 'DELETE', '/projects/{{project1}}/versions/{{v3}}', { auth: 'client1Token', expect: 403 }),
  test('Discard draft v3', 'DELETE', '/projects/{{project1}}/versions/{{v3}}', { auth: 'engineer1Token', expect: 204 }),
  test('Version from another project', 'GET', '/projects/{{project2}}/versions/{{v1}}', { auth: 'adminToken', expect: 404 }),
);
folders.push({ name: '17 Estimate versions', item: versionItems });

// ---------------------------------------------------------------------------
// Actual expenses, budget dashboard, warnings, audit trail
// ---------------------------------------------------------------------------
const actualItems = [];
READ_SCOPE.forEach(([tok, code, label]) => {
  actualItems.push(test(`Actual expenses as ${label}`, 'GET', '/projects/{{project1}}/actuals', { auth: tok, expect: code }));
  actualItems.push(test(`Budget dashboard as ${label}`, 'GET', '/projects/{{project1}}/budget/dashboard', { auth: tok, expect: code }));
});
actualItems.push(
  test('Record expense as CLIENT', 'POST', '/projects/{{project1}}/actuals', { auth: 'client1Token', body: { category: 'LABOR', description: 'X', amount: 1, date: '2026-11-01' }, expect: 403 }),
  test('Record expense bad category', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'BRIBE', description: 'X', amount: 1, date: '2026-11-01' }, expect: 400 }),
  test('Record expense bad date', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'LABOR', description: 'X', amount: 1, date: 'yesterday' }, expect: 400 }),
  test('Record expense negative amount', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'LABOR', description: 'X', amount: -1, date: '2026-11-01' }, expect: 400 }),
  test('Record expense with foreign BOQ line', 'POST', '/projects/{{project1}}/actuals', { auth: 'adminToken', body: { category: 'MATERIAL', description: 'X', amount: 1, date: '2026-11-01', boqItemId: '00000000-0000-4000-8000-999999999999' }, expect: 400 }),
  test('Record labor 100,000 (grey structure)', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'LABOR', description: 'Mason team wages', amount: '100000', date: '2026-11-01', phaseId: '{{greyPhaseId}}', vendor: 'Site team' }, expect: 201,
    extra: ['pm.collectionVariables.set("actualId", pm.response.json().id);'] }),
  test('Dashboard: no warnings yet', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'client1Token', expect: 200,
    extra: ["pm.test(\"warnings none\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([]); });", 'pm.test("labor actual by bucket and phase", function () { const b = pm.response.json(); pm.expect(Number(b.actualByBucket.labor)).to.equal(100000); const grey = b.byPhase.find(function (p) { return p.type === "GREY_STRUCTURE"; }); pm.expect(Number(grey.actual)).to.equal(100000); pm.expect(Number(grey.allocatedBudget)).to.equal(400000); pm.expect(b.estimateLabel).to.include("finalized"); pm.expect(Number(b.overview.actual.materialEntries)).to.be.above(0); });'] }),
  test('Record 300,000 (grey) - client budget 80%+ and phase cap reached', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'OTHER', description: 'Formwork contractor', amount: '300000', date: '2026-11-08', phaseId: '{{greyPhaseId}}' }, expect: 201 }),
  test('Dashboard: approaching client budget, phase over allocation', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'adminToken', expect: 200, extra: ["pm.test(\"warnings CLIENT_BUDGET_APPROACHING, PHASE_OVER_ALLOCATION\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([\"CLIENT_BUDGET_APPROACHING\",\"PHASE_OVER_ALLOCATION\"]); });"] }),
  test('Record 100,000 machinery - client budget exceeded', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'MACHINERY', description: 'Excavator hire', amount: '100000', date: '2026-11-15' }, expect: 201 }),
  test('Dashboard: client budget exceeded', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'adminToken', expect: 200, extra: ["pm.test(\"warnings CLIENT_BUDGET_EXCEEDED, PHASE_OVER_ALLOCATION\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([\"CLIENT_BUDGET_EXCEEDED\",\"PHASE_OVER_ALLOCATION\"]); });"] }),
  test('Record 150,000 transport - approaching the estimate', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'TRANSPORT', description: 'Material transport', amount: '150000', date: '2026-11-20' }, expect: 201 }),
  test('Dashboard: approaching the estimate', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'adminToken', expect: 200, extra: ["pm.test(\"warnings ACTUAL_APPROACHING_ESTIMATE, CLIENT_BUDGET_EXCEEDED, PHASE_OVER_ALLOCATION\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([\"ACTUAL_APPROACHING_ESTIMATE\",\"CLIENT_BUDGET_EXCEEDED\",\"PHASE_OVER_ALLOCATION\"]); });"] }),
  test('Record 150,000 more - estimate exceeded', 'POST', '/projects/{{project1}}/actuals', { auth: 'engineer1Token', body: { category: 'OTHER', description: 'Variation works', amount: '150000', date: '2026-11-25' }, expect: 201,
    extra: ['pm.collectionVariables.set("actualId2", pm.response.json().id);'] }),
  test('Dashboard: estimate exceeded', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'adminToken', expect: 200,
    extra: ["pm.test(\"warnings ACTUAL_EXCEEDS_ESTIMATE, CLIENT_BUDGET_EXCEEDED, PHASE_OVER_ALLOCATION\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([\"ACTUAL_EXCEEDS_ESTIMATE\",\"CLIENT_BUDGET_EXCEEDED\",\"PHASE_OVER_ALLOCATION\"]); });", 'pm.test("monthly spend present", function () { pm.expect(pm.response.json().monthly.length).to.be.at.least(1); });'] }),
  test('Cement 1500 -> 1700 moves the estimate by more than 2%', 'PUT', '/catalog/{{cementId}}/price', { auth: 'adminToken', body: { price: 1700 }, expect: 200 }),
  test('Dashboard: price change warning', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'adminToken', expect: 200, extra: ["pm.test(\"warnings ACTUAL_EXCEEDS_ESTIMATE, CLIENT_BUDGET_EXCEEDED, PHASE_OVER_ALLOCATION, PRICE_CHANGE_IMPACT\", function () { const c = pm.response.json().warnings.map(function (w) { return w.code; }).sort(); pm.expect(c).to.eql([\"ACTUAL_EXCEEDS_ESTIMATE\",\"CLIENT_BUDGET_EXCEEDED\",\"PHASE_OVER_ALLOCATION\",\"PRICE_CHANGE_IMPACT\"]); });"] }),
  // Edits never change a recorded row: void + replacement.
  test('Edit expense as unassigned ENGINEER', 'PUT', '/projects/{{project1}}/actuals/{{actualId}}', { auth: 'engineer2Token', body: { category: 'LABOR', description: 'X', amount: 1, date: '2026-11-01' }, expect: 404 }),
  test('Edit expense (void + replace)', 'PUT', '/projects/{{project1}}/actuals/{{actualId}}', { auth: 'engineer1Token', body: { category: 'LABOR', description: 'Mason team wages (corrected)', amount: '90000', date: '2026-11-01', phaseId: '{{greyPhaseId}}' }, expect: 200,
    extra: ['pm.test("new row points at the old one", function () { const r = pm.response.json(); pm.expect(r.replacesId).to.equal(pm.collectionVariables.get("actualId")); pm.expect(Number(r.amount)).to.equal(90000); });'] }),
  test('Edit the replaced row again', 'PUT', '/projects/{{project1}}/actuals/{{actualId}}', { auth: 'engineer1Token', body: { category: 'LABOR', description: 'X', amount: 1, date: '2026-11-01' }, expect: 409 }),
  test('History keeps the original', 'GET', '/projects/{{project1}}/actuals?includeVoided=true', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("original voided, not deleted", function () { const old = pm.response.json().expenses.find(function (e) { return e.id === pm.collectionVariables.get("actualId"); }); pm.expect(old.voidedAt).to.be.a("string"); pm.expect(Number(old.amount)).to.equal(100000); pm.expect(old.voidReason).to.include("Edited"); });'] }),
  test('Remove expense', 'DELETE', '/projects/{{project1}}/actuals/{{actualId2}}', { auth: 'engineer1Token', body: { reason: 'Duplicate entry' }, expect: 204 }),
  test('Remove it again', 'DELETE', '/projects/{{project1}}/actuals/{{actualId2}}', { auth: 'engineer1Token', expect: 409 }),
  test('Active list excludes voided rows', 'GET', '/projects/{{project1}}/actuals', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("no voided rows", function () { pm.response.json().expenses.forEach(function (e) { pm.expect(e.voidedAt).to.equal(null); }); });'] }),
  // Materials: optional BOQ link; deliveries count as material actuals.
  test('Material entry with foreign BOQ line', 'POST', '/projects/{{project1}}/materials', { auth: 'engineer1Token', body: { name: 'Cement', category: 'Binder', entryType: 'RECEIVED', quantity: 10, unitCost: 1500, date: '2026-11-02', boqItemId: '00000000-0000-4000-8000-999999999999' }, expect: 400 }),
  test('Delivery of OPC cement before consuming it', 'POST', '/projects/{{project1}}/materials', { auth: 'engineer1Token', body: { name: 'OPC cement', category: 'Binder', entryType: 'RECEIVED', quantity: 200, unitCost: 0, date: '2026-11-01' }, expect: 201 }),
  test('Material entry linked to a BOQ line', 'POST', '/projects/{{project1}}/materials', { auth: 'engineer1Token', body: { name: 'OPC cement', category: 'Binder', entryType: 'CONSUMED', quantity: 200, unitCost: 1500, date: '2026-11-02', boqItemId: '{{boqCement}}' }, expect: 201 }),
  test('Dashboard: materials estimated vs received vs consumed', 'GET', '/projects/{{project1}}/budget/dashboard', { auth: 'client1Token', expect: 200,
    extra: ['pm.test("cement over-consumption flagged", function () { const m = pm.response.json().materials.find(function (x) { return x.category === "CEMENT"; }); pm.expect(m.entriesMatched).to.be.at.least(2); pm.expect(Number(m.consumedQuantity)).to.be.above(Number(m.estimatedQuantity)); pm.expect(Number(m.overConsumption)).to.be.above(0); });'] }),
  test('Financial audit trail', 'GET', '/projects/{{project1}}/budget/audit', { auth: 'client1Token', expect: 200,
    extra: [...NO_LEAK, 'pm.test("who/when/old/new for budgets, versions and spend", function () { const types = pm.response.json().map(function (a) { return a.entityType + ":" + a.action; }); pm.expect(types).to.include("EstimateVersion:FINALIZE"); pm.expect(types).to.include("ClientBudget:UPDATE"); pm.expect(types).to.include("ActualExpense:VOID"); pm.expect(types).to.include("BoqItem:UPDATE"); const fin = pm.response.json().find(function (a) { return a.action === "FINALIZE"; }); pm.expect(fin.user).to.equal("Admin User"); });'] }),
  test('Audit trail as other CLIENT', 'GET', '/projects/{{project1}}/budget/audit', { auth: 'client2Token', expect: 404 }),
);
folders.push({ name: '18 Actuals & dashboard', item: actualItems });

// ---------------------------------------------------------------------------
// Seeded sample residential project (10 marla house)
// ---------------------------------------------------------------------------
const SP = '/projects/{{sampleProject}}';
folders.push({
  name: '19 Sample residential project',
  item: [
    test('Sample project visible to its client', 'GET', SP, { auth: 'adminToken', expect: 200,
      extra: ['pm.test("revision pending", function () { const p = pm.response.json(); pm.expect(p.estimationStatus).to.equal("DRAFT"); pm.expect(Number(p.clientBudget)).to.be.above(0); });'] }),
    test('Sample project hidden from other clients', 'GET', SP, { auth: 'client1Token', expect: 404 }),
    test('Sample land: 10 marla', 'GET', SP + '/estimate/inputs', { auth: 'engineer1Token', expect: 200,
      extra: ['pm.test("land, floors, rooms, walls, structure", function () { const b = pm.response.json(); pm.expect(Number(b.land.plotAreaSqft)).to.equal(2722.5); pm.expect(b.floors.length).to.equal(2); pm.expect(b.rooms.length).to.be.at.least(15); pm.expect(b.walls.length).to.be.at.least(10); pm.expect(b.structure.length).to.equal(7); });'] }),
    test('Sample versions: v1 finalized at 1400, v2 revision at 1500', 'GET', SP + '/versions', { auth: 'engineer1Token', expect: 200,
      extra: ['pm.test("v2 draft with reason, v1 finalized", function () { const vs = pm.response.json().versions; pm.expect(vs[0].status).to.equal("DRAFT"); pm.expect(vs[0].reason).to.include("1,500"); pm.expect(vs[1].status).to.equal("FINALIZED"); pm.expect(Number(vs[0].estimatedTotal)).to.be.above(Number(vs[1].estimatedTotal)); });'] }),
    test('Sample diff is caused by cement', 'GET', SP + '/versions/diff', { auth: 'engineer1Token', expect: 200,
      extra: ['pm.test("cement rate change", function () { const d = pm.response.json(); pm.expect(d.categories[0].category).to.equal("CEMENT"); pm.expect(d.items[0].cause).to.equal("RATE"); });'] }),
    test('Sample dashboard has actuals', 'GET', SP + '/budget/dashboard', { auth: 'engineer1Token', expect: 200,
      extra: ['pm.test("deliveries + expenses counted once each", function () { const b = pm.response.json(); pm.expect(Number(b.overview.actual.materialEntries)).to.be.above(0); pm.expect(Number(b.overview.actual.recordedExpenses)).to.equal(1035000); });'] }),
  ],
});

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------
folders.push({
  name: '12 Health',
  item: [test('API health', 'GET', '/health', { expect: 200,
    extra: ['pm.test("status ok", function () { pm.expect(pm.response.json().status).to.eql("ok"); });'] })],
});

// ---------------------------------------------------------------------------
// Audit regressions: every defect found in the system audit, so none returns.
// Each request either asserts a rejection (and that nothing was saved), or
// sets up state for the next one. Runs last; the seed resets everything.
// ---------------------------------------------------------------------------
const setVar = (name, expr) => `pm.collectionVariables.set("${name}", ${expr});`;
const TODAY = new Date().toISOString().slice(0, 10);
const P1 = '/projects/{{project1}}';
const auditItems = [
  // --- Accounts & email ---
  test('Register: domain that cannot receive mail', 'POST', '/auth/register', { body: { name: 'Ghost User', email: 'ghost-{{$timestamp}}@no-mail-domain.invalid', password: 'Riverside2026' }, expect: 400, extra: [codeIs('EMAIL_UNDELIVERABLE')] }),
  test('Register: malformed email', 'POST', '/auth/register', { body: { name: 'Bad Email', email: 'a@b', password: 'Riverside2026' }, expect: 400 }),
  test('Register: email with spaces', 'POST', '/auth/register', { body: { name: 'Bad Email', email: 'john doe@test.com', password: 'Riverside2026' }, expect: 400 }),
  test('Register: name over 120 characters', 'POST', '/auth/register', { body: { name: 'N'.repeat(121), email: 'longname-{{$timestamp}}@test.com', password: 'Riverside2026' }, expect: 400 }),
  test('Register: password over 72 bytes (bcrypt limit)', 'POST', '/auth/register', { body: { name: 'Long Pass', email: 'longpw-{{$timestamp}}@test.com', password: 'a1'.repeat(40) }, expect: 400 }),
  test('Register: common password', 'POST', '/auth/register', { body: { name: 'Common Pass', email: 'common-{{$timestamp}}@test.com', password: 'Password1' }, expect: 400 }),
  test('Register: password contains own name', 'POST', '/auth/register', { body: { name: 'Zubair Khan', email: 'zk-{{$timestamp}}@test.com', password: 'zubairkhan77' }, expect: 400 }),
  test('Register: confirmation mismatch', 'POST', '/auth/register', { body: { name: 'Mismatch', email: 'mm-{{$timestamp}}@test.com', password: 'Riverside2026', confirmPassword: 'Riverside2027' }, expect: 400 }),
  test('Register: response reports whether the email was sent', 'POST', '/auth/register', { body: { name: 'Honest Reply', email: 'honest-{{$timestamp}}@test.com', password: 'Riverside2026', confirmPassword: 'Riverside2026' }, expect: 201,
    extra: ['pm.test("no false success", function () { const b = pm.response.json(); pm.expect(b.emailSent).to.be.a("boolean"); if (!b.emailSent) pm.expect(b.message).to.not.include("Check your email"); });'] }),
  test('Admin create user: undeliverable domain', 'POST', '/users', { auth: 'adminToken', body: { name: 'Nobody', email: 'nobody@no-mail-domain.invalid', password: 'Riverside2026', role: 'CLIENT' }, expect: 400 }),
  test('Invite engineer: undeliverable domain', 'POST', '/admin/users', { auth: 'adminToken', body: { name: 'Nobody', email: 'nobody@no-mail-domain.invalid', role: 'ENGINEER' }, expect: 400 }),

  // --- Sessions: deactivation and logout revoke live access tokens ---
  test('Login (session to revoke by deactivation)', 'POST', '/auth/login', { body: { email: 'deactivate@test.com', password: 'password123' }, expect: 200, extra: [setVar('deactToken', 'pm.response.json().accessToken')] }),
  test('Deactivate that user', 'PATCH', '/admin/users/00000000-0000-4000-8000-000000000011', { auth: 'adminToken', body: { isActive: false }, expect: 200 }),
  // Deactivation also bumps tokenVersion, so this is refused as revoked (401);
  // a token minted without a version would get ACCOUNT_DISABLED (403) instead.
  test('Deactivated user\'s unexpired access token is refused', 'GET', '/projects', { auth: 'deactToken', expect: [401, 403] }),
  test('Deactivated engineer cannot be assigned', 'POST', `${P1}/assign-engineer`, { auth: 'adminToken', body: { engineerId: '00000000-0000-4000-8000-000000000011' }, expect: 400 }),
  test('Reactivate that user', 'PATCH', '/admin/users/00000000-0000-4000-8000-000000000011', { auth: 'adminToken', body: { isActive: true }, expect: 200 }),
  test('Login (session to revoke by logout)', 'POST', '/auth/login', { body: { email: 'engineer2@test.com', password: 'password123' }, expect: 200, extra: [setVar('logoutToken', 'pm.response.json().accessToken')] }),
  test('Logout', 'POST', '/auth/logout', { expect: 200 }),
  test('Access token from before logout is refused', 'GET', '/auth/me', { auth: 'logoutToken', expect: 401, extra: [codeIs('SESSION_REVOKED')] }),

  // --- Projects ---
  test('Project: address over 300 characters', 'POST', '/projects', { auth: 'adminToken', body: { name: 'Addr', address: 'a'.repeat(301), startDate: TODAY, expectedCompletionDate: TODAY, clientId: '{{client1}}' }, expect: 400 }),
  test('Project: implausible start date (year 1900)', 'POST', '/projects', { auth: 'adminToken', body: { name: 'Old', address: 'Somewhere', startDate: '1900-01-01', expectedCompletionDate: TODAY, clientId: '{{client1}}' }, expect: 400 }),

  // --- Materials: stock can never go negative ---
  test('Material: consume a material never received', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Unobtainium', category: 'Misc', entryType: 'CONSUMED', quantity: 5, unitCost: 1, date: TODAY }, expect: 409, extra: [codeIs('INSUFFICIENT_STOCK')] }),
  test('Material: receive 10 Audit gravel', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Audit gravel', category: 'Aggregate', entryType: 'RECEIVED', quantity: 10, unitCost: 100, date: TODAY }, expect: 201, extra: [setVar('gravelIn', 'pm.response.json().id')] }),
  test('Material: consume 4 as "audit  GRAVEL " (joins the same material)', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'audit  GRAVEL ', category: 'Aggregate', entryType: 'CONSUMED', quantity: 4, unitCost: 100, date: TODAY }, expect: 201,
    extra: ['pm.test("stored under the existing spelling", function () { pm.expect(pm.response.json().name).to.eql("Audit gravel"); });'] }),
  test('Material: consume 7 more than the 6 left', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Audit gravel', category: 'Aggregate', entryType: 'CONSUMED', quantity: 7, unitCost: 100, date: TODAY }, expect: 409, extra: [codeIs('INSUFFICIENT_STOCK')] }),
  test('Material: shrink the delivery below what was consumed', 'PUT', `${P1}/materials/{{gravelIn}}`, { auth: 'engineer1Token', body: { name: 'Audit gravel', category: 'Aggregate', entryType: 'RECEIVED', quantity: 3, unitCost: 100, date: TODAY }, expect: 409 }),
  test('Material: delete the delivery that stock was consumed from', 'DELETE', `${P1}/materials/{{gravelIn}}`, { auth: 'engineer1Token', expect: 409 }),
  test('Material: summary shows 6 left, nothing negative', 'GET', `${P1}/materials/summary`, { auth: 'client1Token', expect: 200,
    extra: ['pm.test("one row, balance 6", function () { const rows = pm.response.json().filter(function (r) { return r.name.toLowerCase() === "audit gravel"; }); pm.expect(rows.length).to.eql(1); pm.expect(rows[0].difference).to.eql(6); pm.expect(rows[0].discrepancy).to.eql(false); });'] }),
  test('Material: name is not text', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: { x: 1 }, category: 'A', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: TODAY }, expect: 400 }),
  test('Material: blank name and category', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: '   ', category: '  ', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: TODAY }, expect: 400 }),
  test('Material: name over 120 characters', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'x'.repeat(121), category: 'A', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: TODAY }, expect: 400 }),
  test('Material: future date', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Sand', category: 'A', entryType: 'RECEIVED', quantity: 1, unitCost: 1, date: '2099-01-01' }, expect: 400 }),
  test('Material: zero quantity', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Sand', category: 'A', entryType: 'RECEIVED', quantity: 0, unitCost: 1, date: TODAY }, expect: 400 }),
  test('Material: text quantity', 'POST', `${P1}/materials`, { auth: 'engineer1Token', body: { name: 'Sand', category: 'A', entryType: 'RECEIVED', quantity: 'ten', unitCost: 1, date: TODAY }, expect: 400 }),
  test('Material: nothing invalid was saved', 'GET', `${P1}/materials`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("no rejected rows stored", function () { const names = pm.response.json().map(function (e) { return e.name; }); pm.expect(names).to.not.include("Unobtainium"); pm.expect(names.filter(function (n) { return n.length > 120 || !n.trim(); }).length).to.eql(0); });'] }),

  // --- Actual expenses ---
  test('Expense: zero amount', 'POST', `${P1}/actuals`, { auth: 'engineer1Token', body: { category: 'LABOR', description: 'Zero', amount: 0, date: TODAY }, expect: 400 }),
  test('Expense: future date', 'POST', `${P1}/actuals`, { auth: 'engineer1Token', body: { category: 'LABOR', description: 'Future', amount: 10, date: '2099-01-01' }, expect: 400 }),
  test('BOQ: phases for the checks below', 'GET', `${P1}/boq`, { auth: 'engineer1Token', expect: 200,
    extra: ['const ph = pm.response.json().phases; const line = pm.response.json().items.find(function (i) { return i.id === "00000000-0000-4000-8000-000000000501"; });',
            setVar('linePhase', 'line.phaseId'), setVar('otherPhase', 'ph.find(function (p) { return p.id !== line.phaseId; }).id')] }),
  test('Expense: BOQ line booked to a different phase', 'POST', `${P1}/actuals`, { auth: 'engineer1Token', body: { category: 'MATERIAL', description: 'Mismatch', amount: 10, date: TODAY, boqItemId: '00000000-0000-4000-8000-000000000501', phaseId: '{{otherPhase}}' }, expect: 400 }),
  test('BOQ: line to be linked then deleted', 'POST', `${P1}/boq`, { auth: 'engineer1Token', body: { phaseId: '{{linePhase}}', category: 'CEMENT', name: 'Audit trigger line', unit: 'bag', quantity: '10', rate: '100' }, expect: 201, extra: [setVar('triggerLine', 'pm.response.json().item.id')] }),
  test('Expense linked to that line', 'POST', `${P1}/actuals`, { auth: 'engineer1Token', body: { category: 'MATERIAL', description: 'Linked', amount: 100, date: TODAY, boqItemId: '{{triggerLine}}' }, expect: 201, extra: [setVar('triggerExpense', 'pm.response.json().id')] }),
  test('Edit the expense (leaves a voided row on the line)', 'PUT', `${P1}/actuals/{{triggerExpense}}`, { auth: 'engineer1Token', body: { category: 'MATERIAL', description: 'Linked (edited)', amount: 120, date: TODAY, boqItemId: '{{triggerLine}}' }, expect: 200 }),
  test('Delete the BOQ line (was a 500 from the immutability trigger)', 'DELETE', `${P1}/boq/{{triggerLine}}`, { auth: 'engineer1Token', expect: 200 }),
  test('Expense history kept, link cleared', 'GET', `${P1}/actuals?includeVoided=true`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("both rows kept, no dangling link", function () { const rows = pm.response.json().expenses.filter(function (e) { return e.description.indexOf("Linked") === 0; }); pm.expect(rows.length).to.be.at.least(2); rows.forEach(function (r) { pm.expect(r.boqItemId).to.eql(null); }); });'] }),

  // --- Estimate numbers that don't fit their columns: 400, never 500 ---
  test('BOQ: rate above what the column holds', 'POST', `${P1}/boq`, { auth: 'engineer1Token', body: { phaseId: '{{linePhase}}', category: 'CEMENT', name: 'Huge rate', unit: 'bag', quantity: '1', rate: '99999999999999' }, expect: 400 }),
  test('BOQ: quantity x rate overflows the amount', 'POST', `${P1}/boq`, { auth: 'engineer1Token', body: { phaseId: '{{linePhase}}', category: 'CEMENT', name: 'Overflow', unit: 'bag', quantity: '999999999999', rate: '999999999999' }, expect: 400 }),
  test('Labor: workers x wage x days overflows', 'POST', `${P1}/costs/labor`, { auth: 'engineer1Token', body: { phaseId: '{{linePhase}}', trade: 'MASON', workers: 100000, dailyWage: '999999999999', days: '100000' }, expect: 400 }),

  // --- Analytics & reports ---
  test('Analytics: invalid startDate', 'GET', `${P1}/analytics?startDate=notadate`, { auth: 'adminToken', expect: 400 }),
  test('Analytics: start after end', 'GET', `${P1}/analytics?startDate=2026-12-01&endDate=2026-01-01`, { auth: 'adminToken', expect: 400 }),
  test('Report: invalid startDate', 'POST', `${P1}/reports/generate-now`, { auth: 'adminToken', body: { reportType: 'DAILY', startDate: 'garbage' }, expect: 400 }),

  // --- Uploads & stored links ---
  test('Update: javascript: media link', 'POST', `${P1}/updates`, { auth: 'engineer1Token', body: { description: 'x', mediaUrls: ['javascript:alert(1)'] }, expect: 400 }),
  test('Update: external media link', 'POST', `${P1}/updates`, { auth: 'engineer1Token', body: { description: 'x', mediaUrls: ['https://elsewhere.example/a.jpg'] }, expect: 400 }),
  test('Update: description over 5000 characters', 'POST', `${P1}/updates`, { auth: 'engineer1Token', body: { description: 'x'.repeat(5001) }, expect: 400 }),
  test('Update: uploaded video is recorded as VIDEO', 'POST', `${P1}/updates`, { auth: 'engineer1Token', body: { description: 'Pour video', mediaUrls: ['{{storagePrefix}}pour.mp4'] }, expect: 201,
    extra: ['pm.test("mediaType VIDEO", function () { pm.expect(pm.response.json().mediaType).to.eql("VIDEO"); });'] }),
  test('Presign: Content-Type does not match extension', 'POST', `${P1}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.jpg', contentType: 'text/html', fileSize: 10 }, expect: 400 }),
  test('Presign: size is not a number', 'POST', `${P1}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg', fileSize: 'huge' }, expect: 400 }),
  test('Presign: size missing', 'POST', `${P1}/updates/presign`, { auth: 'engineer1Token', body: { fileName: 'a.jpg', contentType: 'image/jpeg' }, expect: 400 }),
  test('Presign: path in the file name is stripped', 'POST', `${P1}/updates/presign`, { auth: 'engineer1Token', body: { fileName: '../../etc/evil name.jpg', contentType: 'image/jpeg', fileSize: 10 }, expect: 200,
    extra: ['pm.test("no traversal in key", function () { const u = pm.response.json().publicUrl; pm.expect(u).to.not.include(".."); pm.expect(u).to.not.include(" "); });'] }),
  test('Media: external link', 'POST', `${P1}/media`, { auth: 'engineer1Token', body: { url: 'https://elsewhere.example/x.png', type: 'IMAGE' }, expect: 400 }),
  test('Media: video file recorded as IMAGE', 'POST', `${P1}/media`, { auth: 'engineer1Token', body: { url: '{{storagePrefix}}clip.mp4', type: 'IMAGE' }, expect: 400 }),

  // --- Cameras & workers ---
  test('Camera: name is not text', 'POST', `${P1}/cameras`, { auth: 'engineer1Token', body: { name: { x: 1 }, zone: 'ENTRANCE', rtspUrl: 'rtsp://10.0.0.1/s' }, expect: 400 }),
  test('Worker: duplicate employee ID on the project', 'POST', `${P1}/workers/enroll`, { auth: 'engineer1Token', body: { name: 'Dup', employeeId: 'EMP-001', photos: ['aGVsbG8='] }, expect: 409 }),
  test('Worker: employee ID with invalid characters', 'POST', `${P1}/workers/enroll`, { auth: 'engineer1Token', body: { name: 'Bad', employeeId: '<script>', photos: ['aGVsbG8='] }, expect: 400 }),

  // --- Billing: nothing changes until a verified payment ---
  test('Checkout ENTERPRISE while on PRO', 'POST', '/billing/checkout', { auth: 'adminToken', body: { plan: 'ENTERPRISE', provider: 'EASYPAISA' }, expect: 201, extra: [setVar('orderRef', 'pm.response.json().orderRef')] }),
  test('Unpaid checkout does not change the active plan', 'GET', '/billing/subscription', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("still PRO, ENTERPRISE pending", function () { const b = pm.response.json(); pm.expect(b.subscription.plan).to.eql("PRO"); pm.expect(b.effectiveStatus).to.eql("ACTIVE"); pm.expect(b.pendingCheckout.plan).to.eql("ENTERPRISE"); });'] }),
];
// Signed webhook calls: HMAC-SHA256 of the exact raw body (see webhooks/easypaisa.js).
function webhook(name, body, expect, extra = []) {
  const t = test(name, 'POST', '/billing/webhook/easypaisa', { body, expect, extra });
  t.request.header.push({ key: 'x-easypaisa-signature', value: '{{eaSig}}' });
  t.event.unshift({ listen: 'prerequest', script: { type: 'text/javascript', exec: [
    'const raw = pm.variables.replaceIn(pm.request.body.raw);',
    'pm.request.body.raw = raw;',
    'pm.variables.set("eaSig", CryptoJS.HmacSHA256(raw, pm.environment.get("easypaisaKey") || "").toString(CryptoJS.enc.Hex));',
  ] } });
  return t;
}
auditItems.push(
  webhook('Webhook: failed payment', { orderRefNum: '{{orderRef}}', responseCode: '0001' }, 200),
  test('Failed payment leaves the paid plan running', 'GET', '/billing/subscription', { auth: 'adminToken', expect: 200,
    extra: ['pm.test("PRO and ACTIVE, checkout cleared", function () { const b = pm.response.json(); pm.expect(b.subscription.plan).to.eql("PRO"); pm.expect(b.subscription.status).to.eql("ACTIVE"); pm.expect(b.pendingCheckout).to.eql(null); });'] }),
  test('Checkout ENTERPRISE again', 'POST', '/billing/checkout', { auth: 'adminToken', body: { plan: 'ENTERPRISE', provider: 'EASYPAISA' }, expect: 201, extra: [setVar('orderRef', 'pm.response.json().orderRef')] }),
  webhook('Webhook: paid amount does not match the plan', { orderRefNum: '{{orderRef}}', responseCode: '0000', amount: 5000 }, 400),
  webhook('Webhook: paid in full', { orderRefNum: '{{orderRef}}', responseCode: '0000', amount: 40000 }, 200,
    ['pm.test("activated", function () { pm.expect(pm.response.json().activated).to.eql(true); pm.expect(pm.response.json().plan).to.eql("ENTERPRISE"); });']),
  webhook('Webhook: same callback replayed', { orderRefNum: '{{orderRef}}', responseCode: '0000', amount: 40000 }, 200,
    ['pm.test("acknowledged as duplicate", function () { pm.expect(pm.response.json().duplicate).to.eql(true); });']),
);
folders.push({ name: '19 Audit regressions', item: auditItems });

// ---------------------------------------------------------------------------
// Password recovery, change password, and login hardening
// ---------------------------------------------------------------------------
const GENERIC_LOGIN = 'pm.test("generic invalid-login body", function () { const b = pm.response.json(); pm.expect(b.error).to.equal("Invalid email or password"); pm.expect(b.code).to.equal(undefined); });';
const passwordItems = [
  // Forgot password: same answer for known and unknown addresses.
  test('Forgot password unknown email', 'POST', '/auth/forgot-password', { body: { email: 'nobody-{{$timestamp}}@test.com' }, expect: 200,
    extra: ['pm.collectionVariables.set("forgotGeneric", pm.response.json().message);'] }),
  test('Forgot password known email (same answer)', 'POST', '/auth/forgot-password', { body: { email: 'client2@test.com' }, expect: 200,
    extra: ['pm.test("does not reveal whether the email exists", function () { pm.expect(pm.response.json().message).to.equal(pm.collectionVariables.get("forgotGeneric")); });'] }),
  test('Forgot password again within a minute', 'POST', '/auth/forgot-password', { body: { email: 'client2@test.com' }, expect: 429 }),
  test('Forgot password missing email', 'POST', '/auth/forgot-password', { body: {}, expect: 400 }),
  // Reset password with the emailed token.
  test('Reset password mismatched confirmation', 'POST', '/auth/reset-password', { body: { token: E2E_TOKENS.resetValid, password: 'BrandNewPass9', confirmPassword: 'BrandNewPass8' }, expect: 400 }),
  test('Reset password weak password', 'POST', '/auth/reset-password', { body: { token: E2E_TOKENS.resetValid, password: 'short', confirmPassword: 'short' }, expect: 400 }),
  test('Reset password unknown token', 'POST', '/auth/reset-password', { body: { token: 'nope', password: 'BrandNewPass9', confirmPassword: 'BrandNewPass9' }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
  test('Reset password expired token', 'POST', '/auth/reset-password', { body: { token: E2E_TOKENS.resetExpired, password: 'BrandNewPass9', confirmPassword: 'BrandNewPass9' }, expect: 400, extra: [codeIs('TOKEN_EXPIRED')] }),
  test('Reset password missing token', 'POST', '/auth/reset-password', { body: { password: 'BrandNewPass9', confirmPassword: 'BrandNewPass9' }, expect: 400 }),
  test('Reset password with valid token', 'POST', '/auth/reset-password', { body: { token: E2E_TOKENS.resetValid, password: 'BrandNewPass9', confirmPassword: 'BrandNewPass9' }, expect: 200 }),
  test('Reset link is single-use', 'POST', '/auth/reset-password', { body: { token: E2E_TOKENS.resetValid, password: 'OtherNewPass9', confirmPassword: 'OtherNewPass9' }, expect: 400, extra: [codeIs('TOKEN_INVALID')] }),
  test('Login with old password after reset', 'POST', '/auth/login', { body: { email: 'resetme@test.com', password: 'password123' }, expect: 401 }),
  test('Login with new password after reset', 'POST', '/auth/login', { body: { email: 'resetme@test.com', password: 'BrandNewPass9' }, expect: 200, extra: NO_LEAK }),
  // Change password while signed in.
  test('Change password unauthenticated', 'POST', '/auth/change-password', { body: { currentPassword: 'password123', newPassword: 'ChangedPass9', confirmPassword: 'ChangedPass9' }, expect: 401 }),
  test('Login as change-password user', 'POST', '/auth/login', { body: { email: 'changepw@test.com', password: 'password123' }, expect: 200,
    extra: [
      'pm.collectionVariables.set("changeToken", pm.response.json().accessToken);',
      'pm.test("refresh cookie has SameSite and HttpOnly", function () { const c = String(pm.response.headers.get("Set-Cookie") || ""); pm.expect(c).to.match(/SameSite=/i); pm.expect(c).to.match(/HttpOnly/i); });',
    ] }),
  test('Change password wrong current password', 'POST', '/auth/change-password', { auth: 'changeToken', body: { currentPassword: 'wrong-one-1', newPassword: 'ChangedPass9', confirmPassword: 'ChangedPass9' }, expect: 400, extra: [codeIs('WRONG_PASSWORD')] }),
  test('Change password mismatched confirmation', 'POST', '/auth/change-password', { auth: 'changeToken', body: { currentPassword: 'password123', newPassword: 'ChangedPass9', confirmPassword: 'ChangedPass8' }, expect: 400 }),
  test('Change password weak new password', 'POST', '/auth/change-password', { auth: 'changeToken', body: { currentPassword: 'password123', newPassword: 'abcdefgh', confirmPassword: 'abcdefgh' }, expect: 400 }),
  test('Change password same as current', 'POST', '/auth/change-password', { auth: 'changeToken', body: { currentPassword: 'password123', newPassword: 'password123', confirmPassword: 'password123' }, expect: 400 }),
  test('Change password', 'POST', '/auth/change-password', { auth: 'changeToken', body: { currentPassword: 'password123', newPassword: 'ChangedPass9', confirmPassword: 'ChangedPass9' }, expect: 200,
    extra: [...NO_LEAK, 'pm.test("returns a fresh session", function () { pm.expect(pm.response.json().accessToken).to.be.a("string"); });', 'pm.collectionVariables.set("changeTokenNew", pm.response.json().accessToken);'] }),
  test('Old session rejected after password change', 'GET', '/auth/me', { auth: 'changeToken', expect: 401, extra: [codeIs('SESSION_REVOKED')] }),
  test('New session works after password change', 'GET', '/auth/me', { auth: 'changeTokenNew', expect: 200 }),
  test('Login with changed password', 'POST', '/auth/login', { body: { email: 'changepw@test.com', password: 'ChangedPass9' }, expect: 200 }),
  // No account enumeration through login.
  test('Login unknown email (generic)', 'POST', '/auth/login', { body: { email: 'nobody-here@test.com', password: 'whatever1' }, expect: 401, extra: [GENERIC_LOGIN] }),
  test('Login Google-only account (same generic answer)', 'POST', '/auth/login', { body: { email: 'googleonly@test.com', password: 'whatever1' }, expect: 401, extra: [GENERIC_LOGIN] }),
  // Per-account lockout: 10 failures lock the address, even the right password then gets 429.
  ...Array.from({ length: 10 }, (_, i) => test(`Lockout: wrong password ${i + 1}/10`, 'POST', '/auth/login', { body: { email: 'lockme@test.com', password: `wrong-${i}-x1` }, expect: 401 })),
  test('Lockout: 11th attempt is rate limited', 'POST', '/auth/login', { body: { email: 'lockme@test.com', password: 'wrong-11-x1' }, expect: 429 }),
  test('Lockout: correct password also blocked while locked', 'POST', '/auth/login', { body: { email: 'lockme@test.com', password: 'password123' }, expect: 429 }),
  test('Lockout does not affect other accounts', 'POST', '/auth/login', { body: { email: 'client2@test.com', password: 'password123' }, expect: 200 }),
];
folders.push({ name: '20 Password recovery & login hardening', item: passwordItems });

// ---------------------------------------------------------------------------
// Safety review, per-person unidentified alerts, worker privacy, unknown visitors
// ---------------------------------------------------------------------------
// A real (tiny) JPEG so the snapshot upload path is exercised.
const TINY_JPEG = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const INTERNAL = { 'X-Internal-Token': V('internalToken') };
const everyAlert = (cond, label) => `pm.test("${label}", function () { pm.response.json().alerts.forEach(function (a) { pm.expect(${cond}).to.equal(true); }); });`;
const reviewItems = [
  // Two different unidentified people on the same camera within the cooldown
  // must BOTH be recorded (before: the second was dropped with 202).
  test('Unidentified person A alert', 'POST', '/internal/safety-alert', { headers: INTERNAL,
    body: { cameraId: V('cameraWorkArea'), violationType: 'NO_HELMET', confidence: 0.81, subjectKey: 'e2eA{{$timestamp}}', frameImageBase64: TINY_JPEG }, expect: 201,
    extra: ['pm.collectionVariables.set("alertA", pm.response.json().id);', 'pm.test("snapshot stored", function () { pm.expect(pm.response.json().frameImageUrl).to.be.a("string").and.not.equal(""); });'] }),
  test('Unidentified person B alert (same camera, same minute)', 'POST', '/internal/safety-alert', { headers: INTERNAL,
    body: { cameraId: V('cameraWorkArea'), violationType: 'NO_HELMET', confidence: 0.77, subjectKey: 'e2eB{{$timestamp}}', frameImageBase64: TINY_JPEG }, expect: 201 }),
  test('Unknown subject key is rejected as a key but alert still saved', 'POST', '/internal/safety-alert', { headers: INTERNAL,
    body: { cameraId: V('cameraEntrance'), violationType: 'NO_VEST', confidence: 0.7, subjectKey: 'bad key with spaces!' }, expect: [201, 202] }),
  test('Identified worker alert', 'POST', '/internal/safety-alert', { headers: INTERNAL,
    body: { cameraId: V('cameraWorkArea'), workerId: V('worker1'), violationType: 'NO_HELMET', confidence: 0.9 }, expect: [201, 202] }),
  // Filters
  test('Alerts filter identified=false', 'GET', `/projects/${V('project1')}/safety-alerts?identified=false`, { auth: 'adminToken', expect: 200, extra: [everyAlert('a.workerId === null', 'only unidentified')] }),
  test('Alerts filter by worker', 'GET', `/projects/${V('project1')}/safety-alerts?workerId=${V('worker1')}`, { auth: 'adminToken', expect: 200, extra: [everyAlert('a.workerId === pm.collectionVariables.get("worker1") || a.workerId === pm.environment.get("worker1")', 'only worker1')] }),
  test('Alerts filter by type', 'GET', `/projects/${V('project1')}/safety-alerts?violationType=NO_VEST`, { auth: 'adminToken', expect: 200, extra: [everyAlert('a.violationType === "NO_VEST"', 'only NO_VEST')] }),
  test('Alerts filter bad type', 'GET', `/projects/${V('project1')}/safety-alerts?violationType=NO_GLOVES`, { auth: 'adminToken', expect: 400 }),
  test('Alerts filter bad date', 'GET', `/projects/${V('project1')}/safety-alerts?from=not-a-date`, { auth: 'adminToken', expect: 400 }),
  test('Alerts as CLIENT hide worker identity', 'GET', `/projects/${V('project1')}/safety-alerts?limit=200`, { auth: 'client1Token', expect: 200,
    extra: [everyAlert('a.worker === null && a.workerId === null && typeof a.identified === "boolean"', 'no worker identity for clients')] }),
  // Review / assign
  test('Assign unidentified alert to worker1 as ENGINEER', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'engineer1Token', body: { workerId: V('worker1') }, expect: 200,
    extra: ['pm.test("assigned and reviewed", function () { const a = pm.response.json(); pm.expect(a.worker).to.not.equal(null); pm.expect(a.reviewedAt).to.be.a("string"); pm.expect(a.reviewedBy.id).to.be.a("string"); });'] }),
  test('Assign to a worker not on the project', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'adminToken', body: { workerId: '00000000-0000-4000-8000-00000000ffff' }, expect: 400 }),
  test('Assign with a malformed worker id', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'adminToken', body: { workerId: 'nope' }, expect: 400 }),
  test('Review alert empty body', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'adminToken', body: {}, expect: 400 }),
  test('Review alert as CLIENT', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'client1Token', body: { reviewed: true }, expect: 403 }),
  test('Review alert as unassigned ENGINEER', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'engineer2Token', body: { reviewed: true }, expect: 404 }),
  test('Review unknown alert', 'PATCH', `/projects/${V('project1')}/safety-alerts/00000000-0000-4000-8000-00000000aaaa`, { auth: 'adminToken', body: { reviewed: true }, expect: 404 }),
  test('Clear assignment back to unidentified', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'adminToken', body: { workerId: null }, expect: 200,
    extra: ['pm.test("unidentified again", function () { pm.expect(pm.response.json().worker).to.equal(null); });'] }),
  test('Re-assign to worker1 for history', 'PATCH', `/projects/${V('project1')}/safety-alerts/{{alertA}}`, { auth: 'adminToken', body: { workerId: V('worker1') }, expect: 200 }),
  // Worker history and worker privacy
  test('Worker history as ADMIN', 'GET', `/projects/${V('project1')}/workers/${V('worker1')}`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("has attendance and violations, no embedding", function () { const b = pm.response.json(); pm.expect(b.safety.totalViolations).to.be.at.least(1); pm.expect(b.attendance.records).to.be.an("array"); pm.expect(pm.response.text()).to.not.include("faceEmbedding"); });'] }),
  test('Worker history as CLIENT', 'GET', `/projects/${V('project1')}/workers/${V('worker1')}`, { auth: 'client1Token', expect: 403 }),
  test('Worker history unknown worker', 'GET', `/projects/${V('project1')}/workers/00000000-0000-4000-8000-00000000bbbb`, { auth: 'adminToken', expect: 404 }),
  test('Worker history as other project ENGINEER', 'GET', `/projects/${V('project1')}/workers/${V('worker1')}`, { auth: 'engineer2Token', expect: 404 }),
  test('Workers list as CLIENT', 'GET', `/projects/${V('project1')}/workers`, { auth: 'client1Token', expect: 403 }),
  test('Workers list as ENGINEER', 'GET', `/projects/${V('project1')}/workers`, { auth: 'engineer1Token', expect: 200 }),
  test('Attendance as CLIENT hides names', 'GET', `/projects/${V('project1')}/attendance`, { auth: 'client1Token', expect: 200,
    extra: ['pm.test("totals but no names", function () { const b = pm.response.json(); pm.expect(b.namesHidden).to.equal(true); pm.expect(b.workers).to.eql([]); pm.expect(b.totalCheckins).to.be.a("number"); });'] }),
  test('Attendance as ADMIN shows names', 'GET', `/projects/${V('project1')}/attendance`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("names visible", function () { pm.expect(pm.response.json().namesHidden).to.equal(false); });'] }),
  test('Analytics as ADMIN has violations by worker', 'GET', `/projects/${V('project1')}/analytics`, { auth: 'adminToken', expect: 200,
    extra: ['pm.test("byWorker + identified/unidentified", function () { const s = pm.response.json().safety; pm.expect(s.byWorker).to.be.an("array"); pm.expect(s.identified).to.be.a("number"); pm.expect(s.unidentified).to.be.a("number"); });'] }),
  test('Analytics as CLIENT has no worker breakdown', 'GET', `/projects/${V('project1')}/analytics`, { auth: 'client1Token', expect: 200,
    extra: ['pm.test("no byWorker, counts kept", function () { const s = pm.response.json().safety; pm.expect(s.byWorker).to.equal(undefined); pm.expect(s.unidentified).to.be.a("number"); });'] }),
  test('Live detections as CLIENT hide worker identity', 'GET', `/detections/latest?cameraId=${V('cameraWorkArea')}`, { auth: 'client1Token', expect: 200,
    extra: [everyAlert('a.worker === null', 'alerts carry no worker for clients')] }),
  // Unknown visitors (entrance log)
  test('Unknown visitor without token', 'POST', '/internal/unknown-visitor', { body: { cameraId: V('cameraEntrance'), frameImageBase64: TINY_JPEG }, expect: 401 }),
  test('Unknown visitor missing image', 'POST', '/internal/unknown-visitor', { headers: INTERNAL, body: { cameraId: V('cameraEntrance') }, expect: 400 }),
  test('Unknown visitor bad similarity', 'POST', '/internal/unknown-visitor', { headers: INTERNAL, body: { cameraId: V('cameraEntrance'), frameImageBase64: TINY_JPEG, closestSimilarity: 7 }, expect: 400 }),
  test('Unknown visitor unknown camera', 'POST', '/internal/unknown-visitor', { headers: INTERNAL, body: { cameraId: '00000000-0000-4000-8000-00000000cccc', frameImageBase64: TINY_JPEG }, expect: 404 }),
  test('Unknown visitor recorded', 'POST', '/internal/unknown-visitor', { headers: INTERNAL, body: { cameraId: V('cameraEntrance'), frameImageBase64: TINY_JPEG, closestSimilarity: 0.41 }, expect: 201,
    extra: ['pm.test("snapshot stored", function () { pm.expect(pm.response.json().imageUrl).to.be.a("string"); });'] }),
  test('Unknown visitors list as ENGINEER', 'GET', `/projects/${V('project1')}/attendance/unknown-visitors`, { auth: 'engineer1Token', expect: 200,
    extra: ['pm.test("has the visitor", function () { pm.expect(pm.response.json().total).to.be.at.least(1); });'] }),
  test('Unknown visitors list as CLIENT', 'GET', `/projects/${V('project1')}/attendance/unknown-visitors`, { auth: 'client1Token', expect: 403 }),
  test('Unknown visitors list as other project ENGINEER', 'GET', `/projects/${V('project1')}/attendance/unknown-visitors`, { auth: 'engineer2Token', expect: 404 }),
  // Always-on monitoring camera list
  test('Internal camera list without token', 'GET', '/internal/cameras', { expect: 401 }),
  test('Internal camera list', 'GET', '/internal/cameras', { headers: INTERNAL, expect: 200,
    extra: ['pm.test("network sources only", function () { pm.response.json().forEach(function (c) { pm.expect(["rtsp", "http", "rtmp", "file"]).to.include(c.sourceType); pm.expect(c.source).to.be.a("string"); }); });'] }),
  // Clip errors don't leak ffmpeg internals.
  test('Record clip on unreachable camera hides ffmpeg detail', 'POST', `/cameras/${V('cameraWorkArea')}/record-clip`, { auth: 'adminToken', expect: [409, 422, 502, 503, 504],
    extra: ['pm.test("no ffmpeg internals", function () { pm.expect(pm.response.text().toLowerCase()).to.not.include("ffmpeg"); });'] }),
];
folders.push({ name: '21 Safety review, worker privacy & unknown visitors', item: reviewItems });

const collection = {
  info: {
    name: 'BuildSite 360 — Full E2E',
    description:
      `${counter} tests across all phases.\n\n` +
      'Run `npm run seed:full` first, then import server/tests/seed-output.json values ' +
      'into the collection variables below (or run via newman with that file as an environment).\n\n' +
      'Generated by scripts/build-postman-collection.js — edit that, not this file.',
    schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
  },
  variable: [
    { key: 'baseUrl', value: 'http://localhost:3000/api' },
    { key: 'storagePrefix', value: 'http://localhost:9000/buildsite-dev/' },
    { key: 'adminToken', value: '' },
    { key: 'engineer1Token', value: '' },
    { key: 'engineer2Token', value: '' },
    { key: 'client1Token', value: '' },
    { key: 'client2Token', value: '' },
    { key: 'expiredToken', value: '' },
    { key: 'internalToken', value: '' },
    { key: 'project1', value: '00000000-0000-4000-8000-000000000101' },
    { key: 'project2', value: '00000000-0000-4000-8000-000000000102' },
    { key: 'engineer1', value: '00000000-0000-4000-8000-000000000002' },
    { key: 'engineer2', value: '00000000-0000-4000-8000-000000000003' },
    { key: 'cameraEntrance', value: '00000000-0000-4000-8000-000000000201' },
    { key: 'cameraWorkArea', value: '00000000-0000-4000-8000-000000000202' },
    { key: 'worker1', value: '00000000-0000-4000-8000-000000000301' },
    { key: 'worker2', value: '00000000-0000-4000-8000-000000000302' },
    { key: 'sampleProject', value: '00000000-0000-4000-8000-000000000103' },
    { key: 'liveToken', value: '' },
    { key: 'materialId', value: '' },
    { key: 'materialId2', value: '' },
    { key: 'mediaAssetId', value: '' },
    { key: 'mediaAssetId2', value: '' },
  ],
  item: folders,
};

const outPath = path.join(__dirname, '..', 'tests', 'e2e.postman_collection.json');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(collection, null, 2));

console.log(`Wrote ${counter} tests across ${folders.length} folders to ${outPath}`);
folders.forEach((f) => console.log(`  ${f.name}: ${f.item.length}`));
