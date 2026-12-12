# Audit probes (Phase 1 evidence)

Scratch scripts used to produce the evidence in `../AUDIT_REPORT.md`. They are **not** the project's test suite. Defects they found will be turned into proper e2e cases in Phase 2.

All of them mutate data. **Run them only against the e2e database**, after `npm run test:e2e` has seeded it (they read `server/tests/seed-output.json`).

| Script | What it checks | Needs |
|---|---|---|
| `api-probes.js` | Auth revocation, enumeration, recovery endpoints, role policy, alert dedup, worker history, role boundaries, report generation, login rate limit (last: locks `/login` for this IP for 15 min) | API on :3000, storage |
| `safety-chain.js` | RTSP camera → YOLO → alert row → snapshot → `safety:alert` socket → analytics | API, storage, `safety_stream.py`, MediaMTX on :8555 publishing `rtsp://127.0.0.1:8555/site-cam` |
| `ui-tour.js` | 3 roles × desktop/phone through every project section: console errors, failed API calls, horizontal overflow, screenshots | client on :5173, plus `playwright-core` installed **outside the repo** and a local Chrome |

```
node docs/audit/probes/api-probes.js
node docs/audit/probes/safety-chain.js
```
