const prisma = require('../utils/prisma');
const { userHasProjectAccess } = require('../utils/projectAccess');
const { isStoredObjectUrl } = require('../utils/uploads');

const CONTENT_MAX = 4000;

function registerChatHandlers(io, socket) {
  socket.on('chat:send', async (payload) => {
    try {
      const { projectId, fileUrl, mediaAssetId } = payload || {};
      const content = typeof payload?.content === 'string' ? payload.content.trim() : payload?.content;

      if (typeof projectId !== 'string' || (content !== undefined && content !== null && typeof content !== 'string')) {
        return socket.emit('error', { message: 'projectId and (content or mediaAssetId) are required' });
      }
      // A shared media item stands on its own - it doesn't need a typed
      // caption the way a plain text message needs actual text.
      if (!content && !mediaAssetId) {
        return socket.emit('error', { message: 'projectId and (content or mediaAssetId) are required' });
      }
      if (content && content.length > CONTENT_MAX) {
        return socket.emit('error', { message: `Messages must be ${CONTENT_MAX} characters or fewer` });
      }
      if (mediaAssetId !== undefined && mediaAssetId !== null && typeof mediaAssetId !== 'string') {
        return socket.emit('error', { message: 'mediaAssetId must be a media item id' });
      }
      // Attachments must be files uploaded through the chat presign, never an
      // arbitrary (possibly javascript:) link rendered to everyone in the room.
      if (fileUrl && !isStoredObjectUrl(fileUrl)) {
        return socket.emit('error', { message: 'Attachments must be uploaded through the chat' });
      }

      const room = `project:${projectId}`;
      if (!socket.rooms.has(room)) {
        return socket.emit('error', { message: 'Join the project room before sending messages' });
      }
      // Re-checked on every message: an engineer taken off the project (or a
      // deactivated account) must not keep posting through a socket that
      // joined the room while they still had access.
      const active = await prisma.user.findUnique({ where: { id: socket.user.userId }, select: { isActive: true } });
      if (!active?.isActive || !(await userHasProjectAccess(projectId, socket.user))) {
        socket.leave(room);
        return socket.emit('error', { message: 'Forbidden: no access to this project' });
      }

      let resolvedFileUrl = fileUrl || null;

      if (mediaAssetId) {
        const asset = await prisma.mediaAsset.findUnique({ where: { id: mediaAssetId } });
        // A media item can only be shared into the project it actually
        // belongs to - never trust the id alone.
        if (!asset || asset.projectId !== projectId) {
          return socket.emit('error', { message: 'Media item not found for this project' });
        }
        resolvedFileUrl = asset.url;
      }

      const message = await prisma.chatMessage.create({
        data: {
          projectId,
          senderId: socket.user.userId,
          content: content || '',
          fileUrl: resolvedFileUrl,
          mediaAssetId: mediaAssetId || null,
        },
        include: {
          sender: { select: { id: true, name: true, role: true } },
          mediaAsset: { select: { id: true, type: true, caption: true } },
        },
      });

      io.to(room).emit('chat:message', message);
    } catch (err) {
      console.error('chat:send error:', err);
      socket.emit('error', { message: 'Internal server error' });
    }
  });
}

module.exports = registerChatHandlers;
