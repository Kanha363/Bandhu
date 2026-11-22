const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');

router.use(requireAuth);

// 1. Get user notifications
router.get('/', (req, res) => {
  try {
    const notifications = db.prepare(`
      SELECT * FROM notifications
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 50
    `).all(req.user.id);

    const unreadCount = db.prepare(`
      SELECT COUNT(*) as count FROM notifications
      WHERE user_id = ? AND is_read = 0
    `).get(req.user.id).count;

    return res.json({
      success: true,
      data: notifications,
      unreadCount
    });
  } catch (err) {
    console.error('Error fetching notifications:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve notifications.' });
  }
});

// 2. Mark Single Notification as Read
router.put('/:id/read', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    db.prepare(`
      UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?
    `).run(id, req.user.id);

    return res.json({ success: true, message: 'Notification marked as read.' });
  } catch (err) {
    console.error('Error updating notification:', err);
    return res.status(500).json({ success: false, message: 'Failed to update notification.' });
  }
});

// 3. Mark All Notifications as Read
router.put('/mark-all-read', (req, res) => {
  try {
    db.prepare(`
      UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0
    `).run(req.user.id);

    return res.json({ success: true, message: 'All notifications marked as read.' });
  } catch (err) {
    console.error('Error marking all notifications read:', err);
    return res.status(500).json({ success: false, message: 'Failed to update notifications.' });
  }
});

// 4. Delete Notification
router.delete('/:id', (req, res) => {
  try {
    const id = parseInt(req.params.id, 10);
    db.prepare(`
      DELETE FROM notifications WHERE id = ? AND user_id = ?
    `).run(id, req.user.id);

    return res.json({ success: true, message: 'Notification deleted.' });
  } catch (err) {
    console.error('Error deleting notification:', err);
    return res.status(500).json({ success: false, message: 'Failed to delete notification.' });
  }
});

module.exports = router;

