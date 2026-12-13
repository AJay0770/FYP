# BuildSite 360: Phase 1 Audit Report

**Date:** 2026-12-13 · **Branch:** `audit/fyp-part2` (from `feature/ui-redesign` @ `a118537`) · **Status:** Phase 1 (audit only, no feature changes)

Every status below comes from **running the code**: the API against a real PostgreSQL database, real object storage, both Python AI services, a simulated RTSP camera and a headless browser. Nothing is marked as working on the strength of the repo's own status docs (`FEATURE_STATUS.md`, `PROJECT_OVERVIEW.md` and similar). Those docs are inaccurate in places. For example, `CLAUDE.md` says 14 Prisma models, but the schema has 34.

---

## ★ Final status (2026-12-13, after Phases 2–5)

The sections below §0 are the **Phase 1 findings as first measured**. This section is the current state. Evidence: `npm test` passes every step (18 unit tests, **711 e2e requests / 915 assertions**, client build, AI integration 8/8 non-hardware stages), plus the live probes in `docs/audit/probes/`.

### Module status now
| Module | Phase 1 | Now | Docs |
|---|---|---|---|
| Auth | Partial | **Works**: forgot/reset/change password, no enumeration, per-account lockout, SameSite cookie, instant revocation | `docs/modules/01-auth.md` |
| Projects | Works | **Works** | `02-projects.md` |
| Site updates | Works | **Works** (upload validation from the merged audit) | `03-site-updates.md` |
| Live monitoring | Works | **Works**: clip errors no longer leak ffmpeg output; AI proxy authenticated | `04-live-monitoring.md` |
| Safety (AI) | Partial | **Works**: always-on, one alert per person, NO_VEST (heuristic), annotated evidence, review/assign, worker history, client privacy | `05-safety.md` |
| Attendance (AI) | Partial | **Works**: multi-face and duplicate-face refusal, automatic entrance check-in, unknown-visitor log, client privacy | `06-attendance.md` |
| Reports | Works | **Works**: violations by worker (staff), identified/unidentified counts | `07-reports.md` |
| Materials | Partial | **Works** (stock can't go negative, re-verified: 409) | — |
| Chat | Works | **Works** (4,000-character limit, re-verified) | — |

### Bug list status
| ID | Status | How / evidence |
|---|---|---|
| B-01 detection only while watched | **Fixed** | Always-on monitor (`GET /api/internal/cameras`); alerts with no viewer (always-on-chain probe) |
| B-02 / B-03 unidentified people dropped | **Fixed** | Per-person track keys (`subjectKey`) plus same-spot de-dup; 1 alert per person, e2e folder 21 |
| B-04 NO_VEST impossible | **Fixed (heuristic)** | `services/ppe_rules.py`; failure cases in `docs/ai/AI_VERIFICATION.md` |
| B-05 / B-06 token not revoked | **Fixed** | Merged `fix/system-audit`; re-verified (401 after logout and deactivation) |
| B-07 no password recovery | **Fixed** | forgot / reset / change endpoints + UI; e2e folder 20 |
| B-08 group photo enrolls | **Fixed** | Faces counted down to 20 px; live: refused "5 faces" |
| B-09 negative stock | **Fixed** | Merged; re-verified 409 |
| B-10 duplicate ID / face | **Fixed** | DB unique index + 409 `DUPLICATE_FACE` |
| B-11 public snapshot URLs | **Open** | Random keys; making storage private needs signed GETs everywhere. Recommended next. |
| B-12 snapshot without box | **Fixed** | Annotated evidence, offending person boxed |
| B-13 no review/filter/history | **Fixed** | `PATCH safety-alerts/:id`, filters, `GET workers/:id` |
| B-14 face match every frame | **Mitigated** | Cached per tracked person |
| B-15 Google-account enumeration | **Fixed** | Generic 401 for every failure, dummy bcrypt |
| B-16 no SameSite | **Fixed** | `COOKIE_SAMESITE` (lax / none) |
| B-17 e2e could wipe dev DB | **Fixed** | Runner refuses non-test databases; `npm test` uses `_e2e` |
| B-18 chat limits | **Fixed** | Merged; re-verified (4,000-character limit) |
| B-19 no per-worker report data | **Fixed** | Staff analytics `byWorker`; PDF counts only (clients read PDFs) |
| B-20 per-IP-only rate limit | **Fixed** | 10 failures lock the account for 15 min |
| B-21 confirmPassword ignored | **Fixed** | Merged; re-verified |
| B-22 ffmpeg stderr leak | **Fixed** | Friendly 502/504 messages |
| B-23 non-constant-time token | **Fixed** | `hmac.compare_digest` |
| B-24 run logs tracked in git | **Open** | Needs your OK: `git rm --cached runs/*.log` was blocked as a destructive action |
| B-25 missing indexes | **Fixed** | Migration `20261213130000_…` |
| B-26 section not in URL | **Open** | Low |
| B-27 stale status docs | **Partly** | New docs in `docs/`; root `FEATURE_STATUS.md` etc. still overstate completion |
| AI stream service without auth | **Fixed** | Every endpoint but `/health` needs `X-Internal-Token` |
| (Phase 1 note) cron in server time | **Not a bug** | Already uses `CRON_TIMEZONE`, default Asia/Karachi |

### Decisions taken (please confirm)
- Clients may record clips; worker identities are hidden from clients everywhere (API, sockets, analytics), and the PDF shows identified/unidentified **counts** only.
- `FACE_MATCH_THRESHOLD` 0.68 → **0.65** (zero false matches on LFW). Re-tune with team photos.
- NO_VEST is on by default (`VEST_CHECK=true`); switch it off if it raises false alerts on our cameras.

---

## 0. Reference documents: read this first

| Document named in the brief | Found? | What was used instead |
|---|---|---|
| `docs/ScopeDocxrevised.docx` | No `docs/` folder in the repo | `C:\Users\Mortal\Documents\FYP\BUILDSITE360_Scope.docx`: the proposal, with modules 6.1–6.9. Probably the same document. |
| `docs/BuildSite360_Project_Planning_and_Workflow.pdf` (§2 E2E flow, §3 module flows, §4.5 access matrix, §5 AI pipelines) | **Not found anywhere on this machine** | Not available. `Downloads\buildsite360_detailed_project_report.pdf` is a different document: a generated "technical report & defense guide" with no §4.5 access matrix. |

**Consequence:** section 4 (workflow mismatches) is checked against the scope doc's module descriptions and the obvious construction-site workflow. It is **not** checked against the planning PDF's §2/§3/§4.5/§5. Once the PDF is added to `docs/`, I will re-run that comparison.

### Prior unmerged audit work
The worktree `.claude/worktrees/bridge-cse_…` holds branch **`fix/system-audit`**: one commit dated 2026-12-08, **not pushed and not merged**. It touches 50 files (+4,309 lines) and claims fixes for 29 defects, including access-token revocation, materials stock integrity, chat validation and upload validation. It also applied an extra migration (`20261208120000_audit_integrity_fixes`) to the `buildsite360_audit` database. That migration is **not** in this branch, which is why that database shows drift. This audit measured the code on `a118537` *without* that commit. Section 7 lists which of today's findings it would already cover.

---

## 1. Environment and setup log

| Component | State found | Action taken (setup only, no repo code changed) |
|---|---|---|
| Node 20.12.2 / npm 10.5 | OK | The AWS SDK warns that it needs Node ≥22 from Jan 2027. Plan an upgrade before deploying. |
| PostgreSQL 18 (Windows service) | Running, 6/6 migrations applied, no schema drift on `buildsite360` | Dev DB **backed up** to `C:\Users\Mortal\fyp-db-backups\buildsite360-2026-12-13-pre-audit.dump` (pg_dump -Fc). All tests ran on a separate DB, **`buildsite360_e2e`**, so dev data (19 users, 2 real enrolled faces, 9 alerts) was not touched. |
| Object storage (SeaweedFS) | **Not runnable**: `weed` binary missing, `SEAWEEDFS_BIN` empty | Downloaded SeaweedFS 4.57 to `C:\Users\Mortal\tools\seaweedfs\weed.exe` and set `SEAWEEDFS_BIN` in `server/.env` (not committed). Also added `CLIENT_URL`. |
| ffmpeg 9.0.2 | On PATH | none |
| Python AI venv | Python 3.11.9; cv2, ultralytics 8.0.0, torch 2.0.1 CPU, deepface 0.0.71 import OK | none |
| YOLO weights `ai-service/models/best.pt` | Present (YOLOv8s, 11.1M params, classes `helmet, vest, head`) | none |
| PPE training dataset | **Missing.** `data/dataset.yaml` points to `C:/Projects/FYP/Dataset` (~22k images), which isn't on this machine | none. Phase 3(a) test-split metrics need that dataset copied back. |
| RTSP camera | None | Downloaded MediaMTX 1.22.1 to `C:\Users\Mortal\tools\mediamtx` and ran it on **:8555** (8554 is the AI stream port). ffmpeg loops a 14s test video built from dataset images to `rtsp://127.0.0.1:8555/site-cam`. |
| SMTP | Placeholder values | Already handled: in dev, email links are logged to the server console. No real SMTP is needed until deployment. |
| Email (Mailpit) | not installed | Not needed for Phase 1 (console fallback works). |

Startup issues hit: storage would not start (fixed as above), and the e2e runner reseeds whatever `DATABASE_URL` points at (see B-17).

**Run commands used** (all from the repo root): `npm run storage`, `npm run dev:server` (or `node src/index.js` with a `DATABASE_URL` override), `npm run dev:client`, `ai-service\venv\Scripts\python main.py`, `ai-service\venv\Scripts\python safety_stream.py`.

---

## 2. What was run (evidence)

| Check | Result |
|---|---|
| `npm run test:e2e` (560 requests, 720 assertions) | **720/720 pass** |
| `npm run test:unit` (estimation) | **18/18 pass** |
| `python test_integration.py` (AI) | **6 pass, 1 skip** (dataset missing), 0 fail |
| API probes, `docs/audit/probes/api-probes.js` (28 checks) | 14 real defects. One false alarm (P5e) was re-tested and cleared. |
| Safety chain, `docs/audit/probes/safety-chain.js` (simulated RTSP) | Full chain works (details in §3, Safety) |
| UI tour, `docs/audit/probes/ui-tour.js` (3 roles × desktop 1440px / phone 390px × 10 sections + 3 admin pages) | No page errors, **no horizontal overflow at 390px**, session survives reload, admin pages blocked for non-admins |
| Face enrolment and attendance scan (live AI service) | Works, with the defects listed below |
| Socket chat (3 users) | Realtime delivery works; non-member blocked |
| Model check on the 7 sample images | Detects helmet, vest and head correctly (e.g. `000534.jpg`: 5 helmets, 4 heads) |

---

## 3. Module status

**Works** = every promised task runs. **Partial** = core works but a promised part is missing or wrong. **Broken** = core task fails. **Missing** = not built.

| # | Module (scope doc) | Status | Evidence | Main gaps |
|---|---|---|---|---|
| 6.1 | **User Identity & Authorization** | **Partial** | e2e auth folders pass. Probes: register forces CLIENT even when `role:ADMIN` is sent; duplicate email → 409; weak password → 400; unverified → 403; refresh after logout → 401. | No forgot/reset/change password (404). Logout and deactivation do **not** revoke the access token (still 200 for up to 24h). Login reveals Google-only accounts. No server-side confirm-password check. Rate limit is per-IP only (100/15min). Refresh cookie has no `SameSite`. |
| 6.2 | **Project Management** | **Works** | e2e project folders; UI as all 3 roles. Engineers can't see others' projects; non-members get 404. | Minor: project sections aren't in the URL, so refreshing returns to Overview. |
| 6.3 | **Construction Site Monitoring (daily updates)** | **Works** (browser upload to storage not driven by a person) | e2e updates/media; presign works with storage running | Prior audit found length/URL validation gaps (stored-link and XSS hardening). Those are in `fix/system-audit`, not here. |
| 6.4 | **Live Site Monitoring** | **Works** | Simulated RTSP camera registered through the API. A client watched the annotated MJPEG: first frame 21s after opening (cold model and camera start), 4.2 MB streamed in 40s. Camera status → ONLINE. UI fine at phone width. | **Clients can record clips** (policy question). Clip errors leak ffmpeg stderr to the client. The stream token travels in the query string (documented, deliberate). |
| 6.5 | **Labor Attendance (face recognition)** | **Partial** | Enrolment via API: no face → 422, garbage → 422. Scan on the RTSP camera: 19 frames, 11 faces, correct worker checked in (similarity 0.74); duplicate same-day check-in blocked by a DB unique constraint. | **A 9-face group photo enrols successfully** (one face picked at random). **Duplicate employeeId and the same face enrol twice.** Attendance is a manual 12-second scan button, not automatic at the entrance camera. One face per frame (deepface 0.0.71). **No unknown-visitor log.** Accuracy on real team faces not measured yet (no photos). |
| 6.6 | **Safety Monitoring (PPE)** | **Partial** | **Full chain verified:** RTSP frame → YOLO `head` → NO_HELMET → `POST /internal/safety-alert` → DB row → snapshot in storage → `safety:alert` socket to Client One (+21.4s) → alert list → analytics `byCamera`. Identified-worker alerts save the `workerId` (probe P6d). | **Detection runs only while someone watches the live view** (no worker at +15s with nobody viewing; auto-stops 120s after the last viewer). **A second unidentified person is dropped for 15 min** (HTTP 202, not saved), both in Python and in Node. **4 bare heads in one frame → 1 alert.** **NO_VEST can never be produced** (no `no_vest`/`person` class; `vest` hidden). Snapshot is the raw frame with no box. Snapshots are publicly readable without login. Alerts can't be acknowledged, filtered by worker, or reassigned. |
| 6.7 | **Material Management** | **Partial** | e2e materials CRUD/summary; negative quantity → 400 | **Stock can go negative:** consumed 50 before any delivery, then 500 against 10 received, all 201. No concurrency guard. |
| 6.8 | **Communication & Chat** | **Works** | Socket test: client1 → admin realtime; non-member client2 refused on join and on send; history via REST (e2e) | No message length limit (200,000 chars accepted). Access is checked only at join, so a removed engineer keeps chatting until they reconnect. `fileUrl` is not validated (stored, but the UI doesn't render it: low). |
| 6.9 | **Reporting & Analytics** | **Works** (scheduled run not observed) | `generate-now` DAILY → 201 with a PDF in storage; analytics includes safety by type and camera; client gets 403 on generate | Reports have **no per-worker violations**. Cron runs at 00:00 *server* time (05:00 PKT on a UTC host). Scheduled email sending not observed (would need waiting for midnight or a manual trigger). |
| J | **Billing (Easypaisa sandbox)** | **Partial** | e2e billing folder passes | Sandbox only. Prior audit found plan-change-before-payment and webhook idempotency issues (fixed in `fix/system-audit`, not here). |
| K | **Estimation / BOQ / Budget** (not in scope doc) | **Works** (per e2e + unit tests) | 18/18 unit tests; e2e folders; UI renders for all roles | Not in the proposal. Large, and not needed for the 7. |

---

## 4. Workflow mismatches

Checked against the scope document and the intended real-world flow. The planning PDF was unavailable (see §0).

| # | Intended (scope doc / brief) | Actual | Impact |
|---|---|---|---|
| W1 | Safety: "analyzes video frames captured from site cameras… if a violation is detected, alerts are generated" (continuous) | Detection only runs while a user has the live stream open | **High.** An unwatched site generates no alerts. |
| W2 | Detect "helmets **and safety vests**" | Only NO_HELMET is detectable. Vest boxes are detected but hidden; no person↔vest logic exists. | **High** for the demo claim. Fixable with a person detector plus overlap logic (Phase 3). |
| W3 | Violation linked to the person (Phase 4.1) | Implemented: the head crop is face-matched to enrolled workers, and `workerId` is saved | Works. Missing: worker history view, per-worker report section, reassigning unidentified alerts. |
| W4 | Every unidentified violation recorded (Phase 4.2) | One unidentified alert per camera per violation type per 15 min; the rest are dropped | **High** |
| W5 | Attendance: "cameras capture images during attendance checks… mark attendance automatically" | Manual "Detect & mark attendance" button; 12s scan on any camera zone | Medium. Acceptable for the demo, but not automatic at the ENTRANCE camera. |
| W6 | Unknown-visitor log at the entrance (brief) | Not built: no model, no endpoint, no UI | Missing |
| W7 | Alerts "sent to engineers or administrators" | Pushed by socket to **everyone** in the project room, including the client. No email/notification for alerts. | Low to medium. Arguably fine for transparency, but differs from the doc. |
| W8 | Clients "view monitoring updates and reports" (read-only) | Clients can also record 30s clips and stop or start feeds | Policy decision needed |
| W9 | Self-registration with recovery (brief) | Registration + email verification exist; recovery is missing | See 6.1 |

---

## 5. Bug list

Severity: **High** = breaks a promised flow or a security property · **Medium** = wrong behaviour with a workaround · **Low** = polish or hardening.

| ID | Sev | Module | Defect | Steps to reproduce | Where |
|---|---|---|---|---|---|
| B-01 | High | Safety | Detection only runs while someone watches the stream | Register a camera; wait with no viewer; `GET :8554/cameras` → `active: []`; no alerts | `ai-service/safety_stream.py:995` (`get_worker` is lazy, started by `/stream`), `:165`/`:1100` idle shutdown |
| B-02 | High | Safety | Second unidentified person's violation dropped for 15 min | Two `POST /api/internal/safety-alert` with no `workerId`, same camera, 2s apart → 201, then **202 suppressed**; +1 row | `server/src/utils/alertCooldowns.js:303-305`, `routes/internal/safety.js:50-60`, `safety_stream.py:_maybe_alert` (shared `"unidentified"` key) |
| B-03 | High | Safety | Several bare heads in one frame produce one alert | Simulated camera showing 4 heads → 1 DB row | same as B-02 |
| B-04 | High | Safety | NO_VEST is never produced | Vest is in `HIDDEN_CLASSES`; there is no person class | `safety_stream.py:185`, `:219-230` |
| B-05 | High | Auth | Logout doesn't revoke the access token | Login → logout → `GET /auth/me` with the old token → **200** | `middleware/auth.js:11-22`, `utils/authTokens.js:38` (no `tokenVersion` in access JWT); same for sockets, `sockets/auth.js` |
| B-06 | High | Auth | Deactivated user keeps access for up to 24h | Login → admin `PATCH /admin/users/:id {isActive:false}` → `GET /projects` → **200** | same as B-05 |
| B-07 | High | Auth | No forgot / reset / change password | `POST /auth/forgot-password`, `/reset-password`, `/change-password` → 404 | `routes/auth.js` (absent) |
| B-08 | High | Attendance | Multi-face photo enrols an arbitrary person | Enrol with `test_images/000534.jpg` (9 faces) → 201 | `ai-service/endpoints/enrollment.py:_embed` |
| B-09 | High | Materials | Stock can go negative | Consume 50 of a new material → 201; receive 10; consume 500 → 201 | `server/src/routes/materials.js:29-75` (also PUT/DELETE) |
| B-10 | Medium | Attendance | Duplicate employee ID / same face enrolled twice; matching then picks one arbitrarily | Enrol twice with `employeeId: EMP-DUP` → 201, 201 | `routes/workers.js:61`; no `@@unique([projectId, employeeId])` on `Worker` |
| B-11 | Medium | Safety | Alert snapshots and site media are public URLs (anonymous read) | `GET` the `frameImageUrl` with no auth → 200 | `server/scripts/start-storage.js:63`, `utils/s3.js:getPublicUrl` |
| B-12 | Medium | Safety | Snapshot has no bounding box, so you can't tell who violated | Open any alert image | `safety_stream.py:_post_alert` encodes the raw `frame` |
| B-13 | Medium | Safety | No alert ack/resolve, no worker filter, no reassign, no worker history endpoint | `GET …/safety-alerts?workerId=` ignores the filter; `GET …/workers/:id` → 404; `PATCH …/safety-alerts/:id` → 404 | `routes/safety.js`, `routes/workers.js` |
| B-14 | Medium | Safety/Perf | DeepFace runs synchronously in the camera loop for every bare-head box (4 inferences/s, CPU) | Crowded frame: stream stutters while faces are matched | `safety_stream.py:676-677` |
| B-15 | Medium | Auth | Login discloses Google-only accounts without the password | Wrong password for `googleonly@test.com` → 400 `USE_GOOGLE` vs 401 for unknown | `routes/auth.js:151-158` |
| B-16 | Medium | Auth | Refresh cookie has no `SameSite`; cross-site deploy (Vercel ↔ Render) will drop it | Inspect `Set-Cookie` on login | `utils/authTokens.js:44-48`, `routes/auth.js:362` |
| B-17 | Medium | Testing | `npm run test:e2e` reseeds whatever DB `server/.env` points at, with no guard. Running it on the dev DB wipes real data. | Run it as documented | `server/scripts/run-e2e.js:30` |
| B-18 | Medium | Chat | Removed member can keep sending until reconnect; no length limit | Send 200,000 chars → stored | `server/src/sockets/chat.js` |
| B-19 | Medium | Reports | No per-worker violations in reports or analytics | Generate a report after identified alerts | `services/reportingService.js:49-60` |
| B-20 | Medium | Auth | Rate limiting is per-IP only (100 / 15 min); no per-account lockout | 78 wrong passwords for one account before a 429 | `routes/auth.js:24` |
| B-21 | Low | Auth | Server ignores `confirmPassword` on register | Mismatched confirm → 201 | `routes/auth.js:46-60` |
| B-22 | Low | Live | Clip error returns raw ffmpeg stderr to the client | Record a clip on a bad source → 502 with an ffmpeg message | `routes/cameraClips.js:51` |
| B-23 | Low | AI | `/enroll` compares the internal token with `!=` (not constant time) | n/a | `ai-service/endpoints/enrollment.py:63` |
| B-24 | Low | Infra | `runs/*.log` and `ai-service/cli.log` are tracked in git and change on every run | `git status` after any run | repo `.gitignore` |
| B-25 | Low | Schema | No indexes on `safety_alerts(projectId, createdAt)`, `chat_messages(projectId, createdAt)`, `attendance_records(projectId, date)`, `site_updates(projectId)` | n/a (tiny data now) | `prisma/schema.prisma` |
| B-26 | Low | UI | Project section isn't in the URL; reload returns to Overview | Open Materials, press F5 | `client/src/App.jsx:46` |
| B-27 | Low | Docs | Status docs and CLAUDE.md are out of date (14 vs 34 models; "95% complete") | n/a | root `*.md` |

---

## 6. Security issues (summary)

| Sev | Issue | Ref |
|---|---|---|
| High | Access tokens survive logout, deactivation and role change for up to 24h (HTTP and Socket.io) | B-05, B-06 |
| Medium | Alert snapshots (people's faces) and site media are world-readable by URL | B-11 |
| Medium | **AI stream service (`:8554`) has no authentication on any endpoint**, including `/attendance/scan` (writes check-ins) and `/devices/assign`. Safe today only because it binds to 127.0.0.1. **Must be fixed before exposing it via Cloudflare Tunnel in Phase 5.** | `safety_stream.py:1187-1440` |
| Medium | Account-type enumeration on login; per-IP-only rate limit | B-15, B-20 |
| Medium | Missing `SameSite` on the refresh cookie (CSRF posture, and cross-site deploy breaks) | B-16 |
| Low | Non-constant-time token compare in `/enroll`; ffmpeg stderr leak | B-23, B-22 |
| OK | Internal routes require `X-Internal-Token` (401 without it); constant-time in Node; bcrypt cost 12; one-time tokens stored hashed; embeddings never returned by user APIs; self-registration can't pick a role; project membership enforced (non-member → 404); camera sources validated before reaching ffmpeg | probes P8e, P5, e2e READ_SCOPE |

---

## 7. Overlap with the unmerged `fix/system-audit` commit

According to its commit message and report (not re-verified by me), that branch already addresses **B-05, B-06, B-09, B-18** and part of **B-20/B-21**, plus upload and URL validation hardening and billing fixes. It does **not** address B-01–B-04, B-07, B-08, B-10–B-14, B-16, B-17, B-19 or any AI/Phase 4 item. Decision needed: see Checkpoint 1.

---

## 8. Recommended 7 modules to present

Chosen for: demo impact, how much is genuinely ours (the AI), how close each is to done, and how safely it can be demoed live.

| # | Module | Why | Done today | Work to presentation quality |
|---|---|---|---|---|
| 1 | **User Identity & Authorization** | Every demo starts here; examiners always probe auth | ~75% | Forgot/reset/change password, real token revocation, `SameSite`, per-account rate limit, confirm-password check (B-05/06/07/15/16/20/21) |
| 2 | **Project Management** | The spine every other module hangs from; already solid | ~90% | URL per section (B-26), docs, tests |
| 3 | **Site Updates (Construction Monitoring)** | Core client-transparency story; simple to demo | ~85% | Upload validation (adopt from prior branch), manual upload check |
| 4 | **Live Site Monitoring** | Visual; already works on a simulated RTSP camera | ~85% | Clip permission policy, stderr leak, demo camera script |
| 5 | **Safety Monitoring (PPE AI)** | The headline AI feature | ~60% | Always-on detection (B-01), per-person unidentified alerts (B-02/03), NO_VEST via person↔vest overlap (B-04), annotated snapshot, private snapshots, ack/assign, worker history, Phase 3 metrics |
| 6 | **Labor Attendance (Face Recognition)** | Second AI feature; links to safety attribution | ~60% | Single-face enforcement (B-08), unique employee ID (B-10), automatic entrance mode + unknown-visitor log, accuracy test on team photos |
| 7 | **Reporting & Analytics** | Closes the loop: alerts, attendance and materials become a PDF | ~80% | Per-worker violations (B-19), timezone-correct cron, manual cron trigger for the demo |

**Backups / extras:** Chat (~85%, cheap to finish: length limit plus a per-message access re-check) and Materials (~70%, needs the stock-integrity fix). Billing and Estimation/BOQ are **not** recommended for the presentation. Billing is sandbox-only, and Estimation is outside the proposal's scope (though it works and could be shown as a bonus).

---

## 9. Real values needed later (not needed for local dev)

- **SMTP**: Gmail app password, or a Resend/Mailtrap key (`SMTP_HOST/PORT/USER/PASS/FROM`).
- **Hosted Postgres**: Neon/Supabase `DATABASE_URL`.
- **S3-compatible storage**: R2/Supabase keys, endpoint and bucket.
- **Strong secrets**: `JWT_SECRET`, `JWT_REFRESH_SECRET`, `X_INTERNAL_TOKEN`.
- `GOOGLE_CLIENT_ID` (optional), and Easypaisa sandbox credentials if billing is shown.
- The **PPE training dataset** (`C:/Projects/FYP/Dataset`) for test-split metrics.
- **Team face photos** for the face-recognition accuracy test.
- **The Planning & Workflow PDF.**
