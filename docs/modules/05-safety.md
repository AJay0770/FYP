# Module 5: Safety Monitoring (AI PPE detection)

**Purpose:** detect workers without hard hats or safety vests on site cameras, record each violation with evidence, name the worker when the face is recognised, and alert the team in real time. Scope doc §6.6, plus brief Phase 4.

## User stories
| Role | Story |
|---|---|
| Admin / Engineer | Gets a live alert when someone on site lacks PPE; opens the annotated snapshot; filters the log (type, who, review status); **assigns an unidentified alert to the right worker** or marks it reviewed; opens a worker's violation history. |
| Client | Sees that violations happened (type, camera, time, snapshot, "Matched worker" or "Unidentified person"), but **not who**. |

## Flow (the AI pipeline)
1. **Always-on:** `safety_stream.py` polls `GET /api/internal/cameras` every 60 s and keeps a worker thread per network camera (no viewer needed).
2. Each camera thread reads frames (OpenCV/ffmpeg) and runs **YOLOv8s** ~4 times a second.
3. **Rules:** `head` box = NO_HELMET; head or helmet with no overlapping vest under it = **NO_VEST** (`services/ppe_rules.py`).
4. **Who is it:** the head crop → ArcFace → compared with the project's enrolled workers (≥ 0.65 = match), **cached per tracked person**.
5. **Per-person de-dup:** an enrolled worker, or a tracked unidentified person, alerts once per 15 min per violation; the same spot within the cooldown counts as the same person.
6. `POST /api/internal/safety-alert` (shared secret) with an **annotated snapshot** (offending person boxed) and a `subjectKey`.
7. The API stores the snapshot (S3), saves `safety_alerts`, and emits `safety:alert`: **full to staff, without the worker to clients** (role-split socket rooms).
8. The alert shows in the log, worker history, dashboard, analytics and the PDF counts.

## API
`GET /api/projects/:id/safety-alerts?violationType=&cameraId=&workerId=&identified=&reviewed=&from=&to=` (members; clients redacted)
`PATCH /api/projects/:id/safety-alerts/:alertId { workerId | null, reviewed }` (ADMIN/assigned ENGINEER; audit trail `reviewedBy/At`)
`GET /api/projects/:id/workers/:workerId` (staff: history)
Internal: `POST /api/internal/safety-alert` (`subjectKey` per person), `GET /api/internal/cameras`, `GET /api/internal/workers?cameraId=`.

## Data
`safety_alerts` (`workerId` nullable = unidentified, `violationType`, `confidenceScore`, `frameImageUrl`, **`reviewedAt`, `reviewedById`**, indexes on `projectId+createdAt` and `workerId`).

## AI touch-points
`ai-service/safety_stream.py`, `services/ppe_rules.py`, `models/best.pt`, ArcFace via deepface. Metrics and failure cases: `docs/ai/AI_VERIFICATION.md`.

## Tests
- e2e `07 Safety` (15) and **`21 Safety review, worker privacy & unknown visitors` (41)**, all passing. Covered: two unidentified people both recorded (previously the second was dropped), the same person suppressed, filters, assign/clear/review per role, the non-member 404, client redaction in the list, detections and analytics.
- AI integration stages `ppe rules` and `stream auth`: pass.
- Live probes: `docs/audit/probes/always-on-chain.js` (16 alerts, one per person per violation, no repeats; client socket without names) and `attribution-chain.js` (violation saved against the enrolled worker and shown in their history).

## Known limitations
- NO_VEST is a heuristic: a vest the model misses reads as "no vest" (a false alert on 000009).
- Face attribution needs a visible face; compressed or angled footage lowers similarity, so enrol from site-camera photos.
- Snapshots are public-by-URL (random keys).
- CPU only: about 1 camera per core at 4 inferences per second.

## 2-minute demo
Start the simulated camera → **don't open any view** → after ≤ 60 s alerts arrive (bell icon, toast) → Live monitoring → **Safety alerts**: filter "Unidentified only" → open a snapshot (yellow box on the person) → **Assign** to Ali Hassan → reviewed by you → Attendance → click Ali → history shows the violation. Switch to Client One: the same alert reads "Matched worker", no name.
