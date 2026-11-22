const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { createNotification } = require('../services/notificationService');

// 1. Submit a Review (Customer Only for Completed Booking)
router.post('/submit', requireAuth, (req, res) => {
  try {
    if (req.user.role !== 'customer') {
      return res.status(403).json({ success: false, message: 'Only customers can submit reviews.' });
    }

    const { booking_id, rating, review_text } = req.body;

    if (!booking_id || !rating || !review_text) {
      return res.status(400).json({ success: false, message: 'Booking ID, rating (1-5), and review text are required.' });
    }

    const numRating = parseInt(rating, 10);
    if (isNaN(numRating) || numRating < 1 || numRating > 5) {
      return res.status(400).json({ success: false, message: 'Rating must be an integer between 1 and 5 stars.' });
    }

    // Verify booking eligibility
    const booking = db.prepare(`
      SELECT b.*, c.user_id as caregiver_user_id, u_care.full_name as caregiver_name
      FROM bookings b
      JOIN caregivers c ON b.caregiver_id = c.id
      JOIN users u_care ON c.user_id = u_care.id
      WHERE b.id = ?
    `).get(booking_id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    if (booking.customer_id !== req.user.id) {
      return res.status(403).json({ success: false, message: 'You can only review bookings made by your account.' });
    }

    if (booking.booking_status !== 'Completed') {
      return res.status(400).json({ success: false, message: 'Reviews can only be submitted for completed care bookings.' });
    }

    // Check if review already exists
    const existing = db.prepare('SELECT id FROM reviews WHERE booking_id = ?').get(booking_id);
    if (existing) {
      return res.status(400).json({ success: false, message: 'You have already submitted a review for this booking.' });
    }

    // Insert review
    const rRes = db.prepare(`
      INSERT INTO reviews (booking_id, customer_id, caregiver_id, rating, review_text, status)
      VALUES (?, ?, ?, ?, ?, 'visible')
    `).run(booking_id, req.user.id, booking.caregiver_id, numRating, review_text.trim());

    // Notify Caregiver
    createNotification({
      userId: booking.caregiver_user_id,
      type: 'new_review',
      title: 'New Review Received',
      message: `${req.user.full_name} gave you a ${numRating}-star rating: "${review_text.slice(0, 40)}..."`,
      link: '/caregiver/dashboard'
    });

    return res.status(201).json({
      success: true,
      message: 'Thank you for your feedback! Your review has been posted.',
      reviewId: rRes.lastInsertRowid
    });
  } catch (err) {
    console.error('Error submitting review:', err);
    return res.status(500).json({ success: false, message: 'Failed to submit review.' });
  }
});

// 2. Get Reviews for Caregiver (Public)
router.get('/caregiver/:caregiverId', (req, res) => {
  try {
    const caregiverId = parseInt(req.params.caregiverId, 10);
    const reviews = db.prepare(`
      SELECT 
        r.id,
        r.rating,
        r.review_text,
        r.created_at,
        u.full_name as customer_name,
        u.profile_photo as customer_photo
      FROM reviews r
      JOIN users u ON r.customer_id = u.id
      WHERE r.caregiver_id = ? AND r.status = 'visible'
      ORDER BY r.created_at DESC
    `).all(caregiverId);

    const summary = db.prepare(`
      SELECT 
        COALESCE(AVG(rating), 0) as average_rating,
        COUNT(id) as total_reviews
      FROM reviews
      WHERE caregiver_id = ? AND status = 'visible'
    `).get(caregiverId);

    return res.json({
      success: true,
      data: {
        summary,
        reviews
      }
    });
  } catch (err) {
    console.error('Error fetching reviews:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve reviews.' });
  }
});

module.exports = router;

