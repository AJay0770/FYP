# How to check and test the audit fixes

This is the hands-on companion to `AUDIT_REPORT.md`. It shows how to get the branch running, run the automated checks, and verify each fix yourself in the browser and with simple API calls.

---

## 1. Get the branch running

```bash
git fetch
git checkout fix/system-audit
npm install                      # from the repo root (workspaces)
cd server
npx prisma migrate deploy        # applies 20261208120000_audit_integrity_fixes
npx prisma generate
```

Add this line to `server/.env` (see `.env.example`):

```
EMAIL_DOMAIN_ALLOWLIST=example.com,test.com
```

It lets the test fixtures' fake domains skip the "can this domain receive mail" DNS check. It is ignored when `NODE_ENV=production`. Leave it out if you want to see `@example.com` addresses rejected.

Start everything (three terminals):

```bash
npm run storage          # S3-compatible storage (needed for uploads and PDFs)
npm run dev:server       # API on :3000
npm run dev:client       # web app on :5173
```

> **Warning:** `npm run test:e2e` and `npm run seed:full` **wipe and reseed** the database in `DATABASE_URL`. To keep your own data, point `DATABASE_URL` at a separate database first, e.g. `.../buildsite360_test`, then run `npx prisma migrate deploy` once.

Seeded logins after `npm run seed:full` (password `password123` for all):
`admin@test.com`, `engineer1@test.com` (assigned to Riverside Tower), `engineer2@test.com` (not assigned), `client1@test.com` (owns Riverside Tower), `client2@test.com`.

---

## 2. Automated checks (≈2 minutes)

```bash
cd server
npm run test:unit        # expect: 18 pass, 0 fail
npm run test:e2e         # needs the API running; expect: 632 requests, 0 failed assertions
```

Folder **"19 Audit regressions"** in the e2e output has one test per fixed defect. If anything in it fails, the matching section below tells you what the behaviour should be.

The test "Register: domain that cannot receive mail" needs working DNS on your machine. Offline, the server deliberately allows the address (DNS unreachable is treated as "unknown"), so that one test fails.

---

## 3. Manual checks in the browser

Each check gives the steps, the expected result, and how to confirm nothing invalid was saved.

### 3.1 Sign-up and email (Module 6.1)

| # | Do this on **Create an account** | Expect |
|---|---|---|
| 1 | Email `a@b`, or `john doe@gmail.com` | Inline "Enter a valid email address"; **Create account** stays disabled. |
| 2 | Email `someone@no-such-domain-xyz.invalid`, valid password | Server error: *The email domain "no-such-domain-xyz.invalid" cannot receive email*. No account exists: logging in with it says "Invalid email or password". |
| 3 | Password `password1` | "This password is too common". |
| 4 | Name `Zubair Khan`, password `zubairkhan77` | "Don't use your name or email in the password". |
| 5 | A password longer than 72 characters | "Use at most 72 characters". |
| 6 | Different text in **Confirm password** | "Passwords do not match"; button disabled. |
| 7 | A valid sign-up while SMTP is **not** configured | The card is titled **Account created** and says the email could *not* be sent. It must **not** say "Check your email". With SMTP configured you get **Check your email** instead. |
| 8 | Log in with the account from step 7 before verifying | "Please verify your email address before logging in" plus a resend option. |

In development, the verification link is printed in the API console (`link (dev only): …`) when SMTP isn't configured. Open it to finish verification.

### 3.2 Sessions end immediately (Module 6.1)

1. Log in as `engineer1@test.com` in two browser windows (use one normal and one private window).
2. In window A, click **Log out**.
3. In window B, click any project.
   **Expect:** you are returned to **Log in** with "Your session has ended. Please log in again." Not a page full of errors.
4. As `admin@test.com`, open **Team** and deactivate a user who is logged in elsewhere. Their next click signs them out with the deactivation message.
5. Stop the API server (Ctrl+C) and click around the app.
   **Expect:** "Cannot reach the server. Check your internet connection and try again." Restart the server and press **Retry**.

### 3.3 Projects (Module 6.2)

On **New project** (as admin):
- Type a completion date earlier than the start date → "Completion cannot be before the start date", and **Create** is disabled.
- Choose **New client** with email `x@no-such-domain-xyz.invalid` → the server refuses it: "The new client's email: the email domain … cannot receive email".
- Deactivate an engineer on **Team**, then try to assign them to a project → "That engineer account is deactivated".

### 3.4 Materials and stock (Module 6.7)

The key fix. Open **Riverside Tower → Materials** as `engineer1@test.com`.

| # | Do this | Expect |
|---|---|---|
| 1 | **Add material** → Type *Consumed*, name `Unobtainium`, quantity 5 | "No "Unobtainium" is in stock. Record the delivery first." |
| 2 | Add *Received* `Gravel`, quantity 10, unit cost 100, today's date | Saved. The stock table shows Gravel with 10 remaining. |
| 3 | Add *Consumed* `gravel` (lower case), quantity 4 | Saved **under the existing "Gravel" row**, not a new row. Remaining 6. While you type, the quantity field shows "In stock: 10". |
| 4 | Add *Consumed* `Gravel`, quantity 7 | "Only 6 "Gravel" in stock". |
| 5 | Edit the *Received* entry down to quantity 3 | Refused: "Not enough "Gravel" in stock…" |
| 6 | Delete the *Received* entry | Refused (the 4 consumed came from it). |
| 7 | Pick a date in the future | "Date cannot be in the future". |
| 8 | Quantity `0`, or a name of only spaces | "Quantity must be a number greater than 0" / "All fields are required". |

