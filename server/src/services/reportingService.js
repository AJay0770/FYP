const prisma = require('../utils/prisma');
const { budgetOverview } = require('./estimationService');

const MAX_RANGE_DAYS = 366 * 5;
const badRange = (message) => Object.assign(new Error(message), { statusCode: 400 });

/**
 * Turns optional startDate/endDate inputs into a validated { from, to }.
 * Garbage dates used to reach Prisma as Invalid Date and surface as a 500;
 * a reversed range silently returned empty figures. Both are 400s now.
 */
function resolveRange({ startDate, endDate } = {}) {
  const parse = (v, label) => {
    if (v === undefined || v === null || v === '') return null;
    const d = v instanceof Date ? v : new Date(String(v));
    if (Number.isNaN(d.getTime())) throw badRange(`${label} must be a valid date`);
    return d;
  };
  // Default window: the last 30 days.
  const to = parse(endDate, 'endDate') || new Date();
  const from = parse(startDate, 'startDate') || new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);
  if (from > to) throw badRange('startDate must be on or before endDate');
  if (to - from > MAX_RANGE_DAYS * 24 * 60 * 60 * 1000) throw badRange('The date range can be at most 5 years');
  return { from, to };
}

/**
 * Single source of truth for project aggregations.
 *
 * Used by the analytics endpoint, the PDF generator, and the report cron, so all
 * three always report identical numbers. Every figure is computed by the database
 * (groupBy / count / raw SQL) rather than by loading rows and looping in JS.
 */
async function getProjectSummary(projectId, { startDate, endDate } = {}) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, status: true, address: true, clientBudget: true, estimationStatus: true },
  });

  if (!project) return null;

  const { from, to } = resolveRange({ startDate, endDate });

  const dateFilter = { gte: from, lte: to };

  const [
    siteUpdateCount,
    attendanceAgg,
    uniqueWorkerGroups,
    violationsByType,
    violationsByCamera,
    materialSummary,
    budget,
    violationsByWorker,
    unidentifiedCount,
  ] = await Promise.all([
    prisma.siteUpdate.count({ where: { projectId, createdAt: dateFilter } }),

    prisma.attendanceRecord.aggregate({
      where: { projectId, checkInTime: dateFilter },
      _count: { _all: true },
      _avg: { matchConfidence: true },
    }),

    prisma.attendanceRecord.groupBy({
      by: ['workerId'],
      where: { projectId, checkInTime: dateFilter },
    }),

    prisma.safetyAlert.groupBy({
      by: ['violationType'],
      where: { projectId, createdAt: dateFilter },
      _count: { _all: true },
      _avg: { confidenceScore: true },
    }),

    prisma.safetyAlert.groupBy({
      by: ['cameraId'],
      where: { projectId, createdAt: dateFilter },
      _count: { _all: true },
    }),

    // Received/consumed/cost are the activity inside the window; the stock
    // left and the discrepancy flag are cumulative up to the window's end.
    // (Computing "remaining" from the window alone flagged a false
    // discrepancy whenever stock delivered earlier was used in this period.)
    // Grouped case-insensitively so "cement" and "Cement" are one material.
    prisma.$queryRaw`
      SELECT
        MIN(name) AS name,
        COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' AND date >= ${from} THEN quantity ELSE 0 END), 0)::float AS "totalReceived",
        COALESCE(SUM(CASE WHEN "entryType" = 'CONSUMED' AND date >= ${from} THEN quantity ELSE 0 END), 0)::float AS "totalConsumed",
        COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE -quantity END), 0)::float AS "difference",
        (COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE -quantity END), 0) < 0) AS "discrepancy",
        COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' AND date >= ${from} THEN quantity * "unitCost" ELSE 0 END), 0)::float AS "totalCost"
      FROM material_entries
      WHERE "projectId" = ${projectId}
        AND date <= ${to}
      GROUP BY lower(name)
      HAVING SUM(CASE WHEN date >= ${from} THEN 1 ELSE 0 END) > 0
          OR COALESCE(SUM(CASE WHEN "entryType" = 'RECEIVED' THEN quantity ELSE -quantity END), 0) <> 0
      ORDER BY lower(name)
    `,

    // Whole-project budget figures (not limited to the date window): the
    // estimate and client budget are project totals, and so is spend to date.
    budgetOverview(projectId),

    // Violations attributed to enrolled workers (face match or a manual
    // assignment), and the ones nobody was matched to.
    prisma.safetyAlert.groupBy({
      by: ['workerId'],
      where: { projectId, createdAt: dateFilter, workerId: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { workerId: 'desc' } },
      take: 20,
    }),
    prisma.safetyAlert.count({ where: { projectId, createdAt: dateFilter, workerId: null } }),
  ]);

  const violatorIds = violationsByWorker.map((v) => v.workerId);
  const violators = violatorIds.length
    ? await prisma.worker.findMany({ where: { id: { in: violatorIds } }, select: { id: true, name: true, employeeId: true } })
    : [];
  const violatorById = new Map(violators.map((w) => [w.id, w]));

  // Resolve camera names for the per-camera violation breakdown.
  const cameraIds = violationsByCamera.map((v) => v.cameraId);
  const cameras = cameraIds.length
    ? await prisma.camera.findMany({
        where: { id: { in: cameraIds } },
        select: { id: true, name: true, zone: true },
      })
    : [];
  const cameraById = new Map(cameras.map((c) => [c.id, c]));

  return {
    project,
    range: { from: from.toISOString(), to: to.toISOString() },

    siteUpdates: { total: siteUpdateCount },

    attendance: {
      totalCheckins: attendanceAgg._count._all,
      uniqueWorkers: uniqueWorkerGroups.length,
      avgMatchConfidence: attendanceAgg._avg.matchConfidence
        ? Number(attendanceAgg._avg.matchConfidence)
        : null,
    },

    safety: {
      totalViolations: violationsByType.reduce((sum, v) => sum + v._count._all, 0),
      byType: violationsByType.map((v) => ({
        violationType: v.violationType,
        count: v._count._all,
        avgConfidence: v._avg.confidenceScore ? Number(v._avg.confidenceScore) : null,
      })),
      byCamera: violationsByCamera.map((v) => ({
        cameraId: v.cameraId,
        cameraName: cameraById.get(v.cameraId)?.name ?? 'Unknown',
        zone: cameraById.get(v.cameraId)?.zone ?? null,
        count: v._count._all,
      })),
      unidentified: unidentifiedCount,
      identified: violationsByWorker.reduce((sum, v) => sum + v._count._all, 0),
      // Worker names: staff only. routes/analytics.js strips this for clients
      // and the PDF (readable by clients) never prints it.
      byWorker: violationsByWorker.map((v) => ({
        workerId: v.workerId,
        name: violatorById.get(v.workerId)?.name ?? 'Removed worker',
        employeeId: violatorById.get(v.workerId)?.employeeId ?? null,
        count: v._count._all,
      })),
    },

    materials: {
      items: materialSummary,
      discrepancyCount: materialSummary.filter((m) => m.discrepancy).length,
    },

    budget,
  };
}

module.exports = { getProjectSummary, resolveRange };
