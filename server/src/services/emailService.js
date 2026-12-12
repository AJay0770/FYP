const nodemailer = require('nodemailer');

/**
 * SMTP is only wired up when real credentials are present.
 *
 * If SMTP_USER/SMTP_PASS are missing or still the .env.example placeholders, the
 * service logs what it *would* have sent and reports `skipped` instead of
 * attempting delivery. Two reasons: unconfigured cron jobs shouldn't throw on
 * every run, and a half-configured environment must never fire real email at
 * real client addresses by accident.
 */
const PLACEHOLDER_VALUES = new Set([
  undefined,
  '',
  'your-mailtrap-user',
  'your-mailtrap-pass',
]);

function isConfigured() {
  return (
    !PLACEHOLDER_VALUES.has(process.env.SMTP_USER) &&
    !PLACEHOLDER_VALUES.has(process.env.SMTP_PASS) &&
    !!process.env.SMTP_HOST
  );
}

let transporter = null;
function getTransporter() {
  if (transporter) return transporter;

  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: Number(process.env.SMTP_PORT) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });

  return transporter;
}

async function sendReportEmail({ to, projectName, reportType, pdfUrl, range }) {
  const subject = `${reportType} report — ${projectName}`;
  const text = [
    `${reportType} report for ${projectName}`,
    range ? `Period: ${range.from.slice(0, 10)} to ${range.to.slice(0, 10)}` : null,
    '',
    `Download: ${pdfUrl}`,
    '',
    'BuildSite 360',
  ]
    .filter(Boolean)
    .join('\n');

  if (!isConfigured()) {
    console.log(
      `[email skipped — SMTP not configured] would send "${subject}" to ${to} with ${pdfUrl}`
    );
    return { sent: false, skipped: true, reason: 'SMTP not configured' };
  }

  const info = await getTransporter().sendMail({
    from: process.env.SMTP_FROM || 'BuildSite 360 <noreply@buildsite360.local>',
    to,
    subject,
    text,
  });

  return { sent: true, skipped: false, messageId: info.messageId };
}

/**
 * Account emails carry a one-time link. Without SMTP the link is logged so a
 * developer can still click through the flow - but only outside production:
 * a production log must never contain a live verification/invite token.
 */
async function sendAccountEmail({ to, subject, text, link }) {
  if (!isConfigured()) {
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[email skipped - SMTP not configured] "${subject}" to ${to}\n  link (dev only): ${link}`);
    } else {
      console.warn(`[email skipped - SMTP not configured] "${subject}" to ${to} (link withheld in production)`);
    }
    return { sent: false, skipped: true, reason: 'SMTP not configured' };
  }
  const info = await getTransporter().sendMail({
    from: process.env.SMTP_FROM || 'BuildSite 360 <noreply@buildsite360.local>',
    to,
    subject,
    text,
  });
  return { sent: true, skipped: false, messageId: info.messageId };
}

function sendVerificationEmail({ to, name, link }) {
  return sendAccountEmail({
    to,
    link,
    subject: 'Verify your BuildSite 360 email',
    text: [
      `Hi ${name || 'there'},`,
      '',
      'Confirm your email address to finish creating your BuildSite 360 account:',
      link,
      '',
      'This link expires in 24 hours and can be used once.',
      "If you didn't create an account, you can ignore this email.",
    ].join('\n'),
  });
}

function sendInviteEmail({ to, name, link }) {
  return sendAccountEmail({
    to,
    link,
    subject: "You've been invited to BuildSite 360",
    text: [
      `Hi ${name || 'there'},`,
      '',
      'An administrator created a BuildSite 360 engineer account for you.',
      'Set your password to get started:',
      link,
      '',
      'This link expires in 72 hours and can be used once.',
    ].join('\n'),
  });
}

function sendPasswordResetEmail({ to, name, link }) {
  return sendAccountEmail({
    to,
    link,
    subject: 'Reset your BuildSite 360 password',
    text: [
      `Hi ${name || 'there'},`,
      '',
      'Someone (hopefully you) asked to reset the password for this account. Choose a new one here:',
      link,
      '',
      'This link expires in 1 hour and can be used once. Resetting signs out every device.',
      "If you didn't ask for this, you can ignore this email - your password stays the same.",
    ].join('\n'),
  });
}

module.exports = { sendReportEmail, sendVerificationEmail, sendInviteEmail, sendPasswordResetEmail, isConfigured };
