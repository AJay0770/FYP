const express = require('express');
const router = express.Router();
const prisma = require('../../utils/prisma');
const internalAuth = require('../../middleware/internalAuth');
const { classifySource, isWellFormed } = require('../../utils/cameraSource');

// Network/file sources the AI service can open on its own, without a person
// assigning a local device to the camera first.
const MONITORABLE = new Set(['rtsp', 'http', 'rtmp', 'file']);

/**
 * GET /api/internal/cameras
 *
 * Every camera the AI service should watch continuously (always-on safety
 * detection and, for ENTRANCE cameras, automatic attendance). Before this, a
 * camera was only analysed while somebody had its live view open, so an
 * unwatched site raised no alerts at all.
 *
 * Internal-only: the sources can carry camera credentials (rtsp://user:pass@),
 * which never go to the browser. Local device indices (laptop webcams) are
 * excluded - those are attached by a person through /api/cameras/:id/device.
 * Cameras on COMPLETED projects are not monitored.
 */
router.get('/cameras', internalAuth, async (req, res) => {
  try {
    const cameras = await prisma.camera.findMany({
      where: { project: { status: { not: 'COMPLETED' } } },
      select: { id: true, projectId: true, name: true, zone: true, rtspUrl: true },
    });
    const monitorable = [];
    for (const c of cameras) {
      const { source, type, safe } = classifySource(c.rtspUrl);
      if (!safe || !isWellFormed(source) || !MONITORABLE.has(type)) continue;
      monitorable.push({ id: c.id, projectId: c.projectId, name: c.name, zone: c.zone, source, sourceType: type });
    }
    res.json(monitorable);
  } catch (err) {
    console.error('Internal cameras list error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
