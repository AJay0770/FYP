const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken, authorizeRole } = require('../middleware/auth');
const { generatePresignedUrl, getPublicUrl } = require('../utils/s3');
const { isEngineerAssigned, userHasProjectAccess } = require('../utils/projectAccess');
const { checkPresign, isStoredObjectUrl, mediaKindOf } = require('../utils/uploads');

const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'mp4', 'mov'];
const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50MB
const DESCRIPTION_MAX = 5000;
const MAX_MEDIA_PER_UPDATE = 20;

// POST /api/projects/:id/updates/presign (ENGINEER only, must be assigned)
router.post('/presign', authenticateToken, authorizeRole('ENGINEER'), async (req, res) => {
  try {
    const { id: projectId } = req.params;
    const checked = checkPresign(req.body, { allowed: ALLOWED_EXTENSIONS, maxBytes: MAX_FILE_SIZE_BYTES, maxLabel: '50MB' });
    if (checked.error) return res.status(400).json({ error: checked.error });

    const assigned = await isEngineerAssigned(projectId, req.user.userId);
    if (!assigned) {
      return res.status(403).json({ error: 'Forbidden: not assigned to this project' });
    }

    const { presignedUrl, key } = await generatePresignedUrl(checked.fileName, checked.contentType);
    const publicUrl = getPublicUrl(key);

    res.json({ presignedUrl, publicUrl });
  } catch (err) {
    console.error('Presign error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/projects/:id/updates (ENGINEER only, must be assigned)
router.post('/', authenticateToken, authorizeRole('ENGINEER'), async (req, res) => {
  try {
    const { id: projectId } = req.params;
    const { description, mediaUrls } = req.body;

    if (typeof description !== 'string' || !description.trim()) {
      return res.status(400).json({ error: 'description is required' });
    }
    if (description.trim().length > DESCRIPTION_MAX) {
      return res.status(400).json({ error: `description must be ${DESCRIPTION_MAX} characters or fewer` });
    }
    if (mediaUrls !== undefined && (!Array.isArray(mediaUrls) || !mediaUrls.every((u) => typeof u === 'string'))) {
      return res.status(400).json({ error: 'mediaUrls must be a list of URLs' });
    }
    const urls = mediaUrls || [];
    if (urls.length > MAX_MEDIA_PER_UPDATE) {
      return res.status(400).json({ error: `An update can have at most ${MAX_MEDIA_PER_UPDATE} files` });
    }
    // Only files uploaded through the presign above, and only images/videos.
    if (!urls.every((u) => isStoredObjectUrl(u) && mediaKindOf(u))) {
      return res.status(400).json({ error: 'mediaUrls must be images or videos uploaded to this project' });
    }
    // Recorded from the files themselves, so the feed can label video updates.
    const kinds = new Set(urls.map(mediaKindOf));
    const mediaType = kinds.size > 1 ? 'MIXED' : kinds.has('VIDEO') ? 'VIDEO' : 'IMAGE';

    const assigned = await isEngineerAssigned(projectId, req.user.userId);
    if (!assigned) {
      return res.status(403).json({ error: 'Forbidden: not assigned to this project' });
    }

    const update = await prisma.siteUpdate.create({
      data: {
        projectId,
        engineerId: req.user.userId,
        description: description.trim(),
        mediaUrls: urls,
        mediaType,
      },
    });

    res.status(201).json(update);
  } catch (err) {
    console.error('Create update error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /api/projects/:id/updates (role-scoped, newest-first)
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const updates = await prisma.siteUpdate.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: { engineer: { select: { id: true, name: true, email: true, role: true } } },
    });

    res.json(updates);
  } catch (err) {
    console.error('Get updates error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
