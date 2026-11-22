const db = require('../config/db');

let ioInstance = null;

function setSocketIO(io) {
  ioInstance = io;
}

/**
 * Creates a database-backed notification and broadcasts via Socket.IO if active.
 */
function createNotification({ userId, type, title, message, link = null }) {
  try {
    const stmt = db.prepare(`
      INSERT INTO notifications (user_id, type, title, message, link, is_read)
      VALUES (?, ?, ?, ?, ?, 0)
    `);
    const result = stmt.run(userId, type, title, message, link);

    const notification = {
      id: result.lastInsertRowid,
      user_id: userId,
      type,
      title,
      message,
      link,
      is_read: 0,
      created_at: new Date().toISOString()
    };

    if (ioInstance) {
      ioInstance.to(`user_${userId}`).emit('new_notification', notification);
    }

    return notification;
  } catch (err) {
    console.error('Failed to create notification:', err);
    return null;
  }
}

module.exports = {
  setSocketIO,
  createNotification
};

