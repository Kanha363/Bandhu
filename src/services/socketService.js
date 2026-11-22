const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../middleware/auth');
const db = require('../config/db');

function initSocket(io) {
  // Authentication middleware for socket connections
  io.use((socket, next) => {
    try {
      // Look for token in auth header or cookies
      let token = socket.handshake.auth?.token;
      if (!token && socket.handshake.headers?.cookie) {
        const cookies = socket.handshake.headers.cookie.split(';');
        for (const cookie of cookies) {
          const [name, val] = cookie.trim().split('=');
          if (name === 'bandhu_token') {
            token = decodeURIComponent(val);
            break;
          }
        }
      }

      if (!token) {
        return next(new Error('Authentication required for socket connection.'));
      }

      const decoded = jwt.verify(token, JWT_SECRET);
      const user = db.prepare('SELECT id, full_name, role FROM users WHERE id = ? AND account_status = "active"').get(decoded.id);
      if (!user) {
        return next(new Error('User not found or inactive.'));
      }

      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Invalid socket credentials.'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user;
    // Join personal user room for direct notifications
    socket.join(`user_${user.id}`);

    // Join conversation room
    socket.on('join_conversation', (conversationId) => {
      // Verify user is participant
      const conv = db.prepare(`
        SELECT id FROM conversations
        WHERE id = ? AND (customer_id = ? OR caregiver_user_id = ?)
      `).get(conversationId, user.id, user.id);

      if (conv) {
        socket.join(`conversation_${conversationId}`);
      }
    });

    // Leave conversation room
    socket.on('leave_conversation', (conversationId) => {
      socket.leave(`conversation_${conversationId}`);
    });

    socket.on('disconnect', () => {
      // Handled cleanly
    });
  });
}

module.exports = {
  initSocket
};

