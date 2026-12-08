/**
 * The one password rule for every place an account is created: self
 * registration, a client created alongside a project, accounts an admin
 * creates, and invited engineers setting their first password. Kept here so
 * the rule can't drift between routes. client/src/utils/password.js mirrors it
 * for instant feedback; this file is the authority.
 *
 * Checked only when a password is *set* - login never re-validates, so older
 * accounts keep working until their password is next changed.
 */
const MIN_LENGTH = 8;
// bcrypt only hashes the first 72 BYTES; anything after is silently ignored,
// so a longer password would give a false sense of strength (and two
// passwords sharing the first 72 bytes would both log in). Refuse instead.
const MAX_BYTES = 72;

// The most common leaked passwords that would otherwise pass the
// letters+numbers rule. Not exhaustive - it stops the obvious ones without
// shipping (or calling out to) a breach corpus. Compared case-insensitively.
const COMMON = new Set([
  'password1', 'password12', 'password123', 'password1234', 'passw0rd', 'p@ssw0rd', 'pa55word', 'password2026',
  'abc12345', 'abcd1234', 'abc123456', 'qwerty123', 'qwerty12', 'qwerty1234', 'qwertyuiop1', 'asdf1234',
  'asdfgh123', 'zxcvbnm1', 'iloveyou1', 'welcome1', 'welcome123', 'letmein1', 'letmein123', 'admin123',
  'admin1234', 'administrator1', 'monkey123', 'dragon123', 'sunshine1', 'princess1', 'football1', 'baseball1',
  'superman1', 'batman123', 'trustno1', 'master123', 'shadow123', 'michael1', 'charlie1', 'changeme1',
  'secret123', 'test1234', 'test12345', 'testing123', 'user1234', 'login123', 'hello123', 'freedom1',
  'whatever1', 'computer1', 'internet1', 'pakistan1', 'pakistan123', 'buildsite1', 'buildsite360',
  '1q2w3e4r', '1q2w3e4r5t', 'q1w2e3r4', 'a1b2c3d4', '1qaz2wsx', 'zaq12wsx', 'aa123456', 'aa12345678',
]);

/**
 * Returns an error message, or null when the password is acceptable.
 * `context` may carry the account's { email, name } so a password that is just
 * the user's own address or name is refused.
 */
function passwordProblem(password, context = {}) {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) {
    return `Password must be at least ${MIN_LENGTH} characters`;
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_BYTES) {
    return `Password must be at most ${MAX_BYTES} characters`;
  }
  if (!/[A-Za-z]/.test(password)) {
    return 'Password must contain at least one letter';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must contain at least one number';
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) {
    return 'This password is too common. Choose something harder to guess';
  }
  const local = typeof context.email === 'string' ? context.email.split('@')[0].toLowerCase() : '';
  const name = typeof context.name === 'string' ? context.name.replace(/\s+/g, '').toLowerCase() : '';
  if ((local.length >= 4 && lower.includes(local)) || (name.length >= 4 && lower.includes(name))) {
    return 'Password must not contain your name or email address';
  }
  return null;
}

module.exports = { passwordProblem, PASSWORD_MIN_LENGTH: MIN_LENGTH, PASSWORD_MAX_BYTES: MAX_BYTES };
