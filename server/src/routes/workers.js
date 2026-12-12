const express = require('express');
const router = express.Router({ mergeParams: true });
const axios = require('axios');
const prisma = require('../utils/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { isEngineerAssigned, userHasProjectAccess } = require('../utils/projectAccess');
const { seesWorkers } = require('../utils/workerPrivacy');

const AI_SERVICE_URL = process.env.PYTHON_AI_SERVICE_URL || 'http://localhost:8000';
const ENROLL_TIMEOUT_MS = 120_000; // embedding several photos is slow
// Same cap as the AI service (ai-service/endpoints/enrollment.py MAX_PHOTOS).
const MAX_PHOTOS = 25;
// ~8MB of base64 per photo; the JSON body limit (15mb) caps the total anyway.
const MAX_PHOTO_CHARS = 8 * 1024 * 1024;
// Base64 image data, with or without a data: URL prefix (the web app sends it bare).
const PHOTO_PATTERN = /^(data:image\/[a-z0-9.+-]+;base64,)?[A-Za-z0-9+/=\s]+$/;

// A new face this similar (cosine) to an enrolled worker on the same project is
// treated as the same person enrolled twice. Same scale as the AI service's
// FACE_MATCH_THRESHOLD: anything that would match at check-in is a duplicate.
const DUPLICATE_FACE_THRESHOLD = Number(process.env.FACE_DUPLICATE_THRESHOLD) || 0.68;

function cosine(a, b) {
  let dot = 0; let na = 0; let nb = 0;
  for (let i = 0; i < a.length; i += 1) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** The enrolled worker on this project whose face matches `embedding`, if any. */
async function findSameFace(projectId, embedding) {
  const enrolled = await prisma.worker.findMany({
    where: { projectId, faceEmbedding: { not: null } },
    select: { id: true, name: true, employeeId: true, faceEmbedding: true },
  });
  let best = null;
  for (const w of enrolled) {
    let vector;
    try { vector = JSON.parse(w.faceEmbedding); } catch { continue; }
    if (!Array.isArray(vector) || vector.length !== embedding.length) continue;
    const score = cosine(embedding, vector);
    if (score >= DUPLICATE_FACE_THRESHOLD && (!best || score > best.score)) best = { ...w, score };
  }
  return best;
}

// POST /api/projects/:id/workers/enroll (ADMIN, or ENGINEER assigned to project)
router.post('/enroll', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId } = req.params;
    const { photos } = req.body || {};
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ') : '';
    const employeeId = typeof req.body?.employeeId === 'string' ? req.body.employeeId.trim() : '';

    if (!name || !employeeId || !Array.isArray(photos) || photos.length === 0) {
      return res.status(400).json({ error: 'name, employeeId, and a non-empty photos array are required' });
    }
    if (name.length > 120) return res.status(400).json({ error: 'name must be 120 characters or fewer' });
    if (employeeId.length > 40 || !/^[A-Za-z0-9._/-]+$/.test(employeeId)) {
      return res.status(400).json({ error: 'employeeId must be up to 40 letters, numbers, . _ / or -' });
    }
    if (photos.length > MAX_PHOTOS) return res.status(400).json({ error: `At most ${MAX_PHOTOS} photos can be enrolled at once` });
    if (!photos.every((p) => typeof p === 'string' && p.length <= MAX_PHOTO_CHARS && PHOTO_PATTERN.test(p))) {
      return res.status(400).json({ error: 'photos must be base64-encoded images' });
    }

    if (req.user.role === 'ENGINEER') {
      const assigned = await isEngineerAssigned(projectId, req.user.userId);
      if (!assigned) {
        return res.status(403).json({ error: 'Forbidden: not assigned to this project' });
      }
    }

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) return res.status(404).json({ error: 'Project not found' });

    // One worker per employee ID within a project: a second enrolment would
    // split their attendance across two records. Checked before the (slow)
    // AI call so a duplicate fails fast.
    const duplicate = await prisma.worker.findFirst({
      where: { projectId, employeeId: { equals: employeeId, mode: 'insensitive' } },
      select: { id: true },
    });
    if (duplicate) {
      return res.status(409).json({ error: `A worker with employee ID ${employeeId} is already enrolled on this project` });
    }

    let embedding;
    try {
      const response = await axios.post(
        `${AI_SERVICE_URL}/enroll`,
        { photos },
        {
          timeout: ENROLL_TIMEOUT_MS,
          headers: { 'X-Internal-Token': process.env.X_INTERNAL_TOKEN },
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
        }
      );
      embedding = response.data?.embedding;
    } catch (err) {
      const detail = err.response?.data?.detail || err.message;
      console.error('AI enrolment call failed:', detail);
      // 400/422 mean the service ran but rejected the photos (e.g. "No usable
      // face found") - that is the user's to fix, so pass it on as such.
      const status = err.response?.status;
      if ((status === 400 || status === 422) && typeof detail === 'string') {
        return res.status(422).json({ error: `Enrollment failed: ${detail}` });
      }
      // 503: the AI service, not this request, is what failed.
      return res.status(503).json({ error: 'Face enrollment service unavailable. Make sure the AI service is running.' });
    }

    if (!Array.isArray(embedding) || embedding.length === 0) {
      return res.status(502).json({ error: 'AI service returned no usable embedding' });
    }

    // The same face under a different name/ID would make attendance and
    // violation attribution ambiguous (either record could win the match).
    const sameFace = await findSameFace(projectId, embedding);
    if (sameFace) {
      return res.status(409).json({
        error: `This face is already enrolled as ${sameFace.name} (${sameFace.employeeId}). Remove that worker first if this is a re-enrolment.`,
        code: 'DUPLICATE_FACE',
      });
    }

    let worker;
    try {
      worker = await prisma.worker.create({
        data: { projectId, name, employeeId, faceEmbedding: JSON.stringify(embedding) },
      });
    } catch (createErr) {
      // Two enrolments of the same ID racing past the check above.
      if (createErr.code === 'P2002') {
        return res.status(409).json({ error: `A worker with employee ID ${employeeId} is already enrolled on this project` });
      }
      throw createErr;
    }

    // Never return the raw embedding — it is biometric data and the client has
    // no use for it.
    const { faceEmbedding, ...safeWorker } = worker;
    res.status(201).json({ ...safeWorker, embeddingDimensions: embedding.length });
  } catch (err) {
    console.error('Enroll worker error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/workers (ADMIN / ENGINEER on the project)
// Worker identities are company-internal (utils/workerPrivacy.js): clients get 403.
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) return res.status(404).json({ error: 'Project not found' });
    if (!seesWorkers(req.user)) return res.status(403).json({ error: 'Worker details are only visible to the company team' });

    const workers = await prisma.worker.findMany({
      where: { projectId },
      select: { id: true, name: true, employeeId: true, enrolledAt: true },
      orderBy: { enrolledAt: 'desc' },
    });

    res.json(workers);
  } catch (err) {
    console.error('Get workers error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/workers/:workerId (ADMIN / ENGINEER on the project)
//
// One worker's history: attendance (last 90 days) and every safety violation
// attributed to them, newest first. Never includes the face embedding.
router.get('/:workerId', authenticateToken, async (req, res) => {
  try {
    const { id: projectId, workerId } = req.params;
    if (!(await userHasProjectAccess(projectId, req.user))) return res.status(404).json({ error: 'Project not found' });
    if (!seesWorkers(req.user)) return res.status(403).json({ error: 'Worker details are only visible to the company team' });

    const worker = await prisma.worker.findFirst({
      where: { id: workerId, projectId },
      select: { id: true, name: true, employeeId: true, enrolledAt: true },
    });
    if (!worker) return res.status(404).json({ error: 'Worker not found' });

    const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
    const [attendance, alerts, violationsByType, totalViolations] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { workerId, date: { gte: since } },
        orderBy: { date: 'desc' },
        select: { id: true, date: true, checkInTime: true, matchConfidence: true },
      }),
      prisma.safetyAlert.findMany({
        where: { workerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { camera: { select: { id: true, name: true, zone: true } } },
      }),
      prisma.safetyAlert.groupBy({ by: ['violationType'], where: { workerId }, _count: { _all: true } }),
      prisma.safetyAlert.count({ where: { workerId } }),
    ]);

    res.json({
      worker,
      attendance: { daysPresentLast90: attendance.length, records: attendance },
      safety: {
        totalViolations,
        byType: violationsByType.map((v) => ({ violationType: v.violationType, count: v._count._all })),
        alerts,
      },
    });
  } catch (err) {
    console.error('Get worker history error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// DELETE /api/projects/:id/workers/:workerId (ADMIN, or ENGINEER assigned to project)
router.delete('/:workerId', authenticateToken, authorizeRole('ADMIN', 'ENGINEER'), async (req, res) => {
  try {
    const { id: projectId, workerId } = req.params;

    if (req.user.role === 'ENGINEER') {
      const assigned = await isEngineerAssigned(projectId, req.user.userId);
      if (!assigned) {
        return res.status(403).json({ error: 'Forbidden: not assigned to this project' });
      }
    }

    // deleteMany + a projectId filter, not delete-by-id: an id alone can't
    // confirm the worker actually belongs to *this* project. Cascades to the
    // worker's AttendanceRecords and nulls out SafetyAlert.workerId (schema
    // relations), so alert history survives but loses attribution.
    const { count } = await prisma.worker.deleteMany({
      where: { id: workerId, projectId },
    });

    if (count === 0) {
      return res.status(404).json({ error: 'Worker not found' });
    }

    res.status(204).end();
  } catch (err) {
    console.error('Delete worker error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
