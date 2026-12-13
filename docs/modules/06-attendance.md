# Module 6: Labour Attendance (face recognition)

**Purpose:** check workers in by face at a site camera, once a day, with no cards or registers; log faces that aren't enrolled workers. Scope doc §6.5, plus the brief's unknown-visitor log.

## User stories
| Role | Story |
|---|---|
| Admin / Engineer | Enrols a worker (name, employee ID, 5–15 photos); runs **Detect & mark attendance** on a camera; sees daily, weekly or monthly attendance and each worker's history; reviews the **unknown-visitor log**. |
| Client | Sees how many workers were on site, **not who**. |

## Flow
- **Enrolment:** photos → API → AI `/enroll` (shared secret) → each photo: **refused if it shows more than one face**, otherwise ArcFace embedding → centroid → the API refuses a **duplicate employee ID** (409, DB unique index) or a **face already enrolled** under another name (409 `DUPLICATE_FACE`) → `workers.faceEmbedding` (never returned by any API).
- **Check-in, two ways:**
  1. *Manual scan:* "Detect & mark attendance" → the AI reads a camera for 12 s, matches faces, and posts check-ins.
  2. *Automatic:* any **ENTRANCE**-zone camera is checked every 3 s by the always-on monitor.
- Either way: `POST /api/internal/attendance-record` → one check-in per worker per day (DB unique `workerId+date`) → `attendance:checkin` socket (names to staff only).
- **Unknown faces** (no match ≥ 0.65) → `POST /api/internal/unknown-visitor` with the snapshot (no embedding is stored), de-duplicated per visit (10 min) → "Unknown visitors" panel, live.

## API
`POST /api/projects/:id/workers/enroll` · `GET /workers` (staff; **403 for clients**) · `GET /workers/:workerId` (history) · `DELETE /workers/:workerId`
`GET /api/projects/:id/attendance?range=daily|weekly|monthly` (clients get totals with `namesHidden`) · `POST /attendance/scan` · **`GET /attendance/unknown-visitors`** (staff)
Internal: `/api/internal/attendance-record`, `/api/internal/unknown-visitor`, `/api/internal/workers`.

## Data
`workers` (unique `projectId+employeeId`, `faceEmbedding` JSON), `attendance_records` (unique `workerId+date`, index `projectId+date`), **`unknown_visitors`** (snapshot, camera, closest similarity, time).

## AI touch-points
`endpoints/enrollment.py`, `safety_stream.py` (`/attendance/scan`, entrance loop), deepface ArcFace. Accuracy: `docs/ai/AI_VERIFICATION.md` §2 (LFW: 0% false matches at 0.65, 47% single-photo rejection).

## Tests: e2e `08 Workers & Attendance` (36) + folder 21 (privacy, unknown visitors), all passing.
Live: group photo refused (5 faces), duplicate face refused, attendance scan checked in the right worker, entrance camera logged unknown faces once per visit.

## Known limitations
- One face per frame (deepface 0.0.71), so a group at the gate is checked in over several seconds.
- Accuracy depends on light and angle; enrol with photos from the actual camera.
- No liveness check: a printed photo could be checked in.

## 2-minute demo
Engineer One → Attendance → enrol "Ali Hassan" with 5 photos → try a **group photo** → refused, "N faces". Select the camera → **Detect & mark attendance** → Ali checked in (similarity shown). The Unknown visitors panel shows a stranger's snapshot. Click Ali → history. Client One → Attendance → "N workers checked in", no names.
