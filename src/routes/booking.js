const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { createNotification } = require('../services/notificationService');

// All booking routes require authentication
router.use(requireAuth);

// 1. Create Booking (Customer Only)
router.post('/create', (req, res) => {
  try {
    if (req.user.role !== 'customer') {
      return res.status(403).json({ success: false, message: 'Only registered customers can book caregivers.' });
    }

    const {
      caregiver_id,
      service_category,
      service_date,
      service_time,
      duration_hours = 4,
      service_address,
      city,
      state,
      special_notes
    } = req.body;

    if (!caregiver_id || !service_category || !service_date || !service_time || !service_address) {
      return res.status(400).json({ success: false, message: 'All booking fields are required.' });
    }

    // Verify caregiver
    const caregiver = db.prepare(`
      SELECT c.id, c.user_id, c.hourly_rate, c.verification_status, c.availability_status, u.full_name as caregiver_name
      FROM caregivers c
      JOIN users u ON c.user_id = u.id
      WHERE c.id = ? AND u.account_status = 'active'
    `).get(parseInt(caregiver_id, 10));

    if (!caregiver) {
      return res.status(404).json({ success: false, message: 'Caregiver not found or inactive.' });
    }

    if (caregiver.verification_status !== 'Approved') {
      return res.status(400).json({ success: false, message: 'This caregiver is not currently approved for bookings.' });
    }

    const duration = Math.max(1, parseInt(duration_hours, 10) || 4);
    const totalAmount = duration * caregiver.hourly_rate;

    // Generate reference: BND-YYYYMMDD-XXXX
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randCode = Math.floor(1000 + Math.random() * 9000);
    const bookingRef = `BND-${dateStr}-${randCode}`;

    let bookingId;
    db.transaction(() => {
      const bRes = db.prepare(`
        INSERT INTO bookings (
          booking_reference, customer_id, caregiver_id, service_category,
          service_date, service_time, duration_hours, service_address,
          city, state, special_notes, total_amount, booking_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')
      `).run(
        bookingRef,
        req.user.id,
        caregiver.id,
        service_category,
        service_date,
        service_time,
        duration,
        service_address,
        city || '',
        state || '',
        special_notes || '',
        totalAmount
      );

      bookingId = bRes.lastInsertRowid;

      // Create initial pending payment record
      const txnRef = `TXN-${bookingRef}`;
      db.prepare(`
        INSERT INTO payments (
          transaction_id, booking_id, payer_id, payee_id, amount, payment_method, payment_status
        ) VALUES (?, ?, ?, ?, ?, 'Demo / UPI', 'Pending')
      `).run(txnRef, bookingId, req.user.id, caregiver.user_id, totalAmount);

      // Create conversation if none exists
      const existingConv = db.prepare(`
        SELECT id FROM conversations WHERE customer_id = ? AND caregiver_user_id = ?
      `).get(req.user.id, caregiver.user_id);

      if (!existingConv) {
        db.prepare(`
          INSERT INTO conversations (customer_id, caregiver_user_id, booking_id)
          VALUES (?, ?, ?)
        `).run(req.user.id, caregiver.user_id, bookingId);
      }
    })();

    // Send Notification to Caregiver
    createNotification({
      userId: caregiver.user_id,
      type: 'booking_request',
      title: 'New Booking Request',
      message: `${req.user.full_name} has requested a booking for ${service_category} on ${service_date}.`,
      link: '/caregiver/requests'
    });

    return res.status(201).json({
      success: true,
      message: 'Booking request sent successfully! Caregiver has been notified.',
      booking: {
        id: bookingId,
        booking_reference: bookingRef,
        total_amount: totalAmount,
        booking_status: 'Pending'
      }
    });
  } catch (err) {
    console.error('Error creating booking:', err);
    return res.status(500).json({ success: false, message: 'Failed to create booking.' });
  }
});

