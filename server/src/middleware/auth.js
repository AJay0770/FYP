const jwt = require('jsonwebtoken');
const prisma = require('../utils/prisma');

const verifyJWT = (token, secret) => {
  try {
    return jwt.verify(token, secret);
  } catch (err) {
    return null;
  }
};

/**
 * Turns a verified access-token payload into the request's user, re-checked
 * against the database. A signature alone isn't enough: without this, an
 * account deactivated by an admin (or one that logged out, or whose role was
 * changed) kept full access until its 24h token expired.
 *
 * `tv` is the user's tokenVersion when the token was issued; logout and
 * deactivation bump it, which revokes every outstanding access token too.
 * Tokens minted before `tv` existed carry none and are accepted until they
 * expire on their own (at most 24h).
 *
 * Returns { user } or { status, error, code }. Fails closed on any error.
 */
async function resolveSessionUser(payload) {
  if (!payload || typeof payload.userId !== 'string') return { status: 401, error: 'Invalid or expired token' };
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, role: true, isActive: true, tokenVersion: true },
  });
  if (!user) return { status: 401, error: 'Invalid or expired token' };
  if (payload.tv !== undefined && payload.tv !== user.tokenVersion) {
    return { status: 401, error: 'Your session has ended. Please log in again.', code: 'SESSION_REVOKED' };
  }
  if (!user.isActive) {
    return { status: 403, error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DISABLED' };
  }
  // The role comes from the database, not the token, so a role change applies at once.
  return { user: { userId: user.id, role: user.role } };
}

async function authenticateWith(token, req, res, next) {
  if (!token) return res.status(401).json({ error: 'Access token required' });

  const payload = verifyJWT(token, process.env.JWT_SECRET);
  if (!payload) return res.status(401).json({ error: 'Invalid or expired token', code: 'TOKEN_INVALID' });

  try {
    const result = await resolveSessionUser(payload);
    if (!result.user) return res.status(result.status).json({ error: result.error, ...(result.code ? { code: result.code } : {}) });
    req.user = result.user;
    next();
  } catch (err) {
    console.error('Auth lookup error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
}

const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN
  return authenticateWith(token, req, res, next);
};

/**
 * Header-or-query-param auth, for endpoints consumed by browser elements that
 * cannot set an Authorization header — specifically <img src> pointing at an
 * MJPEG stream.
 *
 * Deliberately NOT the default: a token in the query string leaks into server
 * access logs, browser history, and Referer headers. Only mount this on routes
 * that genuinely cannot use the header, and prefer issuing a short-lived,
 * stream-scoped token rather than passing the session access token here.
 */
const authenticateTokenAllowQuery = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = (authHeader && authHeader.split(' ')[1]) || req.query.token;
  return authenticateWith(token, req, res, next);
};

const authorizeRole = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    next();
  };
};

module.exports = { authenticateToken, authenticateTokenAllowQuery, authorizeRole, verifyJWT, resolveSessionUser };
