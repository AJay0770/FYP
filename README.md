# BuildSite 360

A construction site monitoring platform with real-time safety detection, material tracking, and team attendance.

## Quick Start

### Prerequisites: software to install

Install these once on each computer that runs the project. Windows commands use
`winget` (built into Windows 10/11); macOS uses Homebrew; Linux uses apt.

| Software | Version | Windows | macOS / Linux |
|---|---|---|---|
| Git | any | `winget install Git.Git` | `brew install git` / `sudo apt install git` |
| Node.js | 20 or newer | `winget install OpenJS.NodeJS.LTS` | `brew install node@20` / [nodejs.org](https://nodejs.org) |
| PostgreSQL | 15 | `winget install PostgreSQL.PostgreSQL.15` | `brew install postgresql@15` / `sudo apt install postgresql` |
| Python | **3.11** (or 3.10) | `winget install Python.Python.3.11` | `brew install python@3.11` / `sudo apt install python3.11 python3.11-venv` |
| ffmpeg | any recent | `winget install Gyan.FFmpeg` | `brew install ffmpeg` / `sudo apt install ffmpeg` |
| SeaweedFS (file storage) | 4.x | download `windows_amd64.zip` from [releases](https://github.com/seaweedfs/seaweedfs/releases), unzip `weed.exe` | same page, your OS build |

Notes:
- **Python must be 3.10 or 3.11, not 3.12+.** Face recognition (`deepface`)
  needs TensorFlow 2.15, which has no builds for newer Python. Having 3.12 as
  well is fine; the setup below creates the AI environment with 3.11 explicitly.
- **Restart your terminal after installing**, so newly installed programs
  (especially ffmpeg) are found on `PATH`.
- If ffmpeg or SeaweedFS is not on `PATH`, set `FFMPEG_PATH` / `SEAWEEDFS_BIN`
  in `server/.env` to the full path of the program instead.
- Create an empty database for the app (e.g. `buildsite360`) in PostgreSQL and
  put its connection string in `DATABASE_URL` in `server/.env`.
- The trained model `ai-service/models/best.pt` is **not** in git. Copy it in by
  hand (USB drive, cloud storage); see step 4 of Setup.

> ffmpeg note: the RTSP socket-timeout flag was renamed between versions
> (`-stimeout` in ffmpeg ≤5, `-timeout` in 6+). The server probes for the correct
> one at startup and logs which it picked; passing the wrong flag makes ffmpeg
> refuse to start, which breaks *every* stream, not just unreachable ones.

### Testing cameras without real hardware

Run an RTSP server ([MediaMTX](https://github.com/bluenviron/mediamtx/releases)) and
publish a synthetic feed to it:

```bash
mediamtx.exe
```

```bash
ffmpeg -re -stream_loop -1 -f lavfi -i "testsrc=size=640x480:rate=15" \
  -c:v libx264 -preset ultrafast -tune zerolatency -pix_fmt yuv420p -g 30 \
  -f rtsp -rtsp_transport tcp rtsp://127.0.0.1:8554/testcam
```

Then register a camera with `rtspUrl` of `rtsp://127.0.0.1:8554/testcam`.

> Port clash: MediaMTX's default RTSP port (8554) is also the AI detection
> service's default `STREAM_PORT`. To run both, move one of them, e.g. set
> `STREAM_PORT=8556` in `ai-service/.env` and `SAFETY_STREAM_URL`/`STREAM_PORT`
> to match in `server/.env`.

### Setup (any new computer)

1. **Install dependencies.** Run npm from the repo root: `server` and `client`
   are npm workspaces sharing one `package-lock.json`.
   ```bash
   npm install
   ```
   The AI service needs **Python 3.10 or 3.11** specifically. On Windows, where
   `python` may be a newer version, pick 3.11 explicitly with the `py` launcher:
   ```bash
   cd ai-service
   py -3.11 -m venv venv          # macOS/Linux: python3.11 -m venv venv
   venv\Scripts\pip install -r requirements.txt   # macOS/Linux: venv/bin/pip ...
   cd ..
   ```
   `requirements.txt` pins `tensorflow==2.15.1` on purpose. Newer TensorFlow
   ships Keras 3, which breaks `deepface` (face recognition) at import.

2. **Configure environment.** Each service has its own example file:
   ```bash
   copy server\.env.example server\.env
   copy client\.env.local.example client\.env.local
   copy ai-service\.env.example ai-service\.env
   ```
   Then fill in `server/.env` (`DATABASE_URL`, JWT secrets, storage keys).
   `X_INTERNAL_TOKEN` must be the same value in `server/.env` and `ai-service/.env`.

3. **Create the database tables:**
   ```bash
   cd server
   npx prisma migrate deploy
   ```

4. **Copy in the trained model.** `ai-service/models/best.pt` is deliberately
   not in git (`*.pt` is ignored). Copy it from the training machine, a USB
   drive, or cloud storage into `ai-service/models/best.pt`. Without it, video
   still streams but there is no helmet/vest detection.

5. **Optional: add demo data** to your existing projects (site updates,
   materials, workers, attendance, safety violations, chat). It only adds rows
   and is safe to re-run:
   ```bash
   cd server && npm run seed:demo
   ```

6. **Check the setup:**
   ```bash
   npm run doctor
   ```
   This reports anything missing: Node and Python versions, env files, a token
   mismatch between services, database and migrations, ffmpeg, object storage,
   Python packages, the model file, and whether the AI services are running.
   It never prints secret values.

### Run Services

Each command runs in its own terminal, from the repo root.

**1. Object storage (S3-compatible)**: used for report PDFs, media uploads,
recorded clips and violation snapshots. The rest of the app works without it,
and violations are still recorded (without their snapshot image).

Local development uses [SeaweedFS](https://github.com/seaweedfs/seaweedfs/releases)
(download `windows_amd64.zip` or your OS build once, then put `weed` on PATH or
set `SEAWEEDFS_BIN` in `server/.env`):
```bash
npm run storage
```
It reads the port, keys, bucket and allowed browser origin from `server/.env`,
creates the bucket, listens on 127.0.0.1 only, and keeps data in `storage-data/`
(git-ignored). Stored files are publicly *readable* so images show in the app;
writing still needs the app's keys or a presigned URL the API issued.

> MinIO, the original choice, archived its open-source server and no longer
> distributes binaries (`dl.min.io` returns *410 Gone*). Any S3-compatible store
> (AWS S3, Supabase Storage) also works: point `AWS_S3_ENDPOINT` and the
> `AWS_*` keys at it.

**2. Node.js API**, on http://localhost:3000/api/health
```bash
npm run dev:server
```

**3. React client**, on http://localhost:5173
```bash
npm run dev:client
```

**4. AI detection service**: live PPE detection and the webcam/camera relay,
on 127.0.0.1:8554.
```bash
cd ai-service
venv\Scripts\python safety_stream.py      # macOS/Linux: venv/bin/python
```

**5. AI enrolment service**: face enrolment for workers, on 127.0.0.1:8000.
```bash
cd ai-service
venv\Scripts\python main.py
```

Both AI services listen on `127.0.0.1` only. The browser never talks to them
directly; the Node API proxies everything. Override with `STREAM_HOST` /
`AI_HOST` only if the API runs on a different machine.

### Using a laptop webcam as a site camera

A camera whose source is `0` is the computer's built-in webcam (`1`, `2`... for
extra USB cameras). In a project's **Live monitoring** panel, click **Change
source** on a camera and enter `0` (or click **Use laptop webcam**).

- The webcam can only be used by one feed at a time, and **you choose which**.
  Each webcam camera shows who has it: **Use webcam here** takes a free webcam,
  **Move webcam here** takes it from another feed (after a confirmation), and
  **Release webcam** frees it. Viewing, pausing or leaving a page never moves it.
- An assigned webcam keeps running, with safety detection, even when nobody is
  watching, until it is released or moved. Only an admin or an engineer on the
  project can move it.
- The feed goes through the AI detection service, so helmet/vest detection
  runs on it.
- If the AI service cannot be installed on a machine, set
  `LOCAL_CAMERA_DIRECT=true` in `server/.env`. ffmpeg then opens the webcam
  itself: live video works, but without detection. Turn it off while
  `safety_stream.py` runs, or the two will fight over the device.

### Accounts, email verification and invitations

- **Self sign-up** (`/register`, email + password or Google) always creates a
  **CLIENT** account. Any `role` sent to the API is ignored.
- Password sign-ups must **verify their email** before logging in. The link
  (`${CLIENT_URL}/verify-email?token=...`) is valid for 24 hours and works once.
  If SMTP is not configured, the server writes the link to its console instead
  of sending it, and only outside production (`NODE_ENV !== 'production'`).
- **Engineers are invited by an admin** from **Administration → Team**. The
  invitation link (`/accept-invite?token=...`) is valid for 72 hours and works
  once, and the engineer sets their own password. The admin never sees it.
- Admins can **deactivate** a user from the Team page. Deactivated users can't
  log in or refresh a session.
- Auth endpoints have an in-memory rate limit. It resets on restart and isn't
  shared between processes. Move it to a shared store if the API is ever
  scaled out.

New environment variables:

| File | Variable | Purpose |
|---|---|---|
| `server/.env` | `CLIENT_URL` | Public URL of the web app, used in emailed links. Required in production. |
| `server/.env` | `SMTP_HOST`/`SMTP_PORT`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM` | Outgoing mail for verification, invite and report emails. |
| `server/.env` | `GOOGLE_CLIENT_ID` | OAuth Web client ID. If blank, `POST /api/auth/google` returns 503. |
| `client/.env.local` | `VITE_GOOGLE_CLIENT_ID` | The same client ID. If blank, the Google button is hidden. |

**Setting up "Continue with Google":**

1. In [Google Cloud Console](https://console.cloud.google.com/), create or
   select a project, then open **APIs & Services → OAuth consent screen**.
   Choose **External**, fill in the app name and support email, and add the
   `email`, `profile` and `openid` scopes.
2. Go to **APIs & Services → Credentials → Create credentials → OAuth client
   ID** and choose **Web application**.
3. Under **Authorized JavaScript origins**, add `http://localhost:5173` and
   `http://localhost`, plus your production origin (for example
   `https://app.example.com`). No redirect URI is needed: the app uses Google
   Identity Services' ID-token flow.
4. Copy the client ID into `GOOGLE_CLIENT_ID` (server) and
   `VITE_GOOGLE_CLIENT_ID` (client), then restart both.
5. While the consent screen is in **Testing**, only the test users you add
   there can sign in.

The server verifies every Google ID token with `google-auth-library` (the
audience must match `GOOGLE_CLIENT_ID`, and `email_verified` must be true).
If the Google email matches an existing account, Google is linked to that
account and its role is kept. For example, an engineer an admin invited stays
an ENGINEER.

**Routing:** `/` is the public landing page, then `/login`, `/register`,
`/verify-email` and `/accept-invite`. The signed-in app lives under `/app`.
In production, the static host must serve `index.html` for every path
(SPA fallback). Vite's dev server already does this.

### Estimation & budgets (BOQ-based)

Projects are created without a budget. The estimate is built from a
**Bill of Quantities**: every cost is a line item calculated as
quantity × (1 + wastage%) × rate. The **client-assigned budget** is entered
separately afterwards. The two budgets are compared but never synced.

**Workflow** (project page → *Estimate & budget* → wizard, or **New project**):

1. **Basics**: name, address, dates, client, engineers, cameras (no budget).
2. **Land & building**: plot area in marla, kanal, sq ft or sq yd (stored as sq ft),
   dimensions, covered/open areas, floors, space counts, custom spaces.
3. **Structure**: excavation, footings, columns, beams, slabs, roof and
   staircase, with explicit dimensions and optional reinforcement kg.
4. **Rooms & walls**: room dimensions, doors and windows, and finishes. The
   server computes floor area, volume, net wall area, ceiling, paint and
   flooring. Walls compute area minus openings, then volume.
5. **BOQ**: **Generate suggested BOQ** turns the inputs into proposed lines
   (bricks/blocks + mortar from walls, plaster/paint/tiles from rooms, and
   concrete/steel/excavation from structure, all labelled *approximate*). You
   review each line and accept, edit or discard it. Lines you've edited
   (*isOverridden*) are never overwritten when you regenerate. You can also add
   catalog materials or custom lines, and set project-only prices.
   **Quick estimate** in step 1 skips straight here.
6. **Labor, machinery & other expenses**, plus a task checklist per phase
   (Architecture & Planning, Grey Structure, Finishing).
7. **Estimate**: generate a DRAFT version, review the breakdowns, and set
   contingency and tax (each applied once). An ADMIN **finalizes** it.
   Finalized versions are frozen by a database trigger. Later changes become
   a new revision with a reason, and you can compare any two versions.
8. **Client budget**: set by the CLIENT (or an ADMIN), with full history.
9. **Summary**: both budgets, the difference, utilization, remaining budget,
   potential over-budget and phase shares (with optional caps).

**Prices**: the **Material catalog** (ADMIN/ENGINEER) holds company-wide unit
prices, with history. A price change re-prices draft lines immediately and
never touches finalized versions or recorded actuals. If the price changes
after an estimate is finalized, a banner shows the impact and offers
**Create revision with current prices**. Seeded catalog prices are **sample
data**: update them to current market rates.

**Estimation rules** (ADMIN → *Estimation rules*): every coefficient lives in
the `EstimationRule` table and nothing is hard-coded in the calculation code.
That covers marla size (default 272.25 sq ft; some regions use 225), bricks
per cft, mortar/plaster/concrete mix ratios, paint coverage, default
wastage, steel density per element, default contingency/tax, and warning
thresholds (80% / 100%). The seeded values are editable defaults. Edits
apply to new suggestions and estimates; a finalized version keeps the
values it was built with.

**Actuals & dashboard** (project → *Budget dashboard*): actual spend =
material deliveries (Materials panel, received × unit cost) + recorded
*actual expenses*. Each purchase is recorded in one place, so nothing is
double counted. Expenses are never edited in place: an edit voids the old
row and records a replacement. Warnings (actual vs estimate, vs client
budget, phase over its cap, price change > X%) appear as banners and live
toasts.

**Permissions**: ADMIN can do everything. An assigned ENGINEER edits inputs,
BOQ, prices, labor/equipment and actuals, but can't set the client budget or
finalize. The project's CLIENT sets the client budget and views everything
read-only. These are defined in `server/src/utils/estimationPermissions.js`.

**Commands** (from `server/`):

| Command | What it does |
|---|---|
| `npm run seed:estimation` | Loads default rules + sample catalog into an existing DB (insert-only; keeps edits) |
| `npm run test:unit` | Unit tests for the calculation module (`node:test`, no extra dependency) |
| `npm run verify:estimation` | Checks the DB immutability triggers and one-draft/one-finalized indexes |
| `npm run seed` / `seed:full` | Reseed, including a **sample 10 marla house** with a finalized estimate, a cement-price revision, a client budget and actuals (log in as `sampleclient@test.com` / `password123`) |

Existing projects keep working after `prisma migrate deploy`: the old
`budgetEstimate` value becomes the client-assigned budget (with a history
row), and the estimate shows "No estimate yet". Their phases are created the
first time the estimate is opened.

**Not implemented:** CSV import of BOQ or structural quantities (optional in
the spec). The `IMPORTED` line source exists for it.

### Test Health Checks

```bash
npm run doctor                      # everything at once
curl http://localhost:3000/api/health
curl http://127.0.0.1:8554/health   # detection service (modelLoaded: true)
curl http://127.0.0.1:8000/health   # enrolment service
```

# Git Workflow

- Never push directly to main/master.
- Never force push.
- Never reset or discard user changes without explicit permission.
- Always work on a feature/fix branch.
- Before committing, inspect git diff and git status.
- Run relevant tests before committing.
- Do not create a commit unless requested or explicitly authorized by the user.
- Before pushing, show the user what will be pushed.
- Pull requests should target the team's designated development branch.

## Push Safety

Before running `git push`:

1. Show the current branch.
2. Show git status.
3. Show the commits that will be pushed.
4. Confirm that the destination is not main/master.
5. Ask the user for confirmation before pushing.

Never push automatically.