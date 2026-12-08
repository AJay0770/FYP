const express = require('express');
const router = express.Router();
const prisma = require('../utils/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { newOneTimeToken, clientUrl, INVITE_TTL_MS } = require('../utils/authTokens');
const { sendInviteEmail } = require('../services/emailService');

// Every route here is ADMIN only.
router.use(authenticateToken, authorizeRole('ADMIN'));

// Syntax + mail-capable domain; accepting the invite is what proves the mailbox.
const { checkDeliverableEmail } = require('../utils/emailAddress');
const ROLES = ['ADMIN', 'ENGINEER', 'CLIENT'];
// Roles this endpoint may create. Engineers only: clients sign themselves up
// (or are created with a project), and a second ADMIN stays an out-of-band
// decision.
const INVITABLE_ROLES = ['ENGINEER'];

// Never select password/token hashes or tokenVersion into a response.
const PUBLIC_FIELDS = {
  id: true, name: true, email: true, role: true, isActive: true, emailVerified: true,
  authProvider: true, createdAt: true, passwordHash: true, inviteExpires: true,
  _count: { select: { assignedProjects: true, clientProjects: true } },
};

// passwordHash is selected only to work out whether an invite is still
// pending; it is stripped here and never leaves the server.
function toPublic({ passwordHash, inviteExpires, ...user }) {
  return {
    ...user,
    invitePending: !passwordHash && user.authProvider === 'LOCAL',
    inviteExpired: !passwordHash && user.authProvider === 'LOCAL' && (!inviteExpires || inviteExpires < new Date()),
  };
}

async function sendInvite(user) {
  const { token, tokenHash, expiresAt } = newOneTimeToken(INVITE_TTL_MS);
  await prisma.user.update({ where: { id: user.id }, data: { inviteTokenHash: tokenHash, inviteExpires: expiresAt } });
  const link = `${clientUrl()}/accept-invite?token=${token}`;
  try {
    return await sendInviteEmail({ to: user.email, name: user.name, link });
  } catch (mailErr) {
    // The account exists; the admin can resend. Report rather than fail -
    // unless the mail server refused the mailbox itself (see POST /users).
    console.error('Invite email error:', mailErr.code || mailErr.message);
    const rejected = mailErr.code === 'EENVELOPE' || (Number(mailErr.responseCode) >= 550 && Number(mailErr.responseCode) <= 553);
    return { sent: false, skipped: false, rejected, reason: 'Email could not be sent' };
  }
}

// GET /api/admin/users?role=ENGINEER|CLIENT|ADMIN
router.get('/users', async (req, res) => {
  try {
    const { role } = req.query;
    if (role && !ROLES.includes(role)) {
      return res.status(400).json({ error: 'role must be ADMIN, ENGINEER or CLIENT' });
    }
    const users = await prisma.user.findMany({
      where: role ? { role } : {},
      select: PUBLIC_FIELDS,
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    res.json(users.map(toPublic));
  } catch (err) {
    console.error('Admin list users error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/users { name, email, role }
//
// Creates an ENGINEER with no usable password and emails a one-time "set your
// password" link. The admin never sets or sees the password.
router.post('/users', async (req, res) => {
  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    const role = req.body?.role || 'ENGINEER';

    if (!name || name.length > 120) {
      return res.status(400).json({ error: 'A name of up to 120 characters is required' });
    }
    if (!INVITABLE_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Only ENGINEER accounts can be created here' });
    }
    // Never create an account (or send an invite) for an address that can't receive mail.
    const checked = await checkDeliverableEmail(req.body?.email);
    if (!checked.ok) return res.status(400).json({ error: checked.error, code: 'EMAIL_UNDELIVERABLE' });
    const { email } = checked;
    if (await prisma.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true } })) {
      return res.status(409).json({ error: 'A user with that email already exists' });
    }

    const user = await prisma.user.create({
      data: { name, email, role, passwordHash: null, authProvider: 'LOCAL', emailVerified: true },
      select: { id: true, name: true, email: true },
    });
    const invite = await sendInvite(user);
    if (invite.rejected) {
      // No mailbox behind the address: undo the account rather than leave an
      // engineer nobody can ever activate.
      await prisma.user.delete({ where: { id: user.id } }).catch(() => {});
      return res.status(400).json({ error: 'That email address was rejected by the mail server. Check it for typos.', code: 'EMAIL_UNDELIVERABLE' });
    }

    const created = await prisma.user.findUnique({ where: { id: user.id }, select: PUBLIC_FIELDS });
    res.status(201).json({ user: toPublic(created), invite: { sent: invite.sent, skipped: invite.skipped } });
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A user with that email already exists' });
    console.error('Admin create user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/users/:id/resend-invite - a fresh 72h link; the old one stops working.
router.post('/users/:id/resend-invite', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, name: true, email: true, passwordHash: true, authProvider: true, isActive: true } });
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.passwordHash || user.authProvider !== 'LOCAL') {
      return res.status(400).json({ error: 'This user has already set up their account' });
    }
    if (!user.isActive) return res.status(400).json({ error: 'Reactivate the user before resending the invitation' });
    const invite = await sendInvite(user);
    res.json({ invite: { sent: invite.sent, skipped: invite.skipped } });
  } catch (err) {
    console.error('Admin resend invite error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/admin/users/:id { isActive }
//
// Deactivate / reactivate. Deactivating also bumps tokenVersion so every
// outstanding refresh cookie dies with it. Role changes aren't offered here;
// an admin can never deactivate or demote themselves (that could leave the
// company without an admin).
router.patch('/users/:id', async (req, res) => {
  try {
    const { isActive, role } = req.body || {};
    const isSelf = req.params.id === req.user.userId;

    if (role !== undefined) {
      if (isSelf && role !== 'ADMIN') return res.status(400).json({ error: 'You cannot demote yourself' });
      return res.status(400).json({ error: 'Changing roles is not supported' });
    }
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ error: 'isActive must be true or false' });
    }
    if (isSelf && isActive === false) {
      return res.status(400).json({ error: 'You cannot deactivate your own account' });
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive, ...(isActive ? {} : { tokenVersion: { increment: 1 } }) },
      select: PUBLIC_FIELDS,
    });
    res.json(toPublic(user));
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'User not found' });
    console.error('Admin update user error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
