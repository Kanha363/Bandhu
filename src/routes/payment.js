const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { createNotification } = require('../services/notificationService');

// All payment routes require authentication
router.use(requireAuth);

// 1. Process / Complete Payment (Demo / Sandbox gateway or Mock Gateway)
router.post('/process', (req, res) => {
  try {
    const { booking_id, payment_method = 'Demo Netbanking / UPI' } = req.body;

    if (!booking_id) {
      return res.status(400).json({ success: false, message: 'Booking ID is required.' });
    }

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
      return res.status(403).json({ success: false, message: 'Unauthorized. You can only pay for your own bookings.' });
    }

    if (booking.booking_status === 'Cancelled' || booking.booking_status === 'Rejected') {
      return res.status(400).json({ success: false, message: `Cannot pay for a ${booking.booking_status.toLowerCase()} booking.` });
    }

    // Check existing payment
    let payment = db.prepare('SELECT * FROM payments WHERE booking_id = ?').get(booking_id);

    const generatedTxnId = 'TXN-BND-' + Date.now().toString().slice(-8);

    db.transaction(() => {
      if (payment) {
        if (payment.payment_status === 'Paid') {
          throw new Error('This booking has already been paid for.');
        }

        db.prepare(`
          UPDATE payments
          SET 
            payment_status = 'Paid',
            payment_method = ?,
            paid_at = CURRENT_TIMESTAMP,
            gateway_reference = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(payment_method, 'DEMO-GATEWAY-SUCCESS', payment.id);
      } else {
        db.prepare(`
          INSERT INTO payments (
            transaction_id, booking_id, payer_id, payee_id,
            amount, payment_method, payment_status, gateway_reference, paid_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'Paid', ?, CURRENT_TIMESTAMP)
        `).run(
          generatedTxnId,
          booking_id,
          req.user.id,
          booking.caregiver_user_id,
          booking.total_amount,
          payment_method,
          'DEMO-GATEWAY-SUCCESS'
        );
      }
    })();

    // Notify Caregiver
    createNotification({
      userId: booking.caregiver_user_id,
      type: 'payment_received',
      title: 'Payment Received',
      message: `Payment of ₹${booking.total_amount} received from ${req.user.full_name} for booking ${booking.booking_reference}.`,
      link: '/caregiver/payments'
    });

    return res.json({
      success: true,
      message: 'Payment simulated and processed successfully (Demo Gateway Mode).',
      transaction: {
        transaction_id: payment ? payment.transaction_id : generatedTxnId,
        amount: booking.total_amount,
        status: 'Paid',
        method: payment_method,
        isDemoGateway: true
      }
    });
  } catch (err) {
    console.error('Error processing payment:', err);
    return res.status(500).json({ success: false, message: err.message || 'Payment processing failed.' });
  }
});

// 2. Customer Payments History
router.get('/customer', (req, res) => {
  try {
    if (req.user.role !== 'customer') {
      return res.status(403).json({ success: false, message: 'Only customers can access customer payments.' });
    }

    const payments = db.prepare(`
      SELECT 
        p.*,
        b.booking_reference,
        b.service_category,
        b.service_date,
        u.full_name as caregiver_name
      FROM payments p
      JOIN bookings b ON p.booking_id = b.id
      JOIN users u ON p.payee_id = u.id
      WHERE p.payer_id = ?
      ORDER BY p.created_at DESC
    `).all(req.user.id);

    return res.json({ success: true, data: payments });
  } catch (err) {
    console.error('Error fetching customer payments:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve payment history.' });
  }
});

// 3. Caregiver Earnings & Payments Summary
router.get('/caregiver', (req, res) => {
  try {
    if (req.user.role !== 'caregiver') {
      return res.status(403).json({ success: false, message: 'Only caregivers can access caregiver payments.' });
    }

    const payments = db.prepare(`
      SELECT 
        p.*,
        b.booking_reference,
        b.service_category,
        b.service_date,
        u.full_name as customer_name
      FROM payments p
      JOIN bookings b ON p.booking_id = b.id
      JOIN users u ON p.payer_id = u.id
      WHERE p.payee_id = ?
      ORDER BY p.created_at DESC
    `).all(req.user.id);

    const stats = db.prepare(`
      SELECT 
        COALESCE(SUM(CASE WHEN payment_status = 'Paid' THEN amount ELSE 0 END), 0) as total_earnings,
        COALESCE(SUM(CASE WHEN payment_status = 'Pending' THEN amount ELSE 0 END), 0) as pending_payouts,
        COUNT(CASE WHEN payment_status = 'Paid' THEN 1 END) as paid_transactions_count
      FROM payments
      WHERE payee_id = ?
    `).get(req.user.id);

    return res.json({
      success: true,
      data: {
        stats,
        payments
      }
    });
  } catch (err) {
    console.error('Error fetching caregiver payments:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve earnings.' });
  }
});

module.exports = router;

