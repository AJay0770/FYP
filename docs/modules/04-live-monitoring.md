# Module 4: Live Site Monitoring

**Purpose:** watch every camera on a site from one screen, with AI overlays, and save short clips. Scope doc §6.4.

## User stories
| Role | Story |
|---|---|
| Admin / Engineer (assigned) | Adds cameras by zone (ENTRANCE, WORK_AREA, STORAGE) with an RTSP/HTTP URL, a file, or the laptop webcam; watches the grid; records clips; sees AI boxes. |
| Client | Watches their site's cameras and **records clips** (allowed by policy); sees safety counts without worker names. |

## Flow
Live monitoring → a camera grid (status ONLINE/OFFLINE) → each tile streams MJPEG through the API (`/api/cameras/:id/stream`, ffmpeg relay), so **camera addresses and credentials never reach the browser** → "Live safety monitoring" shows the AI-annotated stream (`/api/stream/safety?cameraId=`, proxied to the AI service with the internal token) plus live counts → **Record 30s clip** saves into the project's media library.

## API
`/api/projects/:id/cameras`: `POST /` (ADMIN/assigned ENGINEER; source validated by `utils/cameraSource.js`) · `PATCH /:cameraId` · `GET /`.
`/api/cameras/:id`: `GET /stream` (MJPEG; token in query string, only because `<img>` can't send headers) · `POST /record-clip` · `GET|POST /device`, `/device/assign`, `/device/release` (laptop webcam).
`/api/stream/safety`, `/api/detections/latest` (AI proxy; clients get detections without worker identity).

## Data
`cameras` (`zone`, `rtspUrl`, `status`), `media_assets` (`CLIP_RECORDING`).

## AI touch-points
The annotated stream and live detections come from `ai-service/safety_stream.py`. The AI service now **monitors every network camera continuously** (see Module 5), so detection runs even when nobody is watching.

## Tests: e2e `06 Cameras` (31) + clip error test in folder 21, all passing.
They cover role rules, source validation (no shell injection), the non-member 404, and clip errors that no longer leak ffmpeg output.
Live: a simulated RTSP camera (MediaMTX + test video) streamed through the API (200, ~500 KB per 6 s) at desktop and phone width.

## Known limitations
- In a split cloud deployment the API host can't reach LAN cameras, so raw tiles and clip recording need public camera URLs (see `docs/DEPLOYMENT.md` §5).
- The stream token travels in the URL (an `<img>` constraint).

## 2-minute demo
Engineer One → Live monitoring → the grid shows "Sim RTSP Work Area" ONLINE → the AI panel draws green helmet boxes and red head boxes live → **Record 30s clip** → open Media → the clip is there. Phone width as Client One: the same camera, "Record 30s clip" available.
