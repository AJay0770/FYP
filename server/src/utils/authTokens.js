const crypto = require('crypto');
const jwt = require('jsonwebtoken');

/**
 * One-time tokens (email verification, engineer invitations).
 *
 * The raw token only ever exists in the emailed link; the database stores its
 * SHA-256 hash. A leaked database row therefore can't be replayed as a link,
 * and lookups stay exact-match on a unique index (no timing-sensitive compare
 * of secrets in JS).
 */
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function newOneTimeToken(ttlMs) {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + ttlMs) };
}

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const INVITE_TTL_MS = 72 * 60 * 60 * 1000; // 72h
const RESET_TTL_MS = 60 * 60 * 1000; // 1h: a reset link is a live credential, keep it short

/**
 * Where emailed links point. Not a secret, but a silent localhost default in
 * production would send users dead links, so production must set it.
 */
function clientUrl() {
  const url = process.env.CLIENT_URL || (process.env.NODE_ENV === 'production' ? null : process.env.CORS_ORIGIN || 'http://localhost:5173');
  if (!url) throw new Error('CLIENT_URL must be set in production');
  return url.replace(/\/+$/, '');
}

/**
 * Access token. `tv` (tokenVersion) lets logout/deactivation revoke it before
 * it expires - middleware/auth.js compares it with the user's current value.
 */
function signAccessToken(user) {
  return jwt.sign({ userId: user.id, role: user.role, tv: user.tokenVersion }, process.env.JWT_SECRET, { expiresIn: '24h' });
}

/**
 * Options for the httpOnly refresh cookie (set and clear must match, or the
 * browser keeps the old cookie).
 *
 * SameSite: 'lax' by default, which blocks the cookie on cross-site POSTs
 * (CSRF). When the client and API live on different sites (e.g. Vercel +
 * Render) the browser only sends the cookie with SameSite=None, which in turn
 * requires Secure - set COOKIE_SAMESITE=none in that deployment.
 */
function refreshCookieOptions() {
  const sameSite = (process.env.COOKIE_SAMESITE || 'lax').toLowerCase();
  const allowed = ['lax', 'strict', 'none'].includes(sameSite) ? sameSite : 'lax';
  return {
    httpOnly: true,
    sameSite: allowed,
    secure: allowed === 'none' || process.env.NODE_ENV === 'production',
    path: '/',
  };
}

/**
 * Issues the same access token + httpOnly refresh cookie for every way of
 * signing in (password, Google), so the two can't drift apart.
 */
function issueSession(res, user) {
  const accessToken = signAccessToken(user);
  const refreshToken = jwt.sign(
    { userId: user.id, tokenVersion: user.tokenVersion },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: '7d' }
  );
  res.cookie('refreshToken', refreshToken, { ...refreshCookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
  return { accessToken, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}

module.exports = { hashToken, newOneTimeToken, clientUrl, issueSession, signAccessToken, refreshCookieOptions, VERIFY_TTL_MS, INVITE_TTL_MS, RESET_TTL_MS };