// 2. Get Bookings for Current User (Customer or Caregiver)
router.get('/my-bookings', (req, res) => {
  try {
    const { status } = req.query;

    if (req.user.role === 'customer') {
      let query = `
        SELECT 
          b.*,
          u.full_name as caregiver_name,
          u.mobile_number as caregiver_mobile,
          u.profile_photo as caregiver_photo,
          c.service_category as caregiver_category,
          p.payment_status,
          p.transaction_id,
          r.id as review_id,
          r.rating as review_rating
        FROM bookings b
        JOIN caregivers c ON b.caregiver_id = c.id
        JOIN users u ON c.user_id = u.id
        LEFT JOIN payments p ON b.id = p.booking_id
        LEFT JOIN reviews r ON b.id = r.booking_id
        WHERE b.customer_id = ?
      `;
      const params = [req.user.id];

      if (status && status !== 'All') {
        query += ' AND b.booking_status = ?';
        params.push(status);
      }

      query += ' ORDER BY b.created_at DESC';
      const bookings = db.prepare(query).all(...params);
      return res.json({ success: true, data: bookings });
    } else if (req.user.role === 'caregiver') {
      const caregiver = db.prepare('SELECT id FROM caregivers WHERE user_id = ?').get(req.user.id);
      if (!caregiver) {
        return res.status(404).json({ success: false, message: 'Caregiver record not found.' });
      }

      let query = `
        SELECT 
          b.*,
          u.full_name as customer_name,
          u.email as customer_email,
          u.mobile_number as customer_mobile,
          u.profile_photo as customer_photo,
          p.payment_status,
          p.transaction_id
        FROM bookings b
        JOIN users u ON b.customer_id = u.id
        LEFT JOIN payments p ON b.id = p.booking_id
        WHERE b.caregiver_id = ?
      `;
      const params = [caregiver.id];

      if (status && status !== 'All') {
        query += ' AND b.booking_status = ?';
        params.push(status);
      }

      query += ' ORDER BY b.created_at DESC';
      const bookings = db.prepare(query).all(...params);
      return res.json({ success: true, data: bookings });
    } else {
      return res.status(403).json({ success: false, message: 'Admins view bookings via admin portal.' });
    }
  } catch (err) {
    console.error('Error fetching bookings:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve bookings.' });
  }
});

// 3. Get Single Booking Details
router.get('/:id', (req, res) => {
  try {
    const bookingId = parseInt(req.params.id, 10);
    const booking = db.prepare(`
      SELECT 
        b.*,
        u_cust.full_name as customer_name,
        u_cust.email as customer_email,
        u_cust.mobile_number as customer_mobile,
        u_cust.profile_photo as customer_photo,
        u_care.full_name as caregiver_name,
        u_care.email as caregiver_email,
        u_care.mobile_number as caregiver_mobile,
        u_care.profile_photo as caregiver_photo,
        c.user_id as caregiver_user_id,
        p.payment_status,
        p.transaction_id,
        p.paid_at,
        r.id as review_id,
        r.rating,
        r.review_text
      FROM bookings b
      JOIN users u_cust ON b.customer_id = u_cust.id
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      LEFT JOIN payments p ON b.id = p.booking_id
      LEFT JOIN reviews r ON b.id = r.booking_id
      WHERE b.id = ?
    `).get(bookingId);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    // Role check: Only the customer, the caregiver, or an admin can access
    const isCustomer = req.user.role === 'customer' && booking.customer_id === req.user.id;
    const isCaregiver = req.user.role === 'caregiver' && booking.caregiver_user_id === req.user.id;
    const isAdmin = req.user.role === 'admin';

    if (!isCustomer && !isCaregiver && !isAdmin) {
      return res.status(403).json({ success: false, message: 'Unauthorized to view this booking.' });
    }

    // Protect contact info if booking is still Pending or Rejected
    if (booking.booking_status === 'Pending' || booking.booking_status === 'Rejected') {
      if (isCustomer) {
        booking.caregiver_mobile = '[Available upon acceptance]';
        booking.caregiver_email = '[Available upon acceptance]';
      } else if (isCaregiver) {
        booking.customer_mobile = '[Available upon acceptance]';
        booking.customer_email = '[Available upon acceptance]';
      }
    }

    return res.json({ success: true, data: booking });
  } catch (err) {
    console.error('Error fetching booking detail:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve booking.' });
  }
});

