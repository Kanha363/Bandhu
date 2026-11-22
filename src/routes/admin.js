const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const { createNotification } = require('../services/notificationService');

// Enforce admin role on all routes
router.use(requireAuth, requireRole('admin'));

// Helper to log admin actions
function logAudit(adminId, action, targetType, targetId, details) {
  try {
    db.prepare(`
      INSERT INTO admin_audit_logs (admin_id, action, target_type, target_id, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(adminId, action, targetType, targetId, details);
  } catch (err) {
    console.error('Audit log write error:', err);
  }
}

// 1. Dashboard Metrics (5 Required Cards + Revenue & Bookings)
router.get('/dashboard-metrics', (req, res) => {
  try {
    const totalUsers = db.prepare('SELECT COUNT(*) as count FROM users').get().count;
    const totalCustomers = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'customer'").get().count;
    const totalCaregivers = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'caregiver'").get().count;
    const pendingVerifications = db.prepare("SELECT COUNT(*) as count FROM caregivers WHERE verification_status = 'Pending'").get().count;
    const approvedCaregivers = db.prepare("SELECT COUNT(*) as count FROM caregivers WHERE verification_status = 'Approved'").get().count;

    const totalBookings = db.prepare('SELECT COUNT(*) as count FROM bookings').get().count;
    const completedBookings = db.prepare("SELECT COUNT(*) as count FROM bookings WHERE booking_status = 'Completed'").get().count;
    const totalRevenue = db.prepare("SELECT COALESCE(SUM(amount), 0) as total FROM payments WHERE payment_status = 'Paid'").get().total;

    const recentPendingCaregivers = db.prepare(`
      SELECT c.id, c.service_category, c.experience_years, c.qualification, c.city, c.created_at, u.full_name, u.email, u.mobile_number
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      WHERE c.verification_status = 'Pending'
      ORDER BY c.created_at DESC
      LIMIT 5
    `).all();

    const recentBookings = db.prepare(`
      SELECT b.id, b.booking_reference, b.service_category, b.service_date, b.total_amount, b.booking_status,
             u_cust.full_name as customer_name, u_care.full_name as caregiver_name
      FROM bookings b
      JOIN users u_cust ON b.customer_id = u_cust.id
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      ORDER BY b.created_at DESC
      LIMIT 5
    `).all();

    return res.json({
      success: true,
      data: {
        metrics: {
          totalUsers,
          totalCustomers,
          totalCaregivers,
          pendingVerifications,
          approvedCaregivers,
          totalBookings,
          completedBookings,
          totalRevenue
        },
        recentPendingCaregivers,
        recentBookings
      }
    });
  } catch (err) {
    console.error('Error fetching admin metrics:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve admin metrics.' });
  }
});

// 2. Caregiver Management List
router.get('/caregivers', (req, res) => {
  try {
    const { status, search } = req.query;

    let query = `
      SELECT 
        c.id,
        c.user_id,
        c.service_category,
        c.bio,
        c.experience_years,
        c.qualification,
        c.city,
        c.state,
        c.hourly_rate,
        c.availability_status,
        c.verification_status,
        c.rejection_reason,
        c.created_at,
        u.full_name,
        u.email,
        u.mobile_number,
        u.account_status,
        u.profile_photo,
        COALESCE(AVG(r.rating), 0) as avg_rating,
        COUNT(r.id) as review_count
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      LEFT JOIN reviews r ON c.id = r.caregiver_id
    `;

    const conditions = [];
    const params = [];

    if (status && status !== 'All') {
      conditions.push('c.verification_status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.mobile_number LIKE ? OR c.city LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' GROUP BY c.id ORDER BY c.created_at DESC';

    const caregivers = db.prepare(query).all(...params);
    return res.json({ success: true, data: caregivers });
  } catch (err) {
    console.error('Error fetching caregivers for admin:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve caregivers.' });
  }
});

// 3. Caregiver Detailed Profile (Admin View)
router.get('/caregivers/:id', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.id, 10);
    const caregiver = db.prepare(`
      SELECT 
        c.*,
        u.full_name,
        u.email,
        u.mobile_number,
        u.profile_photo,
        u.account_status,
        u.created_at as registered_at
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      WHERE c.id = ?
    `).get(caregiverId);

    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver not found.' });
    }

    const bookings = db.prepare(`
      SELECT b.id, b.booking_reference, b.service_date, b.booking_status, b.total_amount, u.full_name as customer_name
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      WHERE b.caregiver_id = ?
      ORDER BY b.created_at DESC
      LIMIT 10
    `).all(caregiverId);

    return res.json({ success: true, data: { ...caregiver, bookings } });
  } catch (err) {
    console.error('Error fetching caregiver detail:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve caregiver details.' });
  }
});

// 4. Verify / Approve / Reject Caregiver
router.put('/caregivers/:id/verify', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.id, 10);
    const { status, reason } = req.body;

    if (!['Approved', 'Rejected', 'Pending'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid verification status.' });
    }

    const caregiver = db.prepare(`
      SELECT c.id, c.user_id, u.full_name, u.email
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      WHERE c.id = ?
    `).get(caregiverId);

    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver not found.' });
    }

    db.prepare(`
      UPDATE caregivers
      SET verification_status = ?, rejection_reason = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(status, status === 'Rejected' ? reason || 'Administrative review requirements not met.' : null, caregiverId);

    // Audit log
    logAudit(
      req.user.id,
      `CAREGIVER_VERIFICATION_${status.toUpperCase()}`,
      'caregiver',
      caregiverId,
      `Status changed to ${status}. Reason/Notes: ${reason || 'N/A'}`
    );

    // Notify Caregiver
    createNotification({
      userId: caregiver.user_id,
      type: 'verification_update',
      title: `Account Verification: ${status}`,
      message: status === 'Approved'
        ? 'Congratulations! Your caregiver profile has been approved. You are now discoverable to clients.'
        : `Your caregiver application was ${status.toLowerCase()}. ${reason ? 'Reason: ' + reason : ''}`,
      link: '/caregiver/dashboard'
    });

    return res.json({
      success: true,
      message: `Caregiver status updated to ${status}.`
    });
  } catch (err) {
    console.error('Error verifying caregiver:', err);
    return res.status(500).json({ success: false, message: 'Failed to update caregiver verification status.' });
  }
});

