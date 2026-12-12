const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { passwordProblem } = require('../utils/passwordPolicy');
const { hashToken, newOneTimeToken, clientUrl, issueSession, signAccessToken, VERIFY_TTL_MS } = require('../utils/authTokens');
const { rateLimit, emailKey } = require('../utils/rateLimit');
const { sendVerificationEmail } = require('../services/emailService');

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

    const user = await findByEmail(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (!user.passwordHash) {
      // No password at all: a Google-only account, or an invited engineer who
      // hasn't set one yet. Tell them which way in actually works.
      if (user.googleId || user.authProvider === 'GOOGLE') {
        return res.status(400).json({ error: 'This account uses Google sign-in. Use "Continue with Google" instead.', code: 'USE_GOOGLE' });
      }
      return res.status(400).json({ error: 'This account has no password yet. Use the link in your invitation email to set one.', code: 'PASSWORD_NOT_SET' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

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

    res.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
    });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout error:', err);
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
