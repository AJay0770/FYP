# Module 7: Reporting & Analytics

**Purpose:** turn the site's data into numbers and documents: live charts per project, plus automatic daily and weekly PDF reports emailed to the client. Scope doc §6.9.

## User stories
| Role | Story |
|---|---|
| Admin / Engineer | Picks a date range and sees updates, attendance, safety (by type, by camera, **by worker**, identified vs unidentified), materials and budget; generates a PDF on demand. |
| Client | The same analytics **without the per-worker breakdown**; downloads PDFs; receives scheduled reports by email. |

## Flow
`services/reportingService.getProjectSummary()` is the **single source** for analytics, PDFs and the cron, so all three always agree. Every figure is computed in the database (groupBy, count, SQL). `node-cron` runs a DAILY batch at 00:00 and a WEEKLY batch on Sunday 00:00 in `CRON_TIMEZONE` (default Asia/Karachi) → PDF (PDFKit) → S3 → `reports` row → email to the client (when SMTP is configured).

## API
`GET /api/projects/:id/analytics?startDate=&endDate=` (members; `safety.byWorker` removed for clients) · `POST /api/projects/:id/reports/generate-now` (ADMIN/ENGINEER) · `GET /api/projects/:id/reports` (members).

## Data
Reads `site_updates`, `attendance_records`, `safety_alerts`, `material_entries`, budget tables; writes `reports` (`reportType`, `pdfUrl`).

## AI touch-points
Safety counts come from AI-generated alerts; identified/unidentified and per-worker counts come from face attribution and manual assignment.

## Tests: e2e `09 Analytics & Reports` (17) + analytics checks in folder 21, all passing.
Covered: role rules (a client can't generate), bad dates → 400, the PDF generated and stored, admin sees `byWorker`, client doesn't.

## Known limitations
- The PDF shows identified/unidentified **counts** only (clients can read PDFs; worker names are company-internal). Per-worker detail is in staff analytics and the worker history.
- Scheduled emails need SMTP; without it the run is logged.

## 2-minute demo
Engineer One → Reports → analytics for the last 30 days (attendance, safety by type and camera, **violations by worker**, materials discrepancy flag) → **Generate DAILY now** → open the PDF. Client One → the same page without the worker breakdown → download the PDF.
