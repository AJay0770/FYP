const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { passwordProblem } = require('../utils/passwordPolicy');
const { hashToken, newOneTimeToken, clientUrl, issueSession, signAccessToken, refreshCookieOptions, VERIFY_TTL_MS, RESET_TTL_MS } = require('../utils/authTokens');
const { rateLimit, emailKey, failureLimiter } = require('../utils/rateLimit');
const { sendVerificationEmail, sendPasswordResetEmail } = require('../services/emailService');

// Syntax + "can this domain receive mail" (see utils/emailAddress.js). The
// emailed link is still what proves the mailbox belongs to the user.
const { checkDeliverableEmail, emailSyntaxProblem, normalizeEmail: normEmail } = require('../utils/emailAddress');
const NAME_MAX = 120;

// SMTP permanently refused this recipient (5.1.x "no such user", bad domain).
// Anything else (connection refused, timeout, auth) is our problem, not the address.
const recipientRejected = (err) =>
  err && (err.code === 'EENVELOPE' || (Number(err.responseCode) >= 550 && Number(err.responseCode) <= 553));

// What the sign-up response tells the user about the verification email -
// never "check your email" when nothing was sent.
function verificationOutcome(mail) {
  if (mail?.sent) return { emailSent: true, message: 'Account created. Check your email to verify your address.' };
  if (mail?.skipped) {
    return { emailSent: false, message: 'Account created, but the verification email could not be sent because email delivery is not configured on this server. Contact your administrator.' };
  }
  return { emailSent: false, message: 'Account created, but the verification email could not be sent right now. Use "Resend verification email" in a few minutes.' };
}

// Case-insensitive so an address registered before emails were lowercased
// still matches. Emails are unique, so at most one row can match in practice.
const findByEmail = (email) => prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });

// Generous limits: these exist to blunt brute force and email bombing, not to
// throttle normal use (or the e2e suite, which logs in a handful of times).
const FIFTEEN_MIN = 15 * 60 * 1000;
const loginLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 100 });
const registerLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 30 });
const tokenLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 30 });
// Resend: per IP, plus once a minute per address - matches the UI's 60s cooldown.
const resendIpLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 10 });
const resendEmailLimiter = rateLimit({ windowMs: 60 * 1000, max: 1, key: emailKey, message: 'Please wait a minute before requesting another email.' });
// Per ACCOUNT, counting only failures: 10 wrong passwords lock that address for
// 15 minutes however many IPs they come from (the IP limit above can't).
const accountFailures = failureLimiter({ windowMs: FIFTEEN_MIN, max: 10 });
const forgotIpLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 10 });
// Its own budget, so reset attempts don't eat into verify/invite links (and vice versa).
const resetLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 30 });
const forgotEmailLimiter = rateLimit({ windowMs: 60 * 1000, max: 1, key: emailKey, message: 'Please wait a minute before requesting another email.' });
const changeLimiter = rateLimit({ windowMs: FIFTEEN_MIN, max: 10, key: (req) => (req.user ? `user:${req.user.userId}` : req.ip) });

// Compared against when the email is unknown, so "no such account" takes as
// long as "wrong password" and response time can't reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 12);
const INVALID_LOGIN = { error: 'Invalid email or password' };

async function startVerification(user) {
  const { token, tokenHash, expiresAt } = newOneTimeToken(VERIFY_TTL_MS);
  await prisma.user.update({
    where: { id: user.id },
    data: { emailVerifyTokenHash: tokenHash, emailVerifyExpires: expiresAt },
  });
  const link = `${clientUrl()}/verify-email?token=${token}`;
  return sendVerificationEmail({ to: user.email, name: user.name, link });
}

