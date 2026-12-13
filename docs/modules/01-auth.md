# Module 1: User Identity & Authorization

**Purpose:** let people create accounts safely, prove their email, sign in and out, recover a lost password, and make sure each role (Admin, Engineer, Client) can do only what it should, on the server, not just in the UI. Scope doc §6.1.

## Role policy (decided)
- **Self sign-up always creates a CLIENT.** A `role` sent in the body is ignored.
- **Engineers** are created by an Admin and receive an emailed invite link to set their own password (72 h, single use).
- **Admins** exist only via seeding or an existing admin. No public path creates one.
- Clients can record camera clips but never see worker identities (names, IDs, who violated what). This is enforced in the API (`server/src/utils/workerPrivacy.js`).

## User stories
| Role | Story |
|---|---|
| New user | Registers with name, email, password and confirmation; gets a verification email; can't sign in until verified; can resend the link (rate limited). |
| Anyone | Forgets their password → gets an emailed reset link (1 h, single use) → sets a new one; every session is signed out. |
| Signed-in user | Changes their password (needs the current one); other devices are signed out, this one stays in. |
| Admin | Invites engineers, deactivates accounts (their sessions die immediately), changes roles. |
| Engineer | Accepts the invite, sets a password, sees only assigned projects. |
| Client | Sees only their own projects. |

## Flow
Register → email link (`/verify-email?token=`) → login → access token (24 h, in memory) + httpOnly refresh cookie (7 d) → each API call re-checks the user in the DB (active? token version?) → logout bumps `tokenVersion`, killing every access and refresh token.

## API (`/api/auth`, `/api/admin`)
| Method & path | Who | Notes |
|---|---|---|
| POST `/auth/register` | public | Rate limited; strong password; duplicate email → 409; DNS check that the domain can receive mail |
| POST `/auth/verify-email` | public | Single use; expired → `TOKEN_EXPIRED` |
| POST `/auth/resend-verification` | public | Same answer for any email; 1/min per address |
| POST `/auth/login` | public | **Same 401 for unknown, Google-only, invited and wrong-password**; dummy bcrypt for timing; **10 failures lock the account for 15 min** |
| POST `/auth/forgot-password` | public | Same answer for any email; 10/15 min per IP, 1/min per address |
| POST `/auth/reset-password` | public | Token + password + confirmation; signs out everywhere |
| POST `/auth/change-password` | signed in | Needs the current password; returns a fresh session |
| POST `/auth/refresh`, `/auth/logout`, GET `/auth/me` | — | Refresh cookie `HttpOnly; SameSite` (`COOKIE_SAMESITE`) |
| POST `/auth/google`, `/auth/accept-invite` | public | Google ID token verified server-side; invite password |
| `/admin/users` (GET, POST, PATCH, resend-invite) | ADMIN | Invite engineers, deactivate, change role |

## Data
`users`: `passwordHash` (bcrypt 12), `tokenVersion`, `emailVerified`, `emailVerifyTokenHash`/`Expires`, `inviteTokenHash`/`Expires`, **`passwordResetTokenHash`/`Expires`**, `isActive`, `role`. Every one-time token is stored only as a **SHA-256 hash**, so a leaked DB row can't be used as a link.

## AI touch-points
None.

## Tests: `npm test` → e2e folders `01 Auth` (17), `01b Auth…` (49), `19 Audit regressions` (part), **`20 Password recovery & login hardening` (38)**: all passing.
They cover: role in the body ignored; weak, mismatched and duplicate registrations; unverified login blocked; verify, resend, expiry and single use; forgot (same answer, rate limit); reset (valid, expired, unknown, reused, weak); change (wrong current, mismatch, weak, same as current, old session rejected, new one works); no enumeration; lockout after 10 failures without affecting other accounts; `SameSite` and `HttpOnly` on the cookie; logout and deactivation revoke at once. Browser flow (forgot → link → reset → login → change) verified with Playwright.

## Known limitations
- Rate limits are in memory (single process). Use Redis if the API is ever scaled out.
- Without SMTP configured, emails aren't sent; in dev the link is logged to the server console.
- No 2FA.

## 2-minute demo
1. `/register` with a weak password → inline error; strong password → "Check your email". Login → "verify your email first".
2. Show the link in the server console (or Mailpit/inbox), open it → verified → log in.
3. Log out → "Forgot password?" → link → new password → log in.
4. User menu → **Change password** → "other devices signed out".
5. As Admin: Team → invite an engineer → (link) → engineer sets a password. Deactivate them → their open tab is signed out on its next request.
