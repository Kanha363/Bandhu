const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const upload = require('../middleware/upload');

// Enforce customer authentication for all routes in this router
router.use(requireAuth, requireRole('customer'));

// 1. Get Customer Profile
router.get('/profile', (req, res) => {
  try {
    const profile = db.prepare(`
      SELECT 
        u.id,
        u.full_name,
        u.email,
        u.mobile_number,
        u.profile_photo,
        u.created_at,
        cp.address,
        cp.city,
        cp.state,
        cp.emergency_contact
      FROM users u
      LEFT JOIN customer_profiles cp ON u.id = cp.user_id
      WHERE u.id = ?
    `).get(req.user.id);

    return res.json({ success: true, data: profile });
  } catch (err) {
    console.error('Error fetching customer profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve profile details.' });
  }
});

// 2. Update Customer Profile
router.put('/profile', (req, res) => {
  try {
    const { full_name, mobile_number, address, city, state, emergency_contact } = req.body;

    if (!full_name || !mobile_number) {
      return res.status(400).json({ success: false, message: 'Full name and mobile number are required.' });
    }

    db.transaction(() => {
      // Update users table
      db.prepare(`
        UPDATE users
        SET full_name = ?, mobile_number = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(full_name.trim(), mobile_number.trim(), req.user.id);

      // Ensure customer_profiles record exists and update
      const existingProfile = db.prepare('SELECT id FROM customer_profiles WHERE user_id = ?').get(req.user.id);
      if (existingProfile) {
        db.prepare(`
          UPDATE customer_profiles
          SET address = ?, city = ?, state = ?, emergency_contact = ?, updated_at = CURRENT_TIMESTAMP
          WHERE user_id = ?
        `).run(address || '', city || '', state || '', emergency_contact || '', req.user.id);
      } else {
        db.prepare(`
          INSERT INTO customer_profiles (user_id, address, city, state, emergency_contact)
          VALUES (?, ?, ?, ?, ?)
        `).run(req.user.id, address || '', city || '', state || '', emergency_contact || '');
      }
    })();

    return res.json({ success: true, message: 'Profile updated successfully.' });
  } catch (err) {
    console.error('Error updating customer profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to update profile.' });
  }
});

// 3. Upload Profile Photo
router.post('/upload-photo', upload.single('photo'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select an image file to upload.' });
    }

    const photoUrl = `/uploads/${req.file.filename}`;
    db.prepare(`
      UPDATE users SET profile_photo = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(photoUrl, req.user.id);

    return res.json({
      success: true,
      message: 'Profile photo uploaded successfully.',
      photoUrl
    });
  } catch (err) {
    console.error('Error uploading photo:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to upload photo.' });
  }
});

// 4. Change Password
router.put('/change-password', (req, res) => {
  try {
    const { current_password, new_password, confirm_password } = req.body;

    if (!current_password || !new_password) {
      return res.status(400).json({ success: false, message: 'Current and new password are required.' });
    }

    if (new_password.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters long.' });
    }

    if (confirm_password && new_password !== confirm_password) {
      return res.status(400).json({ success: false, message: 'New passwords do not match.' });
    }

    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    const isMatch = bcrypt.compareSync(current_password, user.password_hash);

    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    const salt = bcrypt.genSaltSync(10);
    const newHash = bcrypt.hashSync(new_password, salt);

    db.prepare(`
      UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(newHash, req.user.id);

    return res.json({ success: true, message: 'Password changed successfully.' });
  } catch (err) {
    console.error('Error changing password:', err);
    return res.status(500).json({ success: false, message: 'Failed to change password.' });
  }
});

// 5. Customer Dashboard Summary Statistics
router.get('/dashboard-summary', (req, res) => {
  try {
    const totalBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings WHERE customer_id = ?
    `).get(req.user.id).count;

    const upcomingBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings 
      WHERE customer_id = ? AND booking_status = 'Accepted' AND service_date >= date('now')
    `).get(req.user.id).count;

    const pendingBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings 
      WHERE customer_id = ? AND booking_status = 'Pending'
    `).get(req.user.id).count;

    const completedBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings 
      WHERE customer_id = ? AND booking_status = 'Completed'
    `).get(req.user.id).count;

    const recentBookings = db.prepare(`
      SELECT 
        b.id,
        b.booking_reference,
        b.service_category,
        b.service_date,
        b.service_time,
        b.total_amount,
        b.booking_status,
        b.created_at,
        u.full_name as caregiver_name,
        u.profile_photo as caregiver_photo,
        c.id as caregiver_id
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u ON c.user_id = u.id
      WHERE b.customer_id = ?
      ORDER BY b.created_at DESC
      LIMIT 5
    `).all(req.user.id);

    const recentConversations = db.prepare(`
      SELECT 
        conv.id as conversation_id,
        conv.updated_at,
        u.id as caregiver_user_id,
        u.full_name as caregiver_name,
        u.profile_photo as caregiver_photo,
        (SELECT message_text FROM messages WHERE conversation_id = conv.id ORDER BY created_at DESC LIMIT 1) as last_message,
        (SELECT created_at FROM messages WHERE conversation_id = conv.id ORDER BY created_at DESC LIMIT 1) as last_message_time,
        (SELECT COUNT(*) FROM messages WHERE conversation_id = conv.id AND sender_id != ? AND is_read = 0) as unread_count
      FROM conversations conv
      JOIN users u ON conv.caregiver_user_id = u.id
      WHERE conv.customer_id = ?
      ORDER BY conv.updated_at DESC
      LIMIT 5
    `).all(req.user.id, req.user.id);

    return res.json({
      success: true,
      data: {
        totalBookings,
        upcomingBookings,
        pendingBookings,
        completedBookings,
        recentBookings,
        recentConversations
      }
    });
  } catch (err) {
    console.error('Error fetching dashboard summary:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve dashboard data.' });
  }
});

// 6. Saved Caregivers Management
router.get('/saved-caregivers', (req, res) => {
  try {
    const saved = db.prepare(`
      SELECT 
        sc.id as saved_id,
        sc.created_at as saved_at,
        c.id as caregiver_id,
        c.service_category,
        c.experience_years,
        c.qualification,
        c.hourly_rate,
        c.daily_rate,
        c.city,
        c.state,
        c.availability_status,
        u.full_name,
        u.profile_photo,
        COALESCE(AVG(r.rating), 0) as average_rating,
        COUNT(r.id) as review_count
      FROM saved_caregivers sc
      JOIN caregivers c ON sc.caregiver_id = c.id
      JOIN users u ON c.user_id = u.id
      LEFT JOIN reviews r ON c.id = r.caregiver_id AND r.status = 'visible'
      WHERE sc.customer_id = ? AND u.account_status = 'active'
      GROUP BY sc.id
      ORDER BY sc.created_at DESC
    `).all(req.user.id);

    return res.json({ success: true, data: saved });
  } catch (err) {
    console.error('Error fetching saved caregivers:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve saved caregivers.' });
  }
});

router.post('/saved-caregivers/:caregiverId', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.caregiverId, 10);
    const caregiver = db.prepare('SELECT id FROM caregivers WHERE id = ?').get(caregiverId);
    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver not found.' });
    }

    const existing = db.prepare(`
      SELECT id FROM saved_caregivers WHERE customer_id = ? AND caregiver_id = ?
    `).get(req.user.id, caregiverId);

    if (existing) {
      return res.json({ success: true, message: 'Caregiver already in saved list.', isSaved: true });
    }

    db.prepare(`
      INSERT INTO saved_caregivers (customer_id, caregiver_id)
      VALUES (?, ?)
    `).run(req.user.id, caregiverId);

    return res.json({ success: true, message: 'Caregiver added to your saved list.', isSaved: true });
  } catch (err) {
    console.error('Error saving caregiver:', err);
    return res.status(500).json({ success: false, message: 'Failed to save caregiver.' });
  }
});

router.delete('/saved-caregivers/:caregiverId', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.caregiverId, 10);
    db.prepare(`
      DELETE FROM saved_caregivers WHERE customer_id = ? AND caregiver_id = ?
    `).run(req.user.id, caregiverId);

    return res.json({ success: true, message: 'Caregiver removed from saved list.', isSaved: false });
  } catch (err) {
    console.error('Error removing saved caregiver:', err);
    return res.status(500).json({ success: false, message: 'Failed to remove saved caregiver.' });
  }
});

module.exports = router;

