# Module 3: Site Updates (Construction Site Monitoring)

**Purpose:** engineers post a dated description of the day's work with photos or video; clients follow the build remotely. All media for a project (uploads and recorded camera clips) lives in its media library. Scope doc §6.3.

## User stories
| Role | Story |
|---|---|
| Engineer (assigned) | Posts an update with text plus photos and videos from a phone. |
| Client | Reads the project's update timeline and opens the media. |
| Admin | Reads every project's updates; manages the media library. |

## Flow
Site updates → write a description → choose files → the browser asks the API for **presigned upload URLs** (type and size checked, file name sanitised) → uploads go **directly to S3-compatible storage** → the API saves the update with the stored URLs (only URLs in our own bucket are accepted) → it appears on the timeline. The type is derived from the files: IMAGE, VIDEO or MIXED.

## API
`/api/projects/:id/updates`: `POST /presign` (ENGINEER, assigned) · `POST /` (ENGINEER, assigned) · `GET /` (members).
`/api/projects/:id/media`: `GET /` · `POST /presign` · `POST /` · `DELETE /:mediaAssetId` (ADMIN/assigned ENGINEER).

## Data
`site_updates` (`mediaUrls[]`, `mediaType`, `engineerId`, index on `projectId, createdAt`), `media_assets` (`MANUAL_UPLOAD` / `CLIP_RECORDING`, optional `cameraId`).

## AI touch-points
None (camera clips arrive here from Live Monitoring).

## Tests: e2e `03 Site Updates` (18), `10 Media` (27) and audit regressions (URL and type validation), all passing.
They cover the role rules (a client can't post), non-member 404, description length, the content type matching the extension, foreign URLs rejected (stored-XSS hardening), and missing file size.

## Known limitations
- The actual browser-to-storage upload is exercised manually (manual test script), not in e2e.
- Stored files are readable by anyone who has the exact URL (random keys); see the audit report's security section.

## 2-minute demo
Engineer One → Riverside Tower → **Site updates** → "Slab on 3rd floor poured" + two photos → posted. Switch to Client One (phone width) → the update is on the timeline → open a photo. Show **Media** with the same files and a recorded camera clip.