After the rejections, the **Entries** list contains no Unobtainium row, no blank names, and no future dates. That's how you confirm nothing invalid was saved.

The server enforces the same rules even if the form is bypassed (see §4).

### 3.5 Actual expenses and the estimate (Module 6.7 / budget)

Open **Riverside Tower → Budget → Actual expenses**:
- Amount `0` → "Enter an amount above 0"; **Save** is disabled.
- A future date → "…the date cannot be in the future".
- Choose a **BOQ item** → its phase is filled in automatically. Choosing a different phase afterwards shows "This BOQ item belongs to a different phase".
- Stop the API server, then **Remove** an expense → an error message appears (it used to fail silently).

The fixed crash:
1. In the **Estimate → BOQ** step, add a line, e.g. "Test line", 10 bags at 100.
2. Record an actual expense linked to that BOQ item.
3. **Edit** the expense (any change).
4. Delete the BOQ line.

**Expect:** the line is deleted. Before the fix this showed "Internal server error". With **Show history** ticked, both expense rows are still listed.

Overflow: in the BOQ, enter rate `99999999999999` → "Rate must be 999999999999 or less". Enter quantity `999999999999` with rate `999999999999` → "A value or calculated total is too large…" (it used to be a 500).

### 3.6 Site updates, media, chat (Modules 6.3, 6.8)

- Post a site update with a video file. In the API response, or in the database (`site_updates.mediaType`), it is recorded as `VIDEO`. Before the fix it was always `IMAGE`.
- Open two browsers as `engineer1` and `client1` on the project **Chat**, and exchange messages (real time).
- As admin, remove `engineer1` from the project **while their chat is still open**. Their next message is refused with "Forbidden: no access to this project".

### 3.7 Analytics and reports (Module 6.9)

- `GET /api/projects/<id>/analytics?startDate=notadate` → **400** "startDate must be a valid date". It used to be a 500.
- Stop `npm run storage`, then click **Generate report** → "File storage is unavailable, so the report could not be saved." Start storage again and generate → the PDF downloads.
- In the PDF, "remaining" for a material is the total stock up to the end of the period. Material delivered before the period and used during it is no longer flagged as a discrepancy.

### 3.8 Billing (Payment module)

As `admin@test.com` on an active plan (seed: PRO):
1. Open **Billing** and start a checkout for **ENTERPRISE**. Don't pay; close the page.
2. Reload **Billing** → the plan is still **PRO**, and the project limit is unchanged.

Before the fix, the plan switched to ENTERPRISE immediately. The webhook cases (failed payment, wrong amount, replayed callback) are covered by the e2e folder "19 Audit regressions", which signs callbacks the way the provider would.

---

## 4. Checking that the server refuses bypasses (no frontend)

Form checks are convenience only; the API must refuse invalid data on its own. Get a token, then call the API directly. Example in Git Bash (replace `<PROJECT_ID>`; the seeded Riverside Tower is `00000000-0000-4000-8000-000000000101`):

```bash
TOKEN=$(curl -s -X POST localhost:3000/api/auth/login -H "Content-Type: application/json" \
  -d '{"email":"engineer1@test.com","password":"password123"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).accessToken")

# Consume stock that was never received -> 409 INSUFFICIENT_STOCK
curl -s -X POST localhost:3000/api/projects/<PROJECT_ID>/materials -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Unobtainium","category":"X","entryType":"CONSUMED","quantity":5,"unitCost":1,"date":"2026-12-01"}'

# Store a javascript: link in a site update -> 400
curl -s -X POST localhost:3000/api/projects/<PROJECT_ID>/updates -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"description":"x","mediaUrls":["javascript:alert(1)"]}'

# Presign a .jpg as text/html -> 400
curl -s -X POST localhost:3000/api/projects/<PROJECT_ID>/updates/presign -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"fileName":"a.jpg","contentType":"text/html","fileSize":10}'

# Zero-amount expense -> 400
curl -s -X POST localhost:3000/api/projects/<PROJECT_ID>/actuals -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"category":"LABOR","description":"x","amount":0,"date":"2026-12-01"}'

# Log out with the same session, then reuse the old token -> 401 SESSION_REVOKED
```

For each call, expect the stated status and a readable `{ "error": "..." }`. Never a stack trace or a database message.

---

## 5. What still needs hardware or credentials

| Area | Needs | How to test |
|---|---|---|
| Face enrolment / attendance matching | AI service on Python 3.10/3.11, a camera | `cd ai-service && python test_integration.py`, then manual steps 29–33 in `server/tests/manual-test-script.md` |
| Helmet / vest detection, live streams, clips | AI service with the YOLO model, a camera | Manual steps 20–28 |
| Real verification / invite emails | Real `SMTP_*` settings in `server/.env` | §3.1 step 7 should then show **Check your email**, and the email arrives |
| Real payments | EasyPaisa merchant credentials and their actual signature spec | See `server/BILLING_SANDBOX.md` |

The full QA checklist, including the new steps 56–65 for these fixes, is in `server/tests/manual-test-script.md`.
