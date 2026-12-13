# Module 2: Project Management

**Purpose:** a project is the container for everything else: site address and map pin, client, start and completion dates, status, assigned engineers. Cameras, updates, materials, attendance, safety, chat and reports all hang off it, and access to all of them follows project membership. Scope doc §6.2.

## User stories
| Role | Story |
|---|---|
| Admin | Creates projects for any client (or a new client in the same step), assigns and removes engineers, changes status, deletes projects. Sees every project. |
| Engineer | Creates projects (becomes assigned), edits and changes the status of their **assigned** projects only. |
| Client | Sees only their own projects, read-only. |

## Flow
Dashboard → **New project** (name, address, optional GPS, client, dates, optional cameras) → project page with sections (Overview, Live monitoring, Attendance, Site updates, Estimate, Budget, Materials, Media, Chat, Reports) → status PLANNING → ACTIVE → ON_HOLD → COMPLETED. COMPLETED projects stop counting toward the plan limit and stop being monitored by the AI.

## API (`/api/projects`)
`POST /` (ADMIN/ENGINEER, plan limit enforced) · `GET /quota` · `GET /` (role-scoped list) · `GET /:id` · `PUT /:id` · `PATCH /:id/status` · `DELETE /:id` (ADMIN) · `POST /:id/assign-engineer`, `DELETE /:id/engineers/:engineerId` (ADMIN).
Every project-scoped route checks **role and membership** (`utils/projectAccess.js`); non-members get **404**, so they can't even confirm the project exists.

## Data
`projects`, `project_engineers` (unique `projectId+engineerId`), `users` (client). Deleting a project cascades to its children.

## AI touch-points
The AI service monitors cameras of non-COMPLETED projects (`GET /api/internal/cameras`).

## Tests: e2e `02 Projects` (80) + project parts of `19 Audit regressions`, all passing.
They cover CRUD per role, the non-member 404, validation (address length, date ranges, inactive client or engineer refused), the plan quota, and assign/unassign.

## Known limitations
- A section inside a project isn't in the URL, so a page refresh returns to Overview.
- One client per project.

## 2-minute demo
As Admin: Dashboard (portfolio table, budgets, alerts) → **New project** → fill in → it appears with schedule progress. Assign Engineer One. Log in as Engineer Two → the project isn't visible (show `GET /api/projects/:id` → 404). As Client One → read-only view.
