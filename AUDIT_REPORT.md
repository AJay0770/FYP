# BuildSite 360 – System Audit Report

**Date:** 2026-12-08  ·  **Branch:** `fix/system-audit` (from `feature/ui-redesign` @ `a118537`)
**Reference:** *BUILDSITE360_Scope.docx*, section 6 (Modules 6.1–6.9). The payment gateway (J) is not in that document. It is audited because it exists in the code.

All results below come from running the code against a real PostgreSQL database (`buildsite360_audit`, a separate database from the dev data) with local S3 storage running. A feature is only marked verified if its behaviour was exercised there.

---

## How it was tested

| Mechanism | What it covers | Result |
|---|---|---|
| Baseline e2e suite (before any change) | 560 requests / 720 assertions | 717 passed. 3 failed because object storage was down, which surfaced as an unexplained HTTP 500. |
| Defect probes (scratch script, 31 cases) | Each suspected defect, against the live API | **29 of 31 confirmed** before the fixes. **0 of 31** after. |
| Final e2e suite (`npm run test:e2e`) | 632 requests / 807 assertions, including the new folder *19 Audit regressions* (71 requests) and one new setup step in folder 18 | **807 / 807 passed** |
| Unit tests (`npm run test:unit`) | Estimation calculation module | 18 / 18 passed |
| Socket.io probe (9 cases) | Chat validation, access re-check, deactivated sockets | 9 / 9 passed |
| Concurrency probe | 10 simultaneous "consume 6" requests against 10 in stock | 1 accepted, 9 refused, final stock 4 (correct) |
| Client build (`vite build`) | All edited React files compile | Passed |
| Manual QA checklist | New steps 56–65 in `server/tests/manual-test-script.md` | **Not run in this session.** These steps need a person in a browser. |

The AI service (`python test_integration.py`) was not run. No AI-service code changed, and it needs a Python 3.10/3.11 environment with the YOLO and DeepFace models.

---

## A. Module compliance

Status scale: **Verified** = Fully Implemented and Verified · **Fixed** = Implemented but required fixes (fixed and verified here) · **Partial** = Partially Implemented · **Not impl.** = Not Implemented · **Unable** = Unable to Verify.

