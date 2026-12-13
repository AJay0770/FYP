# BuildSite 360: FYP Part 2 demo script (~20 minutes)

Seven modules, in an order that tells one story: *a company sets up a site, the site runs itself under AI supervision, and the client sees everything.* Each module also has its own 2-minute script in `docs/modules/`.

## 0. Before the panel (30 minutes before)

| # | Do | Check |
|---|---|---|
| 1 | `npm run storage` | `npm run doctor` says storage OK |
| 2 | On your **demo database**, apply the new migrations once: `cd server && npx prisma migrate deploy` (back the DB up first) | `npm run doctor`: migrations 9/9 |
| 3 | `npm run dev:server` and `npm run dev:client` | http://localhost:5173 loads |
| 4 | `cd ai-service && venv\Scripts\python main.py` and `venv\Scripts\python safety_stream.py` | http://127.0.0.1:8554/health → `modelLoaded: true, alwaysOn: true` |
| 5 | Simulated camera (if there's no IP camera): start MediaMTX on :8555 (`MTX_RTSPADDRESS=:8555`), then `ffmpeg -re -stream_loop -1 -i ppe_sim.mp4 -c copy -f rtsp rtsp://127.0.0.1:8555/site-cam` | VLC opens `rtsp://127.0.0.1:8555/site-cam` |
| 6 | Enrol one team member with 5 photos **taken by the demo camera** (Attendance page) | They appear in "Enrolled workers" |
| 7 | Open three browser profiles: **Admin**, **Engineer One**, **Client One** (phone-width window for the client) | All logged in |
| 8 | Run `npm test` the night before | "All steps passed" (screenshot it for the backup slides) |

**Accounts (seeded dev data):** `admin@test.com`, `engineer1@test.com`, `client1@test.com`, password `password123`. On a hosted demo, use the `SEED_PASSWORD` you set.

## 1. Opening (1 min): the public site
http://localhost:5173 → hero ("Every site. Every worker. One live view.") → scroll to the platform cards → click **AI safety detection** → the detail page with a real screenshot.
*Say:* "Every card links to a page that shows the real screen. The site only claims what the system does today."

## 2. Auth (2.5 min), Client profile
Register a new account (show the weak-password error) → "check your email" → show the link in the server console → verify → log in. Log out → **Forgot password** → reset → log in. User menu → **Change password**.
*Say:* "Self sign-up is always a client. Engineers are invited by an admin. Login gives the same answer for every failure, so nobody can probe which emails exist, and 10 wrong passwords lock that account for 15 minutes."

## 3. Projects (2 min), Admin
Dashboard (portfolio, budgets, recent alerts) → **New project** → assign Engineer One. Show that Engineer Two can't see it.
*Say:* "Every API call checks role **and** project membership on the server. A non-member gets 404, not 403."

## 4. Site updates (1.5 min), Engineer, then Client at phone width
Post an update with two photos → the client sees it on the timeline.

## 5. Live monitoring (2 min), Engineer
The camera grid → the AI panel with boxes → **Record 30s clip** → Media.

## 6. Safety (4 min), the headline
1. *Say:* "Nobody is watching this camera right now. The AI service monitors every camera on its own."
2. The bell and toast show alerts (NO_HELMET, NO_VEST) as they arrive.
3. Live monitoring → **Safety alerts** → open a snapshot: the offending person is boxed in yellow.
4. Filter **Unidentified only** → **Assign** one to a worker → "Reviewed by Engineer One".
5. The enrolled team member walks in front of the camera bare-headed → the alert names them.
6. Client profile: the same alerts, "Matched worker", **no names**.
*Say:* "One alert per person, not per frame. Unidentified people are tracked separately, so a second visitor isn't lost. Worker identities never leave the company team."

## 7. Attendance (3 min), Engineer
Enrolment with a **group photo** → refused ("N faces"). **Detect & mark attendance** → the team member is checked in. The **Unknown visitors** panel shows a stranger. Click the worker → history (attendance plus violations). Client: totals only.

## 8. Reports (2 min)
Reports → 30-day analytics (safety by type, camera and **worker**) → **Generate DAILY now** → open the PDF. *Say:* "Analytics, PDFs and the midnight cron all use one summary function, so the numbers always match."

## 9. Close (1 min)
Show `npm test` passing (one command: unit, 700+ API tests, build, AI checks) and `docs/ai/AI_VERIFICATION.md` (honest metrics and failure cases).

## Backup plan
| If… | Do |
|---|---|
| The IP camera fails | Use the simulated RTSP camera (step 0.5); it's the same code path. |
| The AI service crashes | Restart `safety_stream.py` (10 s warm-up). Meanwhile show the stored alerts, snapshots, worker history and analytics, which are all in the DB, plus `docs/ai/samples/*.jpg`. |
| Face recognition misses the team member | Say so honestly (threshold 0.65, see AI_VERIFICATION §2), then **Assign** the unidentified alert by hand, which is exactly why that feature exists. |
| Storage is down | Alerts still save without images (by design); restart `npm run storage`. |
| Wi-Fi is down | Everything runs on localhost; nothing needs the internet except emails. |
| Email isn't configured | Links are printed in the server console (dev mode). |
| A total failure | Screen recording of this script, recorded the day before. |
