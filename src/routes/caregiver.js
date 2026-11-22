const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');
const upload = require('../middleware/upload');
const { createNotification } = require('../services/notificationService');

// Enforce caregiver role
router.use(requireAuth, requireRole('caregiver'));

// 1. Get Caregiver Profile
router.get('/profile', (req, res) => {
  try {
    const profile = db.prepare(`
      SELECT 
        u.id as user_id,
        u.full_name,
        u.email,
        u.mobile_number,
        u.profile_photo,
        u.created_at as member_since,
        c.id as caregiver_id,
        c.service_category,
        c.bio,
        c.experience_years,
        c.qualification,
        c.address,
        c.city,
        c.state,
        c.hourly_rate,
        c.daily_rate,
        c.availability_status,
        c.availability_days,
        c.availability_timings,
        c.verification_status,
        c.rejection_reason
      FROM users u
      JOIN caregivers c ON u.id = c.user_id
      WHERE u.id = ?
    `).get(req.user.id);

    if (!profile) {
      return res.status(404).json({ success: false, message: 'Caregiver profile not found.' });
    }

    return res.json({ success: true, data: profile });
  } catch (err) {
    console.error('Error fetching caregiver profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve caregiver profile.' });
  }
});

// 2. Update Caregiver Profile (with Re-submission support)
router.put('/profile', (req, res) => {
  try {
    const {
      full_name,
      mobile_number,
      service_category,
      bio,
      experience_years,
      qualification,
      address,
      city,
      state,
      hourly_rate,
      daily_rate,
      availability_days,
      availability_timings,
      resubmit
    } = req.body;

    if (!full_name || !mobile_number) {
      return res.status(400).json({ success: false, message: 'Full name and mobile number are required.' });
    }

    const validCategories = ['Elder Care', 'Child Care', 'Patient Care'];
    if (service_category && !validCategories.includes(service_category)) {
      return res.status(400).json({ success: false, message: 'Invalid service category selected.' });
    }

    // Check existing verification status
    const currentCg = db.prepare('SELECT id, verification_status, rejection_reason FROM caregivers WHERE user_id = ?').get(req.user.id);
    let newStatus = currentCg ? currentCg.verification_status : 'Pending';
    let newRejectionReason = currentCg ? currentCg.rejection_reason : null;
    let wasResubmitted = false;

    // If currently rejected, or explicitly requested resubmit, set to Pending
    if (currentCg && (currentCg.verification_status === 'Rejected' || resubmit === true)) {
      newStatus = 'Pending';
      newRejectionReason = null;
      wasResubmitted = true;
    }

    db.transaction(() => {
      // Update User table
      db.prepare(`
        UPDATE users
        SET full_name = ?, mobile_number = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(full_name.trim(), mobile_number.trim(), req.user.id);

      // Update Caregiver table
      db.prepare(`
        UPDATE caregivers
        SET 
          service_category = COALESCE(?, service_category),
          bio = ?,
          experience_years = ?,
          qualification = ?,
          address = ?,
          city = ?,
          state = ?,
          hourly_rate = ?,
          daily_rate = ?,
          availability_days = COALESCE(?, availability_days),
          availability_timings = COALESCE(?, availability_timings),
          verification_status = ?,
          rejection_reason = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `).run(
        service_category || null,
        bio || '',
        parseInt(experience_years, 10) || 0,
        qualification || '',
        address || '',
        city || '',
        state || '',
        parseFloat(hourly_rate) || 350.00,
        parseFloat(daily_rate) || 2500.00,
        availability_days || 'Monday - Saturday',
        availability_timings || '09:00 AM - 06:00 PM',
        newStatus,
        newRejectionReason,
        req.user.id
      );
    })();

    // Notify admins if profile was resubmitted
    if (wasResubmitted) {
      const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
      for (const adm of admins) {
        createNotification({
          userId: adm.id,
          type: 'verification_update',
          title: 'Caregiver Profile Resubmitted',
          message: `${full_name.trim()} has revised and resubmitted their caregiver profile for verification.`,
          link: '/admin/caregivers'
        });
      }
    }

    return res.json({
      success: true,
      message: wasResubmitted
        ? 'Profile updated and resubmitted for administrative verification.'
        : 'Profile updated successfully.',
      verificationStatus: newStatus
    });
  } catch (err) {
    console.error('Error updating caregiver profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to update caregiver profile.' });
  }
});

// 3. Upload Caregiver Profile Photo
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
    console.error('Error uploading caregiver photo:', err);
    return res.status(500).json({ success: false, message: err.message || 'Failed to upload photo.' });
  }
});

// 4. Update Availability
router.put('/availability', (req, res) => {
  try {
    const { availability_status, availability_days, availability_timings } = req.body;
    const valid = ['available', 'busy', 'offline'];

    if (availability_status && !valid.includes(availability_status)) {
      return res.status(400).json({ success: false, message: 'Invalid availability status.' });
    }

    db.prepare(`
      UPDATE caregivers
      SET 
        availability_status = COALESCE(?, availability_status),
        availability_days = COALESCE(?, availability_days),
        availability_timings = COALESCE(?, availability_timings),
        updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ?
    `).run(
      availability_status || null,
      availability_days || null,
      availability_timings || null,
      req.user.id
    );

    return res.json({
      success: true,
      message: 'Availability schedule updated successfully.',
      availability_status
    });
  } catch (err) {
    console.error('Error updating availability:', err);
    return res.status(500).json({ success: false, message: 'Failed to update availability.' });
  }
});

// 5. Caregiver Dashboard Summary (with Profile Completion & Incomplete Check)
router.get('/dashboard-summary', (req, res) => {
  try {
    const caregiver = db.prepare(`
      SELECT 
        c.id, c.verification_status, c.rejection_reason, c.availability_status,
        c.bio, c.qualification, c.city, c.address, c.hourly_rate, c.daily_rate,
        c.availability_days, c.availability_timings,
        u.profile_photo, u.full_name, u.mobile_number
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      WHERE c.user_id = ?
    `).get(req.user.id);

    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver profile not found.' });
    }

    // Accurate calculation of 10 required fields:
    let completion = 15; // base registered with name and phone
    if (caregiver.profile_photo) completion += 15;
    if (caregiver.bio && caregiver.bio.trim().length >= 25) completion += 15;
    if (caregiver.qualification && caregiver.qualification.trim().length >= 3) completion += 15;
    if (caregiver.address && caregiver.city) completion += 15;
    if (caregiver.hourly_rate > 0 && caregiver.daily_rate > 0) completion += 15;
    if (caregiver.availability_days && caregiver.availability_timings) completion += 10;

    completion = Math.min(100, completion);
    const isIncomplete = completion < 100;

    // Total Requests
    const totalRequests = db.prepare(`
      SELECT COUNT(*) as count FROM bookings WHERE caregiver_id = ?
    `).get(caregiver.id).count;

    // Accepted Bookings
    const acceptedBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings WHERE caregiver_id = ? AND booking_status = 'Accepted'
    `).get(caregiver.id).count;

    // Completed Bookings
    const completedBookings = db.prepare(`
      SELECT COUNT(*) as count FROM bookings WHERE caregiver_id = ? AND booking_status = 'Completed'
    `).get(caregiver.id).count;

    // Unread Messages
    const unreadMessages = db.prepare(`
      SELECT COUNT(*) as count FROM messages m
      JOIN conversations c ON m.conversation_id = c.id
      WHERE c.caregiver_user_id = ? AND m.sender_id != ? AND m.is_read = 0
    `).get(req.user.id, req.user.id).count;

    // Pending requests list
    const pendingRequests = db.prepare(`
      SELECT 
        b.id,
        b.booking_reference,
        b.service_category,
        b.service_date,
        b.service_time,
        b.duration_hours,
        b.service_address,
        b.city,
        b.special_notes,
        b.total_amount,
        b.booking_status,
        b.created_at,
        u.id as customer_id,
        u.full_name as customer_name,
        u.profile_photo as customer_photo
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      WHERE b.caregiver_id = ? AND b.booking_status = 'Pending'
      ORDER BY b.created_at DESC
      LIMIT 10
    `).all(caregiver.id);

    // Upcoming accepted bookings
    const upcomingBookings = db.prepare(`
      SELECT 
        b.id,
        b.booking_reference,
        b.service_category,
        b.service_date,
        b.service_time,
        b.duration_hours,
        b.service_address,
        b.city,
        b.special_notes,
        b.total_amount,
        b.booking_status,
        u.id as customer_id,
        u.full_name as customer_name,
        u.mobile_number as customer_mobile,
        u.profile_photo as customer_photo
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      WHERE b.caregiver_id = ? AND b.booking_status = 'Accepted'
      ORDER BY b.service_date ASC
      LIMIT 10
    `).all(caregiver.id);

    return res.json({
      success: true,
      data: {
        profileCompletion: completion,
        isIncomplete,
        verificationStatus: caregiver.verification_status,
        rejectionReason: caregiver.rejection_reason,
        availabilityStatus: caregiver.availability_status,
        availabilityDays: caregiver.availability_days || 'Monday - Saturday',
        availabilityTimings: caregiver.availability_timings || '09:00 AM - 06:00 PM',
        caregiverId: caregiver.id,
        totalRequests,
        acceptedBookings,
        completedBookings,
        unreadMessages,
        pendingRequests,
        upcomingBookings
      }
    });
  } catch (err) {
    console.error('Error fetching caregiver dashboard summary:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve caregiver dashboard data.' });
  }
});

module.exports = router;
