// Mirror of server/src/utils/passwordPolicy.js, for instant feedback while
// typing. The server is the authority - it re-checks every password it stores.
export const PASSWORD_HINT = 'At least 8 characters, with letters and numbers.'

/** Returns an error message, or '' when the password is acceptable. */
export function passwordProblem(password) {
  if (!password) return ''
  if (password.length < 8) return 'Use at least 8 characters'
  if (!/[A-Za-z]/.test(password)) return 'Include at least one letter'
  if (!/[0-9]/.test(password)) return 'Include at least one number'
  return ''
}

export const isPasswordValid = (password) => Boolean(password) && !passwordProblem(password)

/** Inline error for a "Confirm password" field: only once something is typed. */
export const confirmProblem = (password, confirm) => (confirm && confirm !== password ? 'Passwords do not match' : '')
