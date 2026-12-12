// Mirror of server/src/utils/passwordPolicy.js, for instant feedback while
// typing. The server is the authority - it re-checks every password it stores
// (including the full common-password list).
export const PASSWORD_HINT = 'At least 8 characters, with letters and numbers. Avoid common passwords and your own name.'

// The most obvious ones, so the form can say so before submitting.
const COMMON = new Set([
  'password1', 'password12', 'password123', 'password1234', 'passw0rd', 'abc12345', 'abcd1234', 'qwerty123',
  'qwerty12', 'asdf1234', 'iloveyou1', 'welcome1', 'welcome123', 'letmein1', 'admin123', 'admin1234',
  'test1234', 'hello123', 'pakistan1', 'pakistan123', '1q2w3e4r', 'a1b2c3d4', 'aa123456',
])

// bcrypt (server side) only uses the first 72 bytes.
const byteLength = (s) => new TextEncoder().encode(s).length

/**
 * Returns an error message, or '' when the password is acceptable.
 * `context` may hold { name, email } to refuse a password built from them.
 */
export function passwordProblem(password, context = {}) {
  if (!password) return ''
  if (password.length < 8) return 'Use at least 8 characters'
  if (byteLength(password) > 72) return 'Use at most 72 characters'
  if (!/[A-Za-z]/.test(password)) return 'Include at least one letter'
  if (!/[0-9]/.test(password)) return 'Include at least one number'
  const lower = password.toLowerCase()
  if (COMMON.has(lower)) return 'This password is too common'
  const local = (context.email || '').split('@')[0].toLowerCase()
  const name = (context.name || '').replace(/\s+/g, '').toLowerCase()
  if ((local.length >= 4 && lower.includes(local)) || (name.length >= 4 && lower.includes(name))) {
    return "Don't use your name or email in the password"
  }
  return ''
}

export const isPasswordValid = (password, context) => Boolean(password) && !passwordProblem(password, context)

/** Inline error for a "Confirm password" field: only once something is typed. */
export const confirmProblem = (password, confirm) => (confirm && confirm !== password ? 'Passwords do not match' : '')

// Same shape the server accepts (server/src/utils/emailAddress.js); the server
// additionally checks the domain can receive mail.
const EMAIL_PATTERN = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$/

/** Returns an error message for a typed email, or '' (empty input is not an error yet). */
export function emailProblem(email) {
  const v = (email || '').trim()
  if (!v) return ''
  if (v.length > 254 || !EMAIL_PATTERN.test(v)) return 'Enter a valid email address, like name@example.com'
  return ''
}