// 4. Accept Booking (Caregiver Only)
router.put('/:id/accept', (req, res) => {
  try {
    if (req.user.role !== 'caregiver') {
      return res.status(403).json({ success: false, message: 'Only the requested caregiver can accept bookings.' });
    }

    const bookingId = parseInt(req.params.id, 10);
    const booking = db.prepare(`
      SELECT b.*, c.user_id as caregiver_user_id, u_care.full_name as caregiver_name
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      WHERE b.id = ?
    `).get(bookingId);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.caregiver_user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this booking.' });
    }

    if (booking.booking_status !== 'Pending') {
      return res.status(400).json({ success: false, message: `Cannot accept booking in '${booking.booking_status}' status.` });
    }

    db.prepare(`
      UPDATE bookings SET booking_status = 'Accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(bookingId);

    // Notify customer
    createNotification({
      userId: booking.customer_id,
      type: 'booking_accepted',
      title: 'Booking Confirmed!',
      message: `${booking.caregiver_name} has accepted your ${booking.service_category} booking for ${booking.service_date}.`,
      link: '/customer/bookings'
    });

    return res.json({ success: true, message: 'Booking accepted successfully.' });
  } catch (err) {
    console.error('Error accepting booking:', err);
    return res.status(500).json({ success: false, message: 'Failed to accept booking.' });
  }
});

// 5. Reject Booking (Caregiver Only)
router.put('/:id/reject', (req, res) => {
  try {
    if (req.user.role !== 'caregiver') {
      return res.status(403).json({ success: false, message: 'Only the requested caregiver can reject bookings.' });
    }

    const bookingId = parseInt(req.params.id, 10);
    const { reason } = req.body;

    const booking = db.prepare(`
      SELECT b.*, c.user_id as caregiver_user_id, u_care.full_name as caregiver_name
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      WHERE b.id = ?
    `).get(bookingId);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.caregiver_user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'You are not assigned to this booking.' });
    }

    if (booking.booking_status !== 'Pending') {
      return res.status(400).json({ success: false, message: `Cannot reject booking in '${booking.booking_status}' status.` });
    }

    db.prepare(`
      UPDATE bookings 
      SET booking_status = 'Rejected', caregiver_notes = ?, updated_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `).run(reason || 'Caregiver unavailable for the requested schedule.', bookingId);

    // Notify customer
    createNotification({
      userId: booking.customer_id,
      type: 'booking_rejected',
      title: 'Booking Request Declined',
      message: `${booking.caregiver_name} could not accept your booking request for ${booking.service_date}.`,
      link: '/customer/bookings'
    });

    return res.json({ success: true, message: 'Booking request rejected.' });
  } catch (err) {
    console.error('Error rejecting booking:', err);
    return res.status(500).json({ success: false, message: 'Failed to reject booking.' });
  }
});

// 6. Complete Booking (Caregiver Only)
router.put('/:id/complete', (req, res) => {
  try {
    if (req.user.role !== 'caregiver') {
      return res.status(403).json({ success: false, message: 'Only the caregiver can mark a booking completed.' });
    }

    const bookingId = parseInt(req.params.id, 10);
    const booking = db.prepare(`
      SELECT b.*, c.user_id as caregiver_user_id, u_care.full_name as caregiver_name
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      WHERE b.id = ?
    `).get(bookingId);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.caregiver_user_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized for this booking.' });
    }

    if (booking.booking_status !== 'Accepted') {
      return res.status(400).json({ success: false, message: 'Only accepted bookings can be marked as completed.' });
    }

    db.prepare(`
      UPDATE bookings SET booking_status = 'Completed', updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(bookingId);

    // Notify customer that service is completed and invite review
    createNotification({
      userId: booking.customer_id,
      type: 'booking_completed',
      title: 'Care Service Completed',
      message: `Your care session with ${booking.caregiver_name} has concluded. Please share your rating and feedback!`,
      link: '/customer/bookings'
    });

    return res.json({ success: true, message: 'Booking marked as completed.' });
  } catch (err) {
    console.error('Error completing booking:', err);
    return res.status(500).json({ success: false, message: 'Failed to complete booking.' });
  }
});

// 7. Cancel Booking (Customer Only)
router.put('/:id/cancel', (req, res) => {
  try {
    if (req.user.role !== 'customer') {
      return res.status(403).json({ success: false, message: 'Only customers can cancel their bookings.' });
    }

    const bookingId = parseInt(req.params.id, 10);
    const booking = db.prepare(`
      SELECT b.*, c.user_id as caregiver_user_id, u_cust.full_name as customer_name
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_cust ON b.customer_id = u_cust.id
      WHERE b.id = ?
    `).get(bookingId);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.customer_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'Unauthorized to cancel this booking.' });
    }

    if (booking.booking_status === 'Completed' || booking.booking_status === 'Cancelled') {
      return res.status(400).json({ success: false, message: `Cannot cancel a ${booking.booking_status.toLowerCase()} booking.` });
    }

    db.prepare(`
      UPDATE bookings SET booking_status = 'Cancelled', updated_at = CURRENT_TIMESTAMP WHERE id = ?
    `).run(bookingId);

    // Notify caregiver
    createNotification({
      userId: booking.caregiver_user_id,
      type: 'booking_cancelled',
      title: 'Booking Cancelled',
      message: `${booking.customer_name} has cancelled booking ${booking.booking_reference}.`,
      link: '/caregiver/bookings'
    });

    return res.json({ success: true, message: 'Booking cancelled successfully.' });
  } catch (err) {
    console.error('Error cancelling booking:', err);
    return res.status(500).json({ success: false, message: 'Failed to cancel booking.' });
  }
});

module.exports = router;

