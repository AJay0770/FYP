const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { userHasProjectAccess } = require('../utils/projectAccess');
const { seesWorkers, alertFor, emitSplit, redactAlert } = require('../utils/workerPrivacy');
const { getIO } = require('../sockets/io');

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const VIOLATION_TYPES = ['NO_HELMET', 'NO_VEST'];
const UUID = /^[0-9a-f-]{36}$/i;

const ALERT_INCLUDE = {
  camera: { select: { id: true, name: true, zone: true } },
  worker: { select: { id: true, name: true, employeeId: true } },
  reviewedBy: { select: { id: true, name: true } },
};

function parseDate(value) {
  if (value === undefined || value === '') return undefined;
  const d = new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Builds the Prisma filter from the query string, or returns { error }.
 * Filters: violationType, cameraId, workerId, identified=true|false,
 * reviewed=true|false, from, to. Clients may not filter by worker (they can't
 * see workers at all), so workerId/identified are ignored for them.
 */
function buildWhere(projectId, q, user) {
  const where = { projectId };
  if (q.violationType !== undefined) {
    if (!VIOLATION_TYPES.includes(q.violationType)) return { error: `violationType must be one of: ${VIOLATION_TYPES.join(', ')}` };
    where.violationType = q.violationType;
  }
  if (q.cameraId !== undefined) {
    if (!UUID.test(q.cameraId)) return { error: 'cameraId must be a valid id' };
    where.cameraId = q.cameraId;
  }
  if (seesWorkers(user)) {
    if (q.workerId !== undefined) {
      if (!UUID.test(q.workerId)) return { error: 'workerId must be a valid id' };
      where.workerId = q.workerId;
    } else if (q.identified === 'true') {
      where.workerId = { not: null };
    } else if (q.identified === 'false') {
      where.workerId = null;
    }
    if (q.reviewed === 'true') where.reviewedAt = { not: null };
    else if (q.reviewed === 'false') where.reviewedAt = null;
  }
  const from = parseDate(q.from);
  const to = parseDate(q.to);
  if (from === null || to === null) return { error: 'from/to must be valid dates' };
  if (from && to && from > to) return { error: 'from must be on or before to' };
  if (from || to) where.createdAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  return { where };
}

// GET /api/projects/:id/safety-alerts?limit=&offset=&violationType=&cameraId=&workerId=&identified=&reviewed=&from=&to=
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;
    if (!(await userHasProjectAccess(projectId, req.user))) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const { where, error } = buildWhere(projectId, req.query, req.user);
    if (error) return res.status(400).json({ error });

    // Clamp both ways: a negative `take` makes Prisma read from the end.
    const limit = Math.max(1, Math.min(Math.trunc(Number(req.query.limit)) || DEFAULT_LIMIT, MAX_LIMIT));
    const offset = Math.max(Math.trunc(Number(req.query.offset)) || 0, 0);

    const [alerts, total] = await Promise.all([
      prisma.safetyAlert.findMany({ where, orderBy: { createdAt: 'desc' }, skip: offset, take: limit, include: ALERT_INCLUDE }),
      prisma.safetyAlert.count({ where }),
    ]);

    res.json({ alerts: alerts.map((a) => alertFor(req.user, a)), total, limit, offset });
  } catch (err) {
    console.error('Get safety alerts error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// PATCH /api/projects/:id/safety-alerts/:alertId { workerId?: string|null, reviewed?: boolean }
//
// ADMIN, or an ENGINEER on the project. Assign an unidentified alert to the
// worker it really was (or correct a wrong match, or clear it back to
// unidentified with workerId: null), and/or mark it reviewed. Any change marks
// the alert reviewed by the caller, so there is an audit trail of who decided.
router.patch('/:alertId', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId, alertId } = req.params;
    if (!(await userHasProjectAccess(projectId, req.user))) {
      return res.status(404).json({ error: 'Project not found' });
    }
    const body = req.body || {};
    const hasWorker = Object.prototype.hasOwnProperty.call(body, 'workerId');
    if (!hasWorker && body.reviewed === undefined) {
      return res.status(400).json({ error: 'Provide workerId (or null) and/or reviewed' });
    }
    if (body.reviewed !== undefined && typeof body.reviewed !== 'boolean') {
      return res.status(400).json({ error: 'reviewed must be true or false' });
    }
    if (hasWorker && body.workerId !== null && (typeof body.workerId !== 'string' || !UUID.test(body.workerId))) {
      return res.status(400).json({ error: 'workerId must be a worker id or null' });
    }

    const alert = await prisma.safetyAlert.findFirst({ where: { id: alertId, projectId } });
    if (!alert) return res.status(404).json({ error: 'Alert not found' });

    if (hasWorker && body.workerId) {
      // Only a worker enrolled on THIS project can be blamed for its alerts.
      const worker = await prisma.worker.findFirst({ where: { id: body.workerId, projectId }, select: { id: true } });
      if (!worker) return res.status(400).json({ error: 'That worker is not enrolled on this project' });
    }

    const reviewedOff = body.reviewed === false && !hasWorker;
    const updated = await prisma.safetyAlert.update({
      where: { id: alert.id },
      data: {
        ...(hasWorker ? { workerId: body.workerId } : {}),
        ...(reviewedOff ? { reviewedAt: null, reviewedById: null } : { reviewedAt: new Date(), reviewedById: req.user.userId }),
      },
      include: ALERT_INCLUDE,
    });

    emitSplit(getIO(), projectId, 'safety:alert-updated', updated, redactAlert);
    res.json(alertFor(req.user, updated));
  } catch (err) {
    console.error('Update safety alert error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
