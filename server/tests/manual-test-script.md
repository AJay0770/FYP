# Manual End-to-End Test Script

A single-session walkthrough of all ten modules. Roughly 25–30 minutes.

Automated coverage (`npm run test:e2e`, `npm run audit:roles`, `npm run verify:infra`)
already covers status codes and authorization. This script covers what those cannot:
that the UI renders real data, that real-time updates appear without a refresh, and
that a human can actually complete each journey.

---

## Before you start

| Service | Command | Check |
|---|---|---|
| PostgreSQL | (system service) | `psql -h 127.0.0.1 -U postgres -l` lists `buildsite360` |
| MinIO | `minio.exe server ./data --console-address ":9001"` | http://localhost:9000/minio/health/live → 200 |
| RTSP source | `mediamtx.exe` + the ffmpeg publish command in the root README | port 8554 listening |
| API | `cd server && npm run dev` | http://localhost:3000/api/health → `{"status":"ok"}` |
| Client | `cd client && npm run dev` | http://localhost:5173 loads |

Then seed:

```bash
cd server && npm run seed:full
```

Accounts (all password `password123`):

| Role | Email | Sees |
|---|---|---|
| ADMIN | admin@test.com | everything |
| ENGINEER | engineer1@test.com | Riverside Tower only |
| ENGINEER | engineer2@test.com | Lakeside Villas only |
| CLIENT | client1@test.com | Riverside Tower only |
| CLIENT | client2@test.com | Lakeside Villas only |

> Record a PASS/FAIL against each numbered step. If a step fails, note the step
> number and the actual behaviour — do not "fix as you go", since a later step may
> depend on the broken state and mask a second problem.

---

## 1. Authentication

1. Open http://localhost:5173/. **Expect:** the public landing page: sticky navbar with **Login** at the top right, then the Hero, Features, How it works, Roles, Pricing (three plans) and Contact sections, and a footer. In-page links scroll smoothly. Narrow the window to phone width. **Expect:** a hamburger menu, Login still at the top right, and no horizontal scrolling. Click **Login**. **Expect:** /login.
2. Go to /register. Type different passwords in Password and Confirm password. **Expect:** an inline "Passwords do not match" and a disabled **Create account** button. The eye buttons show and hide each field.
3. Register with a new email and matching passwords. **Expect:** a "Check your email" screen with a **Resend verification email** button counting down from 60 s. Without SMTP, the server console prints `link (dev only): http://localhost:5173/verify-email?token=...`.
3a. Log in with that account before verifying. **Expect:** "Please verify your email address before logging in." with a Resend button.
3b. Open the logged link. **Expect:** "Email verified" and a **Go to log in** button. Open the same link again. **Expect:** "invalid or has already been used". Log in. **Expect:** it works, and the account's role is CLIENT.
4. Register again with the *same* email. **Expect:** an inline "Email already registered" message. Log in with a wrong password. **Expect:** inline "Invalid email or password".
4a. *(Needs Google credentials, see README.)* Click **Continue with Google** on /register with a Google account that has no BuildSite account. **Expect:** signed in as a CLIENT. As admin, invite an engineer whose email is a Google account, then sign in with Google as that person. **Expect:** they land as an ENGINEER (linked, not duplicated).
5. Log in as `admin@test.com`. **Expect:** the sidebar's Administration group shows **Team**, **Billing & plan** and **Design system**. Open **Team → Create engineer**, enter a name and email, and send. **Expect:** status "Invite sent", and the invite link in the server console (dev only). Open it in a private window and set a password (try a mismatch first). **Expect:** success, and logging in with that password works. Re-opening the link fails.
5a. On Team, **Deactivate** that engineer. **Expect:** they can't log in ("deactivated"), and an open session of theirs is refused at the next refresh. **Reactivate** restores access. Your own row has no Deactivate button.
5b. Log in as `engineer1@test.com` and as `client1@test.com`. **Expect:** no Design system and no Team links. Typing /app/design-system or /app/team shows **Not authorized**.
6. While logged in, reload the page and then visit /. **Expect:** you stay signed in, and the landing page shows **Go to dashboard** instead of Login.
7. Open DevTools → Application → Local Storage. **Expect:** *empty*. The access token is held in memory only; finding a token here is a failure. Under Application → Cookies, **expect** a `refreshToken` cookie marked **HttpOnly**.

