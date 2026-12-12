const express = require('express');
const router = express.Router();
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { userHasProjectAccess } = require('../utils/projectAccess');
const { spawnClipCapture } = require('../utils/ffmpeg');
const { isLocalDevice, getHolder } = require('../utils/localDevices');
const { uploadBuffer } = require('../utils/s3');

const CLIP_SECONDS = 30;
// Capture is 30s; allow generous headroom for connect + encode before giving up.
const CAPTURE_TIMEOUT_MS = (CLIP_SECONDS + 30) * 1000;

function captureClip(rtspUrl, outputPath, cameraId) {
  let ffmpeg;
  try {
    ffmpeg = spawnClipCapture(rtspUrl, outputPath, { durationSeconds: CLIP_SECONDS, cameraId });
  } catch (err) {
    throw Object.assign(new Error(err.message), { statusCode: 502 });
  }

  return new Promise((resolve, reject) => {
    let stderr = '';

    const timer = setTimeout(() => {
      ffmpeg.kill('SIGKILL');
      reject(Object.assign(new Error('Clip capture timed out'), { statusCode: 504 }));
    }, CAPTURE_TIMEOUT_MS);

    ffmpeg.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });

    ffmpeg.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(Object.assign(new Error('ffmpeg is not installed on the server'), { statusCode: 501 }));
      } else {
        reject(Object.assign(new Error(err.message), { statusCode: 502 }));
      }
    });

    ffmpeg.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      reject(
        Object.assign(new Error(`ffmpeg exited ${code}: ${stderr.trim().slice(0, 300)}`), {
          statusCode: 502,
        })
      );
    });
  });
}

// POST /api/cameras/:id/record-clip
router.post('/:id/record-clip', authenticateToken, async (req, res) => {
  const { id: cameraId } = req.params;
  let tempPath;

  try {
    const camera = await prisma.camera.findUnique({ where: { id: cameraId } });
    if (!camera) return res.status(404).json({ error: 'Camera not found' });

    const hasAccess = await userHasProjectAccess(camera.projectId, req.user);
    if (!hasAccess) return res.status(404).json({ error: 'Camera not found' });

    // Recording a shared local webcam requires it to be assigned here, same
    // as viewing it (routes/cameraDevice.js); a recording never takes it.
    if (isLocalDevice(camera.rtspUrl) && (await getHolder(camera.rtspUrl)) !== camera.id) {
      return res.status(409).json({ error: 'The webcam is not assigned to this camera' });
    }

    tempPath = path.join(os.tmpdir(), `clip-${crypto.randomUUID()}.mp4`);

    await captureClip(camera.rtspUrl, tempPath, camera.id);

    const buffer = await fs.readFile(tempPath);
    if (buffer.length === 0) {
      await prisma.camera.update({ where: { id: cameraId }, data: { status: 'OFFLINE' } });
      return res.status(502).json({ error: 'Camera produced an empty clip' });
    }

    const safeName = camera.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const { url } = await uploadBuffer(buffer, `${safeName}-clip.mp4`, 'video/mp4');

    await prisma.camera.update({ where: { id: cameraId }, data: { status: 'ONLINE' } });

    // Land it in the project's Media tab automatically - a recorded clip is
    // useless if the only place its URL exists is this one-off API response.
    // Not fatal if it fails: the clip is already safely uploaded either way.
    await prisma.mediaAsset
      .create({
        data: {
          projectId: camera.projectId,
          cameraId: camera.id,
          type: 'VIDEO',
          source: 'CLIP_RECORDING',
          url,
          caption: `${camera.name} - ${CLIP_SECONDS}s clip`,
          uploadedById: req.user.userId,
        },
      })
      .catch((err) => console.error('Failed to record clip in media library:', err.message));

    res.status(201).json({
      clipUrl: url,
      cameraId,
      durationSeconds: CLIP_SECONDS,
      sizeBytes: buffer.length,
    });
  } catch (err) {
    console.error('Record clip error:', err.message);

    // A capture failure means we could not reach the source.
    if (err.statusCode === 502 || err.statusCode === 504) {
      await prisma.camera
        .update({ where: { id: cameraId }, data: { status: 'OFFLINE' } })
        .catch(() => {});
    }

    // ffmpeg's stderr (in err.message for 502/504) names internal paths and
    // the camera source, so it stays in the server log. 4xx messages are our
    // own, written for the user, and pass through.
    const status = err.statusCode || 500;
    const message =
      status === 502 ? 'Could not record from this camera. Check that it is online and try again.'
      : status === 504 ? 'The camera did not respond in time. Try again in a moment.'
      : status < 500 ? err.message
      : 'Internal server error';
    res.status(status).json({ error: message });
  } finally {
    if (tempPath) await fs.unlink(tempPath).catch(() => {});
  }
});

module.exports = router;