// POST /api/auth/register
//
// Always creates an unverified CLIENT. The role is hard-coded: a `role` in the
// body is ignored, so self sign-up can never mint an ENGINEER or ADMIN.
// No tokens are returned - the account can't log in until the email is verified.
router.post('/register', registerLimiter, async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    const { password, confirmPassword } = req.body || {};

    if (!name || !req.body?.email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required' });
    }
    if (name.length > NAME_MAX) {
      return res.status(400).json({ error: `Name must be ${NAME_MAX} characters or fewer` });
    }
    // Optional for API callers, but when sent (the web form always does) it must match.
    if (confirmPassword !== undefined && confirmPassword !== password) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    // Before anything is stored or sent: a malformed address, or a domain with
    // nowhere to deliver mail, never gets an account or a verification email.
    const checked = await checkDeliverableEmail(req.body.email);
    if (!checked.ok) return res.status(400).json({ error: checked.error, code: 'EMAIL_UNDELIVERABLE' });
    const { email } = checked;

    const weak = passwordProblem(password, { email, name });
    if (weak) return res.status(400).json({ error: weak });

    const passwordHash = await bcrypt.hash(password, 12);
    const existing = await findByEmail(email);
    let user;
    let reclaimed = false;
    if (existing) {
      // An abandoned sign-up (never verified, link expired, password account)
      // must not lock the real owner of the address out forever: let a new
      // sign-up take it over. Anything verified, invited or Google-linked is a
      // real account and stays a 409.
      const abandoned =
        !existing.emailVerified && existing.isActive && !existing.googleId && existing.authProvider === 'LOCAL' &&
        existing.passwordHash && (!existing.emailVerifyExpires || existing.emailVerifyExpires < new Date());
      if (!abandoned) return res.status(409).json({ error: 'Email already registered' });
      user = await prisma.user.update({
        where: { id: existing.id },
        data: { name, passwordHash, tokenVersion: { increment: 1 } },
        select: { id: true, name: true, email: true, role: true },
      });
      reclaimed = true;
    } else {
      user = await prisma.user.create({
        data: { name, email, passwordHash, role: 'CLIENT', authProvider: 'LOCAL', emailVerified: false },
        select: { id: true, name: true, email: true, role: true },
      });
    }

    let mail = null;
    try {
      mail = await startVerification(user);
    } catch (mailErr) {
      if (recipientRejected(mailErr)) {
        // The mail server refused this mailbox outright: there is no inbox to
        // verify, so don't leave an account behind for it.
        if (!reclaimed) await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
        console.warn('Verification email rejected by the mail server; sign-up rolled back.');
        return res.status(400).json({ error: 'That email address was rejected by the mail server. Check it for typos.', code: 'EMAIL_UNDELIVERABLE' });
      }
      // A transient/server-side mail failure: the account stays and the user is told plainly.
      console.error('Verification email error:', mailErr.code || mailErr.message);
    }

    res.status(201).json({ ...verificationOutcome(mail), email: user.email, role: user.role });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'Email already registered' });
    console.error('Register error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/verify-email { token }
// Single use: the hash is cleared on success, so the same link fails after.
router.post('/verify-email', tokenLimiter, async (req, res) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    if (!token) return res.status(400).json({ error: 'Verification token is required', code: 'TOKEN_INVALID' });

    const user = await prisma.user.findUnique({ where: { emailVerifyTokenHash: hashToken(token) } });
    if (!user) {
      return res.status(400).json({ error: 'This verification link is invalid or has already been used.', code: 'TOKEN_INVALID' });
    }
    if (!user.emailVerifyExpires || user.emailVerifyExpires < new Date()) {
      return res.status(400).json({ error: 'This verification link has expired. Request a new one.', code: 'TOKEN_EXPIRED' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, emailVerifyTokenHash: null, emailVerifyExpires: null },
    });
    res.json({ message: 'Email verified. You can now log in.' });
  } catch (err) {
    console.error('Verify email error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/resend-verification { email }
// Same response whether or not the address exists or is already verified, so
// this can't be used to discover which emails have accounts.
router.post('/resend-verification', resendIpLimiter, resendEmailLimiter, async (req, res) => {
  const generic = { message: 'If an account with that email needs verifying, a new link is on its way.' };
  try {
    const email = normEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Email is required' });
    const syntax = emailSyntaxProblem(email);
    if (syntax) return res.status(400).json({ error: syntax });

    const user = await findByEmail(email);
    if (user && !user.emailVerified && user.isActive) {
      try {
        await startVerification(user);
      } catch (mailErr) {
        console.error('Resend verification email error:', mailErr);
      }
    }
    res.json(generic);
  } catch (err) {
    console.error('Resend verification error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  try {
    const email = normEmail(req.body?.email);
    const { password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const lockKey = `login:${email}`;
    const wait = accountFailures.blockedFor(lockKey);
    if (wait) {
      res.set('Retry-After', String(wait));
      return res.status(429).json({ error: 'Too many failed sign-in attempts for this account. Try again in a few minutes, or reset your password.', code: 'RATE_LIMITED' });
    }

    // Every "can't sign in with a password" case answers exactly like a wrong
    // password (same status, same body, same bcrypt cost), so the response
    // never tells an outsider whether an address exists, uses Google sign-in,
    // or is an invited engineer without a password yet. The login page offers
    // "Continue with Google" and "Forgot password" for the real owners.
    const user = await findByEmail(email);
    const valid = await bcrypt.compare(String(password), user?.passwordHash || DUMMY_HASH);
    if (!user || !user.passwordHash || !valid) {
      accountFailures.fail(lockKey);
      return res.status(401).json(INVALID_LOGIN);
    }
    accountFailures.reset(lockKey);

    // Checked only after the password, so these states aren't revealed to
    // someone who doesn't know the password.
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DISABLED' });
    }
    if (!user.emailVerified) {
      return res.status(403).json({ error: 'Please verify your email address before logging in.', code: 'EMAIL_NOT_VERIFIED', email: user.email });
    }

    res.json(issueSession(res, user));
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/google { credential }
//
// The credential is a Google ID token. Everything we use (email, name, sub) is
// read from the token *after* google-auth-library verifies its signature and
// audience - nothing about the user is taken from the request body.
let googleClient = null;
router.post('/google', loginLimiter, async (req, res) => {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      return res.status(503).json({ error: 'Google sign-in is not configured on this server' });
    }
    const credential = typeof req.body?.credential === 'string' ? req.body.credential : '';
    if (!credential) return res.status(400).json({ error: 'Google credential is required' });

    googleClient = googleClient || new OAuth2Client(clientId);
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch (verifyErr) {
      return res.status(401).json({ error: 'Google sign-in could not be verified' });
    }

    if (!payload?.email || payload.email_verified !== true) {
      return res.status(401).json({ error: 'Your Google account email is not verified' });
    }
    const email = normEmail(payload.email);
    const googleId = String(payload.sub);

    let user = await prisma.user.findUnique({ where: { googleId } });
    if (!user) {
      const byEmail = await findByEmail(email);
      if (byEmail) {
        if (byEmail.googleId && byEmail.googleId !== googleId) {
          return res.status(409).json({ error: 'This email is already linked to a different Google account' });
        }
        // Link to the existing account (e.g. an engineer an admin created) and
        // keep its role - never a duplicate account, never a downgrade. Google
        // has verified the address, so the account counts as verified and a
        // pending invite is no longer needed.
        user = await prisma.user.update({
          where: { id: byEmail.id },
          data: {
            googleId,
            emailVerified: true,
            emailVerifyTokenHash: null,
            emailVerifyExpires: null,
            inviteTokenHash: null,
            inviteExpires: null,
            ...(byEmail.passwordHash ? {} : { authProvider: 'GOOGLE' }),
          },
        });
      } else {
        // Self sign-up via Google: always a CLIENT, like password sign-up.
        user = await prisma.user.create({
          data: {
            name: (payload.name || email.split('@')[0]).slice(0, 120),
            email,
            googleId,
            authProvider: 'GOOGLE',
            emailVerified: true,
            role: 'CLIENT',
          },
        });
      }
    }

    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DISABLED' });
    }

    res.json(issueSession(res, user));
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'An account with this email already exists' });
    console.error('Google sign-in error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/accept-invite { token, password, confirmPassword }
// Sets an invited engineer's first password. Single use, 72h expiry.
router.post('/accept-invite', tokenLimiter, async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body || {};
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ error: 'Invitation token is required', code: 'TOKEN_INVALID' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }
    if (passwordProblem(password)) return res.status(400).json({ error: passwordProblem(password) });

    const user = await prisma.user.findUnique({ where: { inviteTokenHash: hashToken(token.trim()) } });
    if (!user) {
      return res.status(400).json({ error: 'This invitation link is invalid or has already been used.', code: 'TOKEN_INVALID' });
    }
    // Re-checked with the account's own name/email now that we know whose it is.
    const weak = passwordProblem(password, { email: user.email, name: user.name });
    if (weak) return res.status(400).json({ error: weak });
    if (!user.inviteExpires || user.inviteExpires < new Date()) {
      return res.status(400).json({ error: 'This invitation has expired. Ask your administrator to send a new one.', code: 'TOKEN_EXPIRED' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DISABLED' });
    }

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        inviteTokenHash: null,
        inviteExpires: null,
        emailVerified: true,
        authProvider: 'LOCAL',
      },
    });
    res.json({ message: 'Password set. You can now log in.', email: user.email });
  } catch (err) {
    console.error('Accept invite error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/refresh
router.post('/refresh', async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
      return res.status(401).json({ error: 'Refresh token required' });
    }

    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    if (!decoded) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    if (decoded.tokenVersion !== user.tokenVersion) {
      return res.status(401).json({ error: 'Refresh token has been revoked' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated', code: 'ACCOUNT_DISABLED' });
    }

    const newAccessToken = signAccessToken(user);

    // The user comes back too, so a reloaded page can restore the session
    // from the httpOnly cookie alone.
    res.json({ accessToken: newAccessToken, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    console.error('Refresh error:', err.message);
    res.status(401).json({ error: 'Invalid refresh token' });
  }
});

// POST /api/auth/logout
router.post('/logout', async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    if (refreshToken) {
      try {
        const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
        // Bump tokenVersion so this (and any other outstanding) refresh token is rejected.
        await prisma.user.update({
          where: { id: decoded.userId },
          data: { tokenVersion: { increment: 1 } },
        });
      } catch (err) {
        // Token already invalid/expired — nothing to revoke, fall through to clear cookie.
      }
    }

    res.clearCookie('refreshToken', refreshCookieOptions());
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/forgot-password { email }
//
// Always the same answer, whether or not the address has an account, so this
// can't be used to discover who is registered. Rate limited per IP and to one
// email per address per minute (blunts email bombing).
router.post('/forgot-password', forgotIpLimiter, forgotEmailLimiter, async (req, res) => {
  const generic = { message: 'If an account exists for that email, a password reset link is on its way. It expires in 1 hour.' };
  try {
    const email = normEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Email is required' });

    const user = await findByEmail(email);
    if (user && user.isActive) {
      const { token, tokenHash, expiresAt } = newOneTimeToken(RESET_TTL_MS);
      // A new request replaces any earlier link, so only the newest one works.
      await prisma.user.update({
        where: { id: user.id },
        data: { passwordResetTokenHash: tokenHash, passwordResetExpires: expiresAt },
      });
      try {
        await sendPasswordResetEmail({ to: user.email, name: user.name, link: `${clientUrl()}/reset-password?token=${token}` });
      } catch (mailErr) {
        console.error('Password reset email error:', mailErr.message || mailErr);
      }
    }
    res.json(generic);
  } catch (err) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/reset-password { token, password, confirmPassword }
//
// Single use (the hash is cleared), 1h expiry. A successful reset bumps
// tokenVersion, which signs the account out everywhere - if the reset was
// needed because someone else had the password, their session ends too.
router.post('/reset-password', resetLimiter, async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body || {};
    if (typeof token !== 'string' || !token.trim()) {
      return res.status(400).json({ error: 'Reset token is required', code: 'TOKEN_INVALID' });
    }
    if (typeof password !== 'string' || password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match' });
    }

    const user = await prisma.user.findUnique({ where: { passwordResetTokenHash: hashToken(token.trim()) } });
    if (!user) {
      return res.status(400).json({ error: 'This reset link is invalid or has already been used.', code: 'TOKEN_INVALID' });
    }
    if (!user.passwordResetExpires || user.passwordResetExpires < new Date()) {
      return res.status(400).json({ error: 'This reset link has expired. Request a new one.', code: 'TOKEN_EXPIRED' });
    }
    if (!user.isActive) {
      return res.status(403).json({ error: 'This account has been deactivated. Contact your administrator.', code: 'ACCOUNT_DISABLED' });
    }
    const weak = passwordProblem(password, { email: user.email, name: user.name });
    if (weak) return res.status(400).json({ error: weak });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash: await bcrypt.hash(password, 12),
        passwordResetTokenHash: null,
        passwordResetExpires: null,
        tokenVersion: { increment: 1 },
        // Following the emailed link proves the mailbox, like verification does.
        emailVerified: true,
        emailVerifyTokenHash: null,
        emailVerifyExpires: null,
        // An invited engineer resetting instead of accepting is fine too.
        inviteTokenHash: null,
        inviteExpires: null,
      },
    });
    accountFailures.reset(`login:${normEmail(user.email)}`);
    res.json({ message: 'Password updated. You can now log in with your new password.', email: user.email });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/auth/change-password { currentPassword, newPassword, confirmPassword } (signed in)
//
// Requires the current password, signs out every OTHER session (tokenVersion
// bump) and hands this device a fresh session so the user stays signed in.
router.post('/change-password', authenticateToken, changeLimiter, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New passwords do not match' });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user.userId } });
    if (!user) return res.status(401).json({ error: 'Invalid or expired token' });

    if (!user.passwordHash) {
      return res.status(400).json({ error: 'This account has no password yet. Use "Forgot password" on the sign-in page to set one.', code: 'PASSWORD_NOT_SET' });
    }
    if (typeof currentPassword !== 'string' || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
      return res.status(400).json({ error: 'Current password is incorrect', code: 'WRONG_PASSWORD' });
    }
    if (await bcrypt.compare(newPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Choose a password different from your current one' });
    }
    const weak = passwordProblem(newPassword, { email: user.email, name: user.name });
    if (weak) return res.status(400).json({ error: weak });

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await bcrypt.hash(newPassword, 12), tokenVersion: { increment: 1 }, passwordResetTokenHash: null, passwordResetExpires: null },
    });
    res.json({ message: 'Password changed. Other devices have been signed out.', ...issueSession(res, updated) });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/auth/me (protected)
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { id: true, name: true, email: true, role: true, authProvider: true, createdAt: true },
    });

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(user);
  } catch (err) {
    console.error('Me error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