## 2. Projects and role scoping

8. **Expect:** the project table lists *both* Riverside Tower and Lakeside Villas, and a "Create Project" button is visible.
9. Log out, log in as `engineer1@test.com`. **Expect:** only **Riverside Tower**, and a "New project" button (engineers can create projects within the plan's limit).
10. Log out, log in as `client2@test.com`. **Expect:** only **Lakeside Villas**.
11. Log back in as `admin@test.com` and click **Riverside Tower**. **Expect:** the detail page with sections Updates, Materials, Chat, Live Monitoring, Alerts, Attendance, Analytics, Reports.
12. Click "Back to Projects". **Expect:** the list again.
12a. As admin, click **New project**, fill in the details and pick a client. In **Engineers**, choose **New engineer** and enter a name, email and password (e.g. `Engineer2026`). **Expect:** "Create project" stays disabled until the password has 8+ characters and a number; after creating, the project page lists the new engineer. Log in as that engineer. **Expect:** they see the project.
12b. Create another project as admin, this time with **Existing engineer** and `engineer1` ticked. **Expect:** engineer1 sees it in their list.
12c. On a project page as admin or an assigned engineer, click **Edit**, change the name, address, dates and budget, then save. **Expect:** the header updates at once and the change survives a reload. A completion date before the start date shows an error and Save stays disabled.
12d. As admin, on the project from 12b use **Remove engineer…** to take engineer1 off, and confirm. **Expect:** engineer1's avatar disappears; logged in as engineer1, the project is no longer listed. Assign them back with **Assign engineer…**.
12e. Log in as `engineer1@test.com` and open a project. **Expect:** an Edit button but **no** Delete button. Note the "x of y open projects" count on the New project page, set a project's status to **Completed**, and check again. **Expect:** the count dropped by one. Set it back to Active (allowed while under the limit; over the limit it is refused with an upgrade message).
12f. As admin, click **Delete** on the project from 12b, then **Delete project**. **Expect:** back on the list, and the project is gone for admin and engineer1. Log in as a client. **Expect:** no Edit or Delete buttons.

## 3. Site updates

13. On Riverside Tower, find the Updates section. **Expect:** the seeded updates, newest first ("Steel framing delivered" above "Foundation slab poured").

## 4. Materials

14. Find the Materials section. **Expect:** Cement, Steel Rebar, Bricks, and Sand.
15. **Expect: Bricks is flagged as a discrepancy** — 800 consumed against 500 received. This is seeded deliberately; if nothing is flagged, discrepancy detection has regressed.

## 5. Chat (real-time)

16. In Chat, **expect** the three seeded messages, oldest first, each prefixed by the sender's role.
17. Type a message and Send. **Expect:** it appears immediately, prefixed `ADMIN said:`.
18. **Two-window test:** open a second browser window (use a private window so sessions don't share), log in as `client1@test.com`, open Riverside Tower.
19. Send a message from the client window. **Expect:** it appears in the **admin** window **without a refresh**. This is the real-time path — a message that only appears after reloading is a failure.

## 6. Live monitoring

20. Find Live Monitoring. **Expect:** cameras "Main Gate" and "Work Area North".
21. **Expect:** a moving video image for each camera pointed at the running RTSP source, and the status label reading **ONLINE** shortly after the image starts.
22. Stop the ffmpeg publisher, then reload. **Expect:** no image; the request fails within ~12 seconds rather than hanging, and the camera shows **OFFLINE**. Restart the publisher afterwards.
23. Click "Record 30s Clip" on a live camera. **Expect:** the button disables and reads "Recording 30s..."; after ~30 s a "Download clip" link appears. Open it — the clip should play.

## 7. Safety alerts (real-time)

24. Find Alerts. **Expect:** the three seeded alerts, newest first, with violation type, camera, zone, confidence, and time.
25. With the project page open, trigger an alert from a terminal (substitute the internal token from `server/.env`):

    ```bash
    curl -X POST http://localhost:3000/api/internal/safety-alert \
      -H "X-Internal-Token: your-shared-internal-secret" \
      -H "Content-Type: application/json" \
      -d '{"cameraId":"00000000-0000-4000-8000-000000000202","violationType":"NO_HELMET","confidence":0.94}'
    ```

26. **Expect:** a banner appears in the browser **without a refresh**, and a new row is added to the table.
27. Run the same command again immediately. **Expect:** HTTP **202** with `"suppressed": true` — the 60-second cooldown. No second banner, no duplicate row.
28. Run it once more with `"violationType":"NO_VEST"`. **Expect:** HTTP 201 — a different violation type has its own cooldown.

## 8. Attendance

29. Find Attendance. **Expect:** worker "Ali Hassan" (EMP-001) with days present and average confidence.
30. Switch daily → weekly → monthly. **Expect:** the counts change (the seed creates three days), and each view labels its range.
31. **Expect:** the check-in date shown matches **today's local date**, not yesterday's. An off-by-one here is a timezone regression.
32. Trigger a check-in:

    ```bash
    curl -X POST http://localhost:3000/api/internal/attendance-record \
      -H "X-Internal-Token: your-shared-internal-secret" \
      -H "Content-Type: application/json" \
      -d '{"workerId":"00000000-0000-4000-8000-000000000301","confidence":0.93}'
    ```

    **Expect:** `"duplicate": true` — the seed already checked this worker in today.

33. Worker enrollment form: fill name and ID, select photos, submit. **Expect:** a clear error stating the face-recognition service is unavailable. **This is currently the correct behaviour** — `deepface` cannot be installed on Python 3.12+ (see `ai-service/TRAINING.md`). A silent success would be the bug.

## 9. Analytics

34. Find Analytics. **Expect:** three charts — safety violations by type (bar), attendance (line), materials received vs consumed (bar).
35. **Expect:** the numbers agree with what the other sections showed. Analytics and the PDF read from the same `reportingService`, so a mismatch means one of them is not using it.
36. **Expect:** no console errors from Recharts.

## 10. Reports

37. Find Reports. Click "Generate Daily Report". **Expect:** a new row appears with a PDF link.
38. Open the PDF. **Expect:** heading, date range, and sections for Site Updates, Attendance, Safety Violations, and Materials — with **Bricks marked as a discrepancy**.
39. Log in as `engineer1@test.com` and open the project. **Expect:** no "Generate Daily Report" button.

## 11. Billing

40. As admin, click **Billing**. **Expect:** "Sandbox mode — no real payments are processed", the current PRO subscription, next billing date, and project usage.
41. **Expect:** three plans listed, with the current one showing "Current plan" rather than a Subscribe button.
42. Click "Subscribe" on a different plan. **Expect:** a new tab opens to a **sandbox** EasyPaisa URL. Do **not** enter real payment details anywhere in this flow.

## 12. Responsive + accessibility

43. Resize the browser to **1024px** wide. **Expect:** no horizontal page scrolling; wide tables scroll inside their own container.
44. Resize to **768px**. **Expect:** still usable, no content clipped off-screen.
45. Press `Tab` repeatedly from the top of the page. **Expect:** a visible focus ring on every button, link, and input, in a sensible order.
46. **Expect:** every camera image and alert thumbnail has alt text (check with DevTools or a screen reader).

---

## 13. Estimation & budgets

47. As `engineer1@test.com`, open **New project**. **Expect:** no budget field. Create the project. **Expect:** the wizard opens at step 2 and the project is listed with "No estimate yet".
48. Step 2: enter 10 marla. **Expect:** "= 2,722.5 sq ft" after autosave. Add floors, then go to step 4 and add a room with dimensions, doors and windows. **Expect:** floor area, net wall area, paint area and volume appear. Duplicate the room, then delete the copy (with confirmation).
49. Step 5: **Generate suggested BOQ**. Edit one quantity before applying. **Expect:** the edited line is saved as *Edited*. Regenerate. **Expect:** it shows as "Your edit kept". Add a catalog material and a custom line, and edit a rate inline. **Expect:** the totals panel updates from the server.
50. Step 7: generate the estimate. As engineer, **expect** no Finalize button. Log in as admin and finalize. **Expect:** the version shows as *Finalized*.
51. **Material catalog**: change cement from 1,400 to 1,500. **Expect:** previous vs new price is shown, and the finalized version stays at its total. In step 7, **expect** the "Prices changed since v1 was finalized" banner. Click **Create revision with current prices**, then **Compare with v1**. **Expect:** the difference is attributed to cement (*Price change*).
52. As the project's client, open step 8 and set the client budget. **Expect:** it appears in the history. As the engineer, **expect** step 8 to be read-only and the BOQ to be read-only for the client.
53. **Budget dashboard**: record actual expenses until each warning appears (80% / 100% of the estimate and of the client budget, phase over its cap). **Expect:** banners, plus a toast in another open browser window without a refresh. Edit an expense. **Expect:** the original stays visible under *Show history*.
54. Log in as `sampleclient@test.com` (after `npm run seed`). **Expect:** the sample 10 marla house with v1 finalized, a v2 draft revision (cement), a client budget and actual spend.
55. Generate a DAILY report for a project with an estimate. **Expect:** the PDF lists the estimated budget, client budget, actual spend and remaining budget, or "no estimate yet".

### Validation & error handling (system audit)

56. **Register** with `someone@no-such-domain-xyz.invalid`. **Expect:** "The email domain … cannot receive email", no account created. Register with `a@b`. **Expect:** the inline email error and a disabled button.
57. **Register** with password `password1`, then with your own name in the password. **Expect:** "too common" / "must not contain your name". With SMTP not configured, register a valid account. **Expect:** the "Account created" card says the email could *not* be sent (never "Check your email").
58. Log in in two windows as the same engineer. In one, **Log out**. In the other, click any project. **Expect:** you are returned to **Log in** with "Your session has ended…" (no panel full of errors). As admin, deactivate a logged-in user. **Expect:** their next click signs them out with the deactivation message.
59. Stop the API server and click around the app. **Expect:** "Cannot reach the server. Check your internet connection…" in the affected panel; start the server and **Retry**.
60. **Materials**: add *Consumed* for a material never delivered. **Expect:** "No … is in stock. Record the delivery first." (form), and the server refuses it too. Receive 10, consume 4, then try to consume 7. **Expect:** "Only 6 … in stock". Type the name in a different case (e.g. `cement`). **Expect:** it is counted under the existing material, not a new row. Pick a future date. **Expect:** "Date cannot be in the future".
61. **Materials**: delete the delivery that the consumption above used. **Expect:** refused with "Not enough … in stock".
62. **Actual expenses**: enter amount `0`, then a future date. **Expect:** inline errors and Save disabled. Choose a BOQ item. **Expect:** its phase is selected automatically. Remove an expense while the server is stopped. **Expect:** an error message (not a silent failure).
63. **Estimate**: edit an expense linked to a BOQ line, then delete that BOQ line. **Expect:** the line is deleted (this used to fail with "Internal server error") and the expense history is kept.
64. **New project**: type a completion date earlier than the start date. **Expect:** "Completion cannot be before the start date" and Create disabled.
65. **Billing** (admin on an active plan): start a checkout for another plan and abandon it. **Expect:** the current plan and limit are unchanged.

## Result

| Section | Steps | Result |
|---|---|---|
| Authentication | 1–7 | |
| Projects | 8–12 | |
| Site updates | 13 | |
| Materials | 14–15 | |
| Chat | 16–19 | |
| Live monitoring | 20–23 | |
| Safety alerts | 24–28 | |
| Attendance | 29–33 | |
| Analytics | 34–36 | |
| Reports | 37–39 | |
| Billing | 40–42 | |
| Responsive / a11y | 43–46 | |
| Estimation & budgets | 47–55 | |
| Validation & error handling | 56–65 | |

Tester: ________________  Date: ____________  Build/commit: ____________
