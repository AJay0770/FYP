const dns = require('dns').promises;

/**
 * Email address checks used everywhere an account is created or an account
 * email is sent (self sign-up, resend, engineer invites, admin-created users,
 * clients/engineers created alongside a project).
 *
 * What this can and cannot prove:
 *  - syntax: the address is well formed (stricter than the old "x@y.z" regex)
 *  - domain: the domain exists and publishes somewhere to deliver mail (MX
 *    records, or an A/AAAA record, which RFC 5321 treats as an implicit MX).
 *    A "null MX" (RFC 7505, e.g. example.com) explicitly accepts no mail.
 *  - it can NOT prove the mailbox exists. SMTP "RCPT TO" probing is blocked or
 *    deliberately answered "yes" by most providers (catch-all, greylisting,
 *    anti-harvesting), so the only real proof is the one-time link we email:
 *    unverified accounts cannot log in.
 *
 * DNS trouble (timeout, SERVFAIL, no resolver) is reported as `unknown` and
 * allowed through with a warning: refusing every sign-up because the resolver
 * hiccupped would be worse, and the emailed link still gates the account.
 */

// RFC 5321 limits: 64 octets local part, 254 for the whole forward-path.
const MAX_LENGTH = 254;
const MAX_LOCAL = 64;
// Dot-atom local part (no quoted strings, no comments) - what real providers
// hand out. Domain: LDH labels, 1-63 chars, alphabetic TLD of 2+ chars.
const LOCAL_PATTERN = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;
const TLD_PATTERN = /^(?:[A-Za-z]{2,63}|xn--[A-Za-z0-9-]{1,59})$/;
const DNS_TIMEOUT_MS = 5000;

const normalizeEmail = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

/** Returns an error message, or null when the address is syntactically valid. */
function emailSyntaxProblem(email) {
  if (typeof email !== 'string' || !email) return 'Email is required';
  if (email.length > MAX_LENGTH) return 'Email address is too long';
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return 'Enter a valid email address';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > MAX_LOCAL || !LOCAL_PATTERN.test(local)) return 'Enter a valid email address';
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((l) => LABEL_PATTERN.test(l)) || !TLD_PATTERN.test(labels[labels.length - 1])) {
    return 'Enter a valid email address';
  }
  return null;
}

// Domains that skip the DNS lookup. Only for test fixtures (example.com and
// test.com publish no usable mail route) and never honoured in production.
function allowlistedDomain(domain) {
  if (process.env.NODE_ENV === 'production') return false;
  const list = (process.env.EMAIL_DOMAIN_ALLOWLIST || '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(domain);
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('DNS timeout'), { code: 'ETIMEOUT' })), DNS_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// "This name has no such record" vs "we couldn't ask". Only the former is
// evidence the domain can't receive mail.
const NO_RECORD = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN']);

async function lookup(fn, domain) {
  try {
    return { records: await withTimeout(fn(domain)) };
  } catch (err) {
    return NO_RECORD.has(err.code) ? { records: [] } : { error: err };
  }
}

/**
 * Resolves whether the domain can receive mail.
 * Returns { status: 'ok' | 'undeliverable' | 'unknown', reason? }.
 */
async function domainAcceptsMail(domain) {
  if (allowlistedDomain(domain)) return { status: 'ok' };

  const mx = await lookup(dns.resolveMx, domain);
  if (mx.error) return { status: 'unknown', reason: mx.error.code || mx.error.message };
  if (mx.records.length) {
    // RFC 7505 null MX: a single record with an empty exchange ("."): no mail, ever.
    const usable = mx.records.filter((r) => r.exchange && r.exchange !== '.');
    return usable.length ? { status: 'ok' } : { status: 'undeliverable', reason: 'null MX' };
  }

  // No MX: RFC 5321 falls back to the address records.
  const [a, aaaa] = await Promise.all([lookup(dns.resolve4, domain), lookup(dns.resolve6, domain)]);
  if ((a.records && a.records.length) || (aaaa.records && aaaa.records.length)) return { status: 'ok' };
  if (a.error && aaaa.error) return { status: 'unknown', reason: a.error.code || a.error.message };
  return { status: 'undeliverable', reason: 'no MX or address records' };
}

/**
 * Full check for an address about to receive an account email.
 * Returns { ok: true, email } or { ok: false, error } with a user-facing message.
 */
async function checkDeliverableEmail(raw) {
  const email = normalizeEmail(raw);
  const syntax = emailSyntaxProblem(email);
  if (syntax) return { ok: false, error: syntax };

  const domain = email.slice(email.lastIndexOf('@') + 1);
  const result = await domainAcceptsMail(domain);
  if (result.status === 'undeliverable') {
    return { ok: false, error: `The email domain "${domain}" cannot receive email. Check the address for typos.` };
  }
  if (result.status === 'unknown') {
    // Logged without the address itself (only the domain), so logs carry no PII.
    console.warn(`Email domain check inconclusive for ${domain} (${result.reason}); allowing - the verification link still applies.`);
  }
  return { ok: true, email };
}

module.exports = { normalizeEmail, emailSyntaxProblem, domainAcceptsMail, checkDeliverableEmail, MAX_EMAIL_LENGTH: MAX_LENGTH };