// 5. User Management List
router.get('/users', (req, res) => {
  try {
    const { role, status, search } = req.query;

    let query = `
      SELECT id, full_name, email, mobile_number, role, profile_photo, account_status, created_at
      FROM users
    `;

    const conditions = [];
    const params = [];

    if (role && role !== 'All') {
      conditions.push('role = ?');
      params.push(role);
    }

    if (status && status !== 'All') {
      conditions.push('account_status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      conditions.push('(full_name LIKE ? OR email LIKE ? OR mobile_number LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' ORDER BY created_at DESC';

    const users = db.prepare(query).all(...params);
    return res.json({ success: true, data: users });
  } catch (err) {
    console.error('Error fetching users:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve users.' });
  }
});

// 6. User Status Update (Activate / Deactivate / Suspend)
router.put('/users/:id/status', (req, res) => {
  try {
    const targetUserId = parseInt(req.params.id, 10);
    const { status, reason } = req.body;

    if (!['active', 'inactive', 'suspended'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid account status.' });
    }

    if (targetUserId === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot alter your own administrator account status.' });
    }

    const targetUser = db.prepare('SELECT id, full_name, email, role, account_status FROM users WHERE id = ?').get(targetUserId);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    db.prepare(`
      UPDATE users SET account_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(status, targetUserId);

    logAudit(
      req.user.id,
      `USER_STATUS_${status.toUpperCase()}`,
      'user',
      targetUserId,
      `User ${targetUser.email} status changed from ${targetUser.account_status} to ${status}. Reason: ${reason || 'N/A'}`
    );

    return res.json({
      success: true,
      message: `User status changed to ${status}.`
    });
  } catch (err) {
    console.error('Error updating user status:', err);
    return res.status(500).json({ success: false, message: 'Failed to update user status.' });
  }
});

// 7. Booking Management List (Admin)
router.get('/bookings', (req, res) => {
  try {
    const { status, search } = req.query;

    let query = `
      SELECT 
        b.*,
        u_cust.full_name as customer_name,
        u_cust.email as customer_email,
        u_care.full_name as caregiver_name,
        u_care.email as caregiver_email,
        p.payment_status,
        p.transaction_id
      FROM bookings b
      JOIN users u_cust ON b.customer_id = u_cust.id
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      LEFT JOIN payments p ON b.id = p.booking_id
    `;

    const conditions = [];
    const params = [];

    if (status && status !== 'All') {
      conditions.push('b.booking_status = ?');
      params.push(status);
    }

    if (search && search.trim()) {
      conditions.push('(b.booking_reference LIKE ? OR u_cust.full_name LIKE ? OR u_care.full_name LIKE ?)');
      const term = `%${search.trim()}%`;
      params.push(term, term, term);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' ORDER BY b.created_at DESC';

    const bookings = db.prepare(query).all(...params);
    return res.json({ success: true, data: bookings });
  } catch (err) {
    console.error('Error fetching admin bookings:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve bookings.' });
  }
});

// 8. Review Management & Moderation
router.get('/reviews', (req, res) => {
  try {
    const { status } = req.query;

    let query = `
      SELECT 
        r.*,
        u_cust.full_name as customer_name,
        u_care.full_name as caregiver_name,
        b.booking_reference
      FROM reviews r
      JOIN users u_cust ON r.customer_id = u_cust.id
      JOIN caregivers c ON r.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      JOIN bookings b ON r.booking_id = b.id
    `;

    const conditions = [];
    const params = [];

    if (status && status !== 'All') {
      conditions.push('r.status = ?');
      params.push(status);
    }

    if (conditions.length > 0) {
      query += ` WHERE ${conditions.join(' AND ')}`;
    }

    query += ' ORDER BY r.created_at DESC';

    const reviews = db.prepare(query).all(...params);
    return res.json({ success: true, data: reviews });
  } catch (err) {
    console.error('Error fetching reviews for admin:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve reviews.' });
  }
});

router.put('/reviews/:id/moderate', (req, res) => {
  try {
    const reviewId = parseInt(req.params.id, 10);
    const { status, note } = req.body;

    if (!['visible', 'hidden', 'flagged'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid review status.' });
    }

    db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, reviewId);

    logAudit(
      req.user.id,
      `MODERATE_REVIEW_${status.toUpperCase()}`,
      'review',
      reviewId,
      `Moderation action: set to ${status}. Note: ${note || 'N/A'}`
    );

    return res.json({ success: true, message: `Review status updated to ${status}.` });
  } catch (err) {
    console.error('Error moderating review:', err);
    return res.status(500).json({ success: false, message: 'Failed to moderate review.' });
  }
});

// 9. Admin Audit Logs
router.get('/audit-logs', (req, res) => {
  try {
    const logs = db.prepare(`
      SELECT 
        l.*,
        u.full_name as admin_name,
        u.email as admin_email
      FROM admin_audit_logs l
      JOIN users u ON l.admin_id = u.id
      ORDER BY l.created_at DESC
      LIMIT 100
    `).all();

    return res.json({ success: true, data: logs });
  } catch (err) {
    console.error('Error fetching audit logs:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve audit logs.' });
  }
});

module.exports = router;

