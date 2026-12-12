const { verifyJWT, resolveSessionUser } = require('../middleware/auth');

// Socket.io middleware: verifies the JWT sent in the handshake (auth.token)
// with the same checks as the Express authenticateToken middleware - signature,
// then a database re-check so a deactivated or logged-out account can't open a
// realtime connection with a token that hasn't expired yet.
async function socketAuthMiddleware(socket, next) {
  const token = socket.handshake.auth?.token;

  if (!token) {
    return next(new Error('Authentication required'));
  }

  const payload = verifyJWT(token, process.env.JWT_SECRET);
  if (!payload) {
    return next(new Error('Invalid or expired token'));
  }

  try {
    const result = await resolveSessionUser(payload);
    if (!result.user) return next(new Error(result.error));
    socket.user = result.user; // { userId, role }
    next();
  } catch (err) {
    console.error('Socket auth lookup error:', err);
    next(new Error('Authentication failed'));
  }
}

module.exports = socketAuthMiddleware;
