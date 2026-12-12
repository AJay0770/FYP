const express = require('express');
const router = express.Router();
const prisma = require('../../utils/prisma');
const internalAuth = require('../../middleware/internalAuth');
const { getIO } = require('../../sockets/io');
const { emitSplit, staffRoom } = require('../../utils/workerPrivacy');
const { uploadBuffer } = require('../../utils/s3');

const MAX_FRAME_BYTES = 5 * 1024 * 1024; // decoded snapshot cap

/**
 * The site's current calendar day, as UTC midnight.
 *
 * Two things have to be true at once:
 *  - the day must be the *local* calendar day (a worker arriving at 08:00 in
 *    Karachi is present on that date, not the UTC date)
 *  - the value must serialise to UTC midnight, because the column is @db.Date
 *
 * `new Date(y, m, d)` builds LOCAL midnight, which in any timezone east of UTC
 * serialises to the previous day (UTC+5 local midnight is 19:00 the day before),
 * so every check-in would be filed one day early. Reading the local Y/M/D and
 * rebuilding via Date.UTC keeps the right day and lands on 00:00Z.
 */
function startOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

// POST /api/internal/attendance-record
router.post('/attendance-record', internalAuth, async (req, res) => {
  try {
    const { workerId, confidence } = req.body;

    if (!workerId || confidence === undefined) {
      return res.status(400).json({ error: 'workerId and confidence are required' });
    }

    const score = Number(confidence);
    if (!Number.isFinite(score) || score < 0 || score > 1) {
      return res.status(400).json({ error: 'confidence must be a number between 0 and 1' });
    }

    const worker = await prisma.worker.findUnique({ where: { id: workerId } });
    if (!worker) {
      return res.status(404).json({ error: 'Worker not found' });
    }

    const today = startOfToday();

    const existing = await prisma.attendanceRecord.findUnique({
      where: { workerId_date: { workerId, date: today } },
    });

    if (existing) {
      return res.status(200).json({
        duplicate: true,
        message: 'Worker already checked in today',
        record: existing,
      });
    }

    let record;
    try {
      record = await prisma.attendanceRecord.create({
        data: {
          workerId,
          projectId: worker.projectId,
          matchConfidence: score,
          date: today,
        },
        include: { worker: { select: { id: true, name: true, employeeId: true } } },
      });
    } catch (err) {
      // Two frames matching the same worker within milliseconds can both pass the
      // findUnique check above; the DB unique constraint is the real guard.
      if (err.code === 'P2002') {
        return res.status(200).json({ duplicate: true, message: 'Worker already checked in today' });
      }
      throw err;
    }

    // Clients get the event (so counts refresh) but not who checked in.
    emitSplit(getIO(), worker.projectId, 'attendance:checkin', record, (r) => ({ ...r, workerId: null, worker: null }));

    res.status(201).json(record);
  } catch (err) {
    console.error('Attendance record error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/internal/unknown-visitor { cameraId, frameImageBase64, closestSimilarity? }
//
// A face the AI service saw on a site camera that matched no enrolled worker.
// Stores the snapshot (never an embedding - an unknown visitor's biometric
// data is not kept) and pushes it live to the project's staff. The AI service
// de-duplicates the same unknown face, so this records each visit once.
router.post('/unknown-visitor', internalAuth, async (req, res) => {
  try {
    const { cameraId, frameImageBase64, closestSimilarity } = req.body || {};
    if (!cameraId || typeof frameImageBase64 !== 'string' || !frameImageBase64) {
      return res.status(400).json({ error: 'cameraId and frameImageBase64 are required' });
    }
    let similarity = null;
    if (closestSimilarity !== undefined && closestSimilarity !== null) {
      similarity = Number(closestSimilarity);
      if (!Number.isFinite(similarity) || similarity < -1 || similarity > 1) {
        return res.status(400).json({ error: 'closestSimilarity must be between -1 and 1' });
      }
    }
    const camera = await prisma.camera.findUnique({ where: { id: String(cameraId) }, select: { id: true, projectId: true, name: true, zone: true } });
    if (!camera) return res.status(404).json({ error: 'Camera not found' });

    const buffer = Buffer.from(frameImageBase64.replace(/^data:image\/\w+;base64,/, ''), 'base64');
    if (buffer.length === 0) return res.status(400).json({ error: 'frameImageBase64 is not valid base64' });
    if (buffer.length > MAX_FRAME_BYTES) return res.status(413).json({ error: 'Frame image too large' });

    let imageUrl;
    try {
      imageUrl = (await uploadBuffer(buffer, 'unknown-visitor.jpg', 'image/jpeg')).url;
    } catch (uploadErr) {
      // Unlike a safety alert, a visitor entry is only its photo - without
      // storage there is nothing worth saving, so tell the caller to retry.
      console.error('Unknown visitor upload failed:', uploadErr.message || uploadErr.code || uploadErr.name);
      return res.status(503).json({ error: 'Object storage unavailable' });
    }

    const visitor = await prisma.unknownVisitor.create({
      data: { projectId: camera.projectId, cameraId: camera.id, imageUrl, closestSimilarity: similarity === null ? null : Math.round(similarity * 10000) / 10000 },
    });
    const payload = { ...visitor, closestSimilarity: similarity, camera: { id: camera.id, name: camera.name, zone: camera.zone } };
    const io = getIO();
    if (io) io.to(staffRoom(camera.projectId)).emit('attendance:unknown-visitor', payload);
    res.status(201).json(payload);
  } catch (err) {
    console.error('Unknown visitor error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