### 6.1 User Identity & Authorization Control: **Fixed** (profile management: **Partial**)
| Requirement | Status | Issues found → fix |
|---|---|---|
| Registration, login, JWT | Fixed | Verification emails went to any address that matched `x@y.z`, including domains that cannot receive mail. Sign-up now checks syntax and DNS (MX, or A/AAAA fallback; null-MX rejected) before creating the account or sending anything. |
| Email verification | Fixed | Sign-up said "Check your email" even when nothing was sent. The response now carries `emailSent` and an honest message. A recipient the SMTP server rejects rolls the account back. An abandoned unverified sign-up (link expired) no longer locks the real owner of the address out. Expired, invalid and reused tokens were already handled and are tested. |
| Password rules | Fixed | Added a 72-byte maximum (bcrypt silently ignored the rest), a common-password blocklist, and a rule against passwords containing the user's own name or email. An optional `confirmPassword` must match. bcrypt cost stays at 12. |
| Token expiry, invalid tokens | Fixed | Access tokens were trusted for 24h with no database check. A deactivated user, a logged-out session, or a changed role kept working until expiry. Every request (and every socket connection) now re-checks the user, and tokens carry `tv`, so logout and deactivation revoke them immediately. |
| RBAC (Admin / Engineer / Client) | Verified | Role check plus project-membership check on every project route (e2e `READ_SCOPE` and per-module tests). |
| Unauthorized-access prevention | Fixed | Inactive users could be picked as a project's client or assigned as engineers. Both are now refused. |
| Profile management | **Partial** | Only `GET /auth/me` exists. There is no edit-profile, change-password or forgot-password flow. Not built, per the audit rules. |
| Secure logout | Verified | Revokes refresh and access tokens (all of the user's sessions) and clears the cookie. |

### 6.2 Project Management: **Fixed**
| Requirement | Status | Notes |
|---|---|---|
| Multiple projects, details, client, dates, engineers | Verified | One transaction creates the project, an optional new client/engineer, cameras, and phases. |
| Field validation | Fixed | The address had no length limit (10,000 characters were accepted). Dates like year 1900 or 99999 were accepted. Limits: address ≤ 300, dates 2000–2100. |
| Valid IDs / assignments | Fixed | Existing checks were good. Deactivated accounts are now refused. Email checks for new client/engineer accounts match sign-up. |
| Updates, deletion, unauthorized modification | Verified | Membership plus role; returns 404 to non-members. Delete cascades via the schema. |

### 6.3 Construction Site Monitoring: **Fixed** (browser→storage upload: **Unable**)
| Requirement | Status | Issues found → fix |
|---|---|---|
| Daily updates, description, timestamp, history | Fixed | Description had no length limit (100,000 characters were accepted). Now ≤ 5,000 characters. History is newest-first and project-scoped. |
| Images and videos | Fixed | `mediaType` was always `IMAGE`. It is now derived from the files (`IMAGE` / `VIDEO` / `MIXED`). |
| Secure storage, upload validation | Fixed | `mediaUrls` accepted any string, including `javascript:` links and third-party URLs (stored XSS / hotlinking). Only objects in the project's own bucket are accepted now. The presign step accepted `text/html` for a `.jpg` (served back as HTML) and a missing or non-numeric `fileSize`. The Content-Type must now match the extension, the size is required, and file names are sanitised (no path traversal). |
| Actual browser PUT to storage | Unable | Presigned URLs are issued and validated (e2e). The browser upload itself needs a person (manual step 13). |

### 6.4 Live Site Monitoring: **Unable** (code reviewed; error paths verified)
Every stream, clip, device and detection route checks project membership (code review plus e2e). Without the AI service or a camera, e2e confirms these routes return clear `503`/`404` errors instead of crashing. Real streaming, multi-camera display and clip recording need camera hardware and the Python service. Use manual steps 20–23.

### 6.5 Labor Attendance: **Fixed** (face recognition: **Unable**)
| Requirement | Status | Notes |
|---|---|---|
| Worker registration | Fixed | The same employee ID could be enrolled twice on one project, splitting attendance across records. This now returns 409, checked before the slow AI call. Name and ID types/lengths and photo format/count are validated. |
| No duplicate attendance per day | Verified | DB unique `(workerId, date)` plus race handling; e2e. |
| Daily / weekly / monthly views, project-specific | Verified | e2e |
| Face capture and matching | Unable | Needs the AI service (Python 3.10/3.11, DeepFace) and a camera. |

### 6.6 Safety Monitoring: **Verified** pipeline (detection: **Unable**)
The alert pipeline (internal endpoint, cooldown, worker-in-same-project check, frame upload with graceful fallback, socket broadcast, history) is verified by e2e. Helmet and vest detection itself needs the YOLO model and a camera.

### 6.7 Material Management: **Fixed** (wastage per entry: **Partial**)
| Requirement | Status | Issues found → fix |
|---|---|---|
| Received / consumed quantities | Fixed | **Consumption was never checked against stock.** You could consume a material that was never received, or more than was in stock, and both returned `201`. Consumption is now checked inside a transaction with a per-project lock, so concurrent requests can't race. Edits and deletes that would drive stock negative are refused too (`409 INSUFFICIENT_STOCK`). |
| Field validation | Fixed | A non-text name returned 500. Blank names, 5,000-character names and year-9999 dates were accepted. Now: trimmed, length limits, quantity > 0, cost ≥ 0, date between 2000 and today. |
| Duplicate/inconsistent materials | Fixed | "Cement" and "cement " were two separate materials. Names now reuse the existing spelling, and summaries group case-insensitively. |
| Available stock, project summaries, cost | Fixed | Reports computed "remaining" from the report window only. Stock delivered earlier and used in the window raised a false discrepancy. Stock is now cumulative to the end of the window, and usage/cost are per window. |
| Wastage | Partial | Wastage % exists on BOQ lines (estimates). Material entries have no wastage field. |

### 6.8 Communication & Chat: **Fixed**
| Requirement | Status | Issues found → fix |
|---|---|---|
| Real-time, project rooms, persistence, history | Verified | Socket probe plus e2e. |
| Permissions | Fixed | An engineer removed from a project kept posting through an already-joined socket. Access is now re-checked on every message. Deactivated users can't connect. |
| Message validation | Fixed | No length limit on messages. Attachments accepted any URL. Now: ≤ 4,000 characters, text only, and attachments must be uploaded through the chat presign. |

### 6.9 Reporting & Analytics: **Fixed** (scheduled send: **Unable**)
| Requirement | Status | Issues found → fix |
|---|---|---|
| Summaries, attendance, materials, charts | Fixed | `?startDate=notadate` caused a 500. A reversed date range silently returned empty data. Both are now 400 with a message (shared by analytics and reports). Stock figures fixed (see 6.7). |
| Downloadable PDF | Fixed | With storage down, generation returned a bare 500. It now returns 503 "File storage is unavailable…", and no report row points at a missing PDF. Verified generating with storage up. |
| Automatic daily/weekly | Unable | The cron is registered, but `DISABLE_CRON=true` in the test server. Emailing reports needs SMTP. |

### J. Payment Gateway (not in the module document): **Fixed** (sandbox only)
| Issue | Severity | Fix |
|---|---|---|
| Starting a checkout on an ACTIVE plan immediately switched `plan`, so a PRO admin who merely opened an ENTERPRISE checkout got ENTERPRISE limits without paying. | **Critical** | New `pendingPlan`/`pendingReference` columns. `plan` changes only when a verified payment callback confirms that exact order. |
| A failed or cancelled payment callback set an already-paid subscription to EXPIRED. | High | A failure only discards that pending checkout. |
| A replayed "paid" callback extended the billing date again. | High | Idempotent: an already-activated reference is acknowledged as a duplicate. Activation is a conditional update, so two concurrent deliveries activate exactly once. |
| The paid amount was never compared with the plan price. | Medium | If the callback reports an amount, it must equal the plan price. |
| An ACTIVE subscription never lapsed after `nextBillingDate`. | Medium | Project limits treat a lapsed subscription as inactive. The API reports `effectiveStatus: LAPSED`. |

---

## B. Error-handling report

| # | Problem (where) | Before | After |
|---|---|---|---|
| 1 | BOQ line delete when a linked expense had been edited (DB trigger) | 500 "Internal server error" | Works. The migration lets FK `SET NULL` touch voided rows. |
| 2 | Rate/wage above `Decimal(14,2)`; quantity × rate overflow (BOQ, labour, equipment, benchmark) | 500 | 400. Correct `PRICE` range, and Postgres 22003 is mapped to a clear message. |
| 3 | Invalid/reversed analytics or report dates | 500 / silent empty result | 400 with a message |
| 4 | Report generation with storage down | 500 | 503 with a message; no orphan row |
| 5 | Non-text fields (material name, camera name) | 500 (Prisma validation error) | 400 |
| 6 | Sign-up when the email could not be sent | "Check your email" (false) | `emailSent:false` plus the reason |
| 7 | Client: network down or timeout | Generic "Failed to …" or an endless spinner (no timeout) | 30s timeout (longer for scans/enrolment/reports) and "Cannot reach the server…" / "took too long" |
| 8 | Client: access token expired after 24h | Every panel errored with 401 | Silent refresh and retry; if that fails, one redirect to Log in with "Your session has ended…" |
| 9 | Client: removing an actual expense | Unhandled promise rejection, no message | Error shown |
| 10 | Client: deactivated user mid-session | Kept working | Signed out with the deactivation message |

Server errors keep the existing shape (`console.error('<Context> error:', err)` plus a generic `{ error }`). No stack traces or Prisma messages reach the client. Email-domain warnings log only the domain, never the address.

---

## C. Validation report (rules now enforced on the server; the client mirrors the user-facing ones)

| Area | Rules |
|---|---|
| Email (sign-up, invites, admin-created users, new client/engineer in a project) | ≤ 254 chars, local part ≤ 64, dot-atom local part, LDH domain labels, alphabetic TLD. The domain must have MX (non-null) or A/AAAA records. If DNS itself fails, the address is allowed with a warning, because the emailed link still gates login. Case-insensitive duplicate check. |
| Password | 8–72 bytes, a letter and a number, not on the common list, not containing the name or email local part, confirmation must match. |
| Names | Trimmed, inner whitespace collapsed, ≤ 120 chars (users, workers, materials). Cameras ≤ 80. |
| Project | Name ≤ 120, address ≤ 300, dates 2000–2100 with completion ≥ start, GPS within range, client/engineers must exist with the right role and be active. |
| Material entry | Name ≤ 120, category ≤ 60, type RECEIVED/CONSUMED, 0 < quantity ≤ 10¹², 0 ≤ unit cost ≤ 10¹², date 2000…today, BOQ line in the same project, **stock never below zero**. |
| Actual expense | Amount 0.01…10¹⁴, date 2000…today, phase/BOQ line in the same project, BOQ line's phase consistent with the chosen phase. |
| Estimation | Rates/wages/prices ≤ 999,999,999,999.99 (column limit). BOQ quantity ≤ 10¹². Computed totals that don't fit return 400. |
| Uploads | Allowed extension per feature, Content-Type must match the extension, `fileSize` required (number, > 0, ≤ limit), file name sanitised. Saved media must be objects in the project's bucket, with type matching the extension. ≤ 20 files per update. |
| Workers | Employee ID ≤ 40 of `[A-Za-z0-9._/-]`, unique per project (case-insensitive). 1–25 base64 photos. |
| Chat | Text ≤ 4,000 chars. Attachments only from the chat presign. Shared media must belong to the project. |
| Analytics / reports | Valid dates, start ≤ end, range ≤ 5 years. |

---

## D. Database integrity report

| Finding | Action |
|---|---|
| `actual_expenses_guard` trigger blocked the FK `ON DELETE SET NULL` on voided rows, so deleting a BOQ line or phase with edit history failed. | Migration `20261208120000_audit_integrity_fixes` replaces the function. A void row may only have `phaseId`/`boqItemId` cleared; every other immutability rule is unchanged. |
| Concurrent stock consumption could overdraw. | Per-project `pg_advisory_xact_lock` inside the material transaction (verified: 1 of 10 concurrent requests accepted). |
| Subscription had one `plan` field shared by "paid" and "requested" state. | Added `pendingPlan`, `pendingReference` (unique). |
| Duplicate material names by case/whitespace | Canonical naming on write; case-insensitive aggregation on read. |
| Duplicate worker employee IDs | App-level check (409). **A DB unique index was deliberately not added**, because existing databases may already hold duplicates and the migration would fail. Add `@@unique([projectId, employeeId])` after cleaning the data. |
| Schema vs migrations | `prisma migrate diff` (database → schema) reports no drift. |
| Existing integrity measures confirmed | FKs with cascade/restrict as designed, unique `(workerId, date)`, `(projectId, engineerId)`, append-only price history, frozen finalized estimates, transactional project creation. |

---

## E. Security report

| Vulnerability | Severity | Fix |
|---|---|---|
| Unpaid plan upgrade via checkout | Critical | Pending-plan model (see J). |
| Access tokens not revocable (deactivated / logged-out users kept access up to 24h; stale role in token) | High | DB re-check per request and socket, plus a `tv` claim. Role is taken from the database. |
| Stored XSS / arbitrary links via `mediaUrls`, media `url`, chat `fileUrl` | High | Bucket-prefix allowlist. |
| Content-Type spoofing on presigned uploads (HTML served from storage) | High | Content-Type must match the extension. |
| Unassigned engineer kept access to project chat over an open socket | Medium | Per-message access re-check. |
| Passwords > 72 bytes silently truncated; common passwords allowed | Medium | Policy (see C). |
| Email-squatting via abandoned unverified sign-ups | Low | Reclaimable after the link expires. |
| Path traversal characters in upload keys | Low | File names sanitised. |
| Confirmed safe | — | Prisma parameterised queries (raw SQL uses tagged templates only), bcrypt 12, hashed one-time tokens, constant-time internal token, raw-body webhook HMAC, auth rate limiting (in memory), and no `passwordHash`/`faceEmbedding` in responses (e2e `NO_LEAK`). |

---

## F. Testing report (summary; full cases are in folder *19 Audit regressions* of `server/tests/e2e.postman_collection.json`)

| Group | Cases | Expected | Actual |
|---|---|---|---|
| Email & accounts | 11 | Undeliverable domain, malformed or spaced email, long name, > 72-byte, common or name-based password, and mismatched confirmation are all refused. Response reports `emailSent`. | Pass |
| Sessions | 8 | Deactivated user's token refused, deactivated engineer not assignable, token revoked by logout | Pass |
| Projects | 2 | Long address and year-1900 date refused | Pass |
| Materials | 13 | No consumption without stock, case-insensitive naming, overdraw/shrink/delete refused, 6 left, invalid fields refused, nothing invalid saved | Pass |
| Actual expenses & trigger | 9 | Zero amount, future date and phase mismatch refused; BOQ line delete works and history is kept | Pass |
| Estimation overflow | 3 | 400, not 500 | Pass |
| Analytics / reports | 3 | 400 for bad dates | Pass |
| Uploads & links | 10 | `javascript:` and external links, oversized description, wrong Content-Type, missing or non-numeric size are refused. Path stripped. Video stored as VIDEO. | Pass |
| Cameras & workers | 3 | Non-text name 400, duplicate employee ID 409, bad ID 400 | Pass |
| Billing | 9 | Unpaid checkout and failed payment change nothing, amount mismatch 400, paid activates, replay is a duplicate | Pass |
| Socket chat (probe) | 9 | See section A, 6.8 | Pass |
| Concurrency (probe) | 1 | Exactly one consumption accepted | Pass |
| Existing suite | 560 requests | Unchanged behaviour except the intentional changes below | Pass |

**Existing tests updated for intentional behaviour changes:** two sign-ups used `password123` (now blocked); presign tests now send `fileSize`; media tests now use a real bucket URL instead of a hard-coded stale one; one material test now records the delivery before consuming it. **Remaining failures: none.**

---

## G. Remaining issues and manual configuration

1. **SMTP**: configure a real `SMTP_*` provider. Until then the server reports that emails were not sent. Mailbox existence can only be proven by the user clicking the link; no service can guarantee it.
2. **EasyPaisa**: the webhook signature scheme and the amount field name are placeholders (see `server/BILLING_SANDBOX.md`). Confirm them against EasyPaisa's real merchant spec before taking money.
3. **AI service and cameras**: face enrolment and matching, helmet/vest detection and live streams need the Python 3.10/3.11 service, models and camera hardware. Run `python test_integration.py` and manual steps 20–33.
4. **Object storage in production**: a presigned PUT cannot enforce the file size by itself. Switch to presigned POST with `content-length-range`, or a bucket policy, if strict size limits matter.
5. **Not implemented (not built, per the audit rules):** profile editing, change/forgot password, camera deletion, per-entry material wastage.
6. **Rate limiter** is in-memory (single process). Move it to a shared store if the API is scaled out.
7. **Logout ends all of the user's sessions** (every device). This is by design of `tokenVersion`; per-device sessions would need a session table.
8. **Worker employee-ID uniqueness**: add the DB constraint once existing data is clean (see D).
9. **E2E environment**: `npm run test:e2e` now needs `EMAIL_DOMAIN_ALLOWLIST=example.com,test.com` in `server/.env` (documented in `.env.example`; ignored in production). The registration "undeliverable domain" test needs working DNS on the test machine.
10. **Manual checklist steps 56–65** were added but have not been run by a person yet.
