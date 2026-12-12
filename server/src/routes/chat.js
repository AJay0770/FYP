const express = require('express');
const router = express.Router({ mergeParams: true });
const prisma = require('../utils/prisma');
const { authenticateToken } = require('../middleware/auth');
const { userHasProjectAccess } = require('../utils/projectAccess');
const { generatePresignedUrl, getPublicUrl } = require('../utils/s3');
const { checkPresign } = require('../utils/uploads');

// Chat attachments are documents and photos, not site media, so the allowed set
// is broader than the site-update presign (which is images/video only).
const ALLOWED_EXTENSIONS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'txt', 'mp4', 'mov'];
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25MB

// GET /api/projects/:id/chat/history (role-scoped)
router.get('/history', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Project not found' });
    }

    // Fetch newest 100 first (indexable, bounded), then reverse to chronological order.
    const recent = await prisma.chatMessage.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        sender: { select: { id: true, name: true, role: true } },
        mediaAsset: { select: { id: true, type: true, caption: true } },
      },
    });

    res.json(recent.reverse());
  } catch (err) {
    console.error('Get chat history error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/projects/:id/chat/presign (role-scoped)
 *
 * Issues an upload URL for a chat attachment, so the ChatMessage.fileUrl field
 * has a supported way to be populated. Unlike the site-update presign (assigned
 * ENGINEERs only), this is open to anyone with access to the project's chat —
 * clients and admins take part in the conversation too.
 */
router.post('/presign', authenticateToken, async (req, res) => {
  try {
    const { id: projectId } = req.params;
    const checked = checkPresign(req.body, { allowed: ALLOWED_EXTENSIONS, maxBytes: MAX_FILE_SIZE_BYTES, maxLabel: '25MB' });
    if (checked.error) return res.status(400).json({ error: checked.error });

    const hasAccess = await userHasProjectAccess(projectId, req.user);
    if (!hasAccess) {
      return res.status(404).json({ error: 'Project not found' });
    }

    const { presignedUrl, key } = await generatePresignedUrl(checked.fileName, checked.contentType);
    res.json({ presignedUrl, publicUrl: getPublicUrl(key) });
  } catch (err) {
    console.error('Chat presign error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
