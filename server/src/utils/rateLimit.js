/**
 * Minimal fixed-window rate limiter for auth endpoints.
 *
 * In-memory on purpose: the app runs as a single Node process and the
 * project keeps its dependency surface small. The limits reset on restart
 * and are NOT shared between processes - if the API is ever scaled out
 * horizontally this must move to a shared store (e.g. Redis) or a gateway.
 *
 * `key(req)` picks what is limited (IP, IP + email, ...). Returning null
 * skips the limiter for that request.
 */
function rateLimit({ windowMs, max, key = (req) => req.ip, message = 'Too many requests, please try again later.' }) {
  const hits = new Map(); // key -> { count, resetAt }

  // Drop expired windows now and then so the map can't grow without bound.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, Math.max(windowMs, 60 * 1000));
  sweep.unref();

  return (req, res, next) => {
    const k = key(req);
    if (k === null || k === undefined) return next();
    const now = Date.now();
    let entry = hits.get(k);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(k, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ error: message, code: 'RATE_LIMITED' });
    }
    next();
  };
}

const emailKey = (req) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  return email ? `email:${email}` : null;
};

/**
 * Counts FAILED attempts per key (e.g. per account) instead of all requests,
 * so a user who signs in successfully is never slowed down, while guessing
 * one account's password is capped no matter how many IPs it comes from.
 * Same in-memory caveat as rateLimit() above.
 */
function failureLimiter({ windowMs, max }) {
  const fails = new Map(); // key -> { count, resetAt }
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of fails) if (v.resetAt <= now) fails.delete(k);
  }, Math.max(windowMs, 60 * 1000));
  sweep.unref();
  return {
    /** Seconds until the key may try again, or 0 if it is not blocked. */
    blockedFor(key) {
      const e = fails.get(key);
      if (!e || e.resetAt <= Date.now() || e.count < max) return 0;
      return Math.ceil((e.resetAt - Date.now()) / 1000);
    },
    fail(key) {
      const now = Date.now();
      const e = fails.get(key);
      if (!e || e.resetAt <= now) fails.set(key, { count: 1, resetAt: now + windowMs });
      else e.count += 1;
    },
    reset(key) { fails.delete(key); },
  };
}

module.exports = { rateLimit, emailKey, failureLimiter };
