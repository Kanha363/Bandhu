const express = require('express');
const router = express.Router();
const path = require('path');
const { optionalAuth, requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roles');

const viewsDir = path.join(__dirname, '../../views');

// Helper to serve view file
function sendView(res, relativePath) {
  res.sendFile(path.join(viewsDir, relativePath));
}

// ==========================================
// PUBLIC ROUTES
// ==========================================
router.get('/', optionalAuth, (req, res) => {
  sendView(res, 'public/index.html');
});

router.get('/caregivers', optionalAuth, (req, res) => {
  sendView(res, 'public/caregivers.html');
});

router.get('/caregivers/:id', optionalAuth, (req, res) => {
  sendView(res, 'public/caregiver-detail.html');
});

router.get('/services', optionalAuth, (req, res) => {
  sendView(res, 'public/services.html');
});

router.get('/how-it-works', optionalAuth, (req, res) => {
  sendView(res, 'public/how-it-works.html');
});

router.get('/about', optionalAuth, (req, res) => {
  sendView(res, 'public/about.html');
});

router.get('/privacy', optionalAuth, (req, res) => {
  sendView(res, 'public/privacy.html');
});

router.get('/terms', optionalAuth, (req, res) => {
  sendView(res, 'public/terms.html');
});

// ==========================================
// AUTHENTICATION ROUTES
// ==========================================
router.get('/login', optionalAuth, (req, res) => {
  if (req.user) {
    if (req.user.role === 'customer') return res.redirect('/customer/dashboard');
    if (req.user.role === 'caregiver') return res.redirect('/caregiver/dashboard');
    if (req.user.role === 'admin') return res.redirect('/admin/dashboard');
  }
  sendView(res, 'auth/login.html');
});

router.get('/register-customer', optionalAuth, (req, res) => {
  if (req.user) return res.redirect('/customer/dashboard');
  sendView(res, 'auth/register-customer.html');
});

router.get('/register-caregiver', optionalAuth, (req, res) => {
  if (req.user) return res.redirect('/caregiver/dashboard');
  sendView(res, 'auth/register-caregiver.html');
});

router.get('/admin/login', optionalAuth, (req, res) => {
  if (req.user && req.user.role === 'admin') return res.redirect('/admin/dashboard');
  sendView(res, 'auth/admin-login.html');
});

// ==========================================
// CUSTOMER ROUTES (Protected: Role customer)
// ==========================================
router.get('/customer/dashboard', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/dashboard.html');
});

router.get('/customer/profile', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/profile.html');
});

router.get('/customer/bookings', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/bookings.html');
});

router.get('/customer/chats', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/chats.html');
});

router.get('/customer/saved-caregivers', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/saved-caregivers.html');
});

router.get('/customer/payments', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/payments.html');
});

router.get('/customer/notifications', requireAuth, requireRole('customer'), (req, res) => {
  sendView(res, 'customer/notifications.html');
});

// ==========================================
// CAREGIVER ROUTES (Protected: Role caregiver)
// ==========================================
router.get('/caregiver/dashboard', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/dashboard.html');
});

router.get('/caregiver/profile', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/profile.html');
});

router.get('/caregiver/requests', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/requests.html');
});

router.get('/caregiver/bookings', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/bookings.html');
});

router.get('/caregiver/chats', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/chats.html');
});

router.get('/caregiver/availability', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/availability.html');
});

router.get('/caregiver/payments', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/payments.html');
});

router.get('/caregiver/notifications', requireAuth, requireRole('caregiver'), (req, res) => {
  sendView(res, 'caregiver/notifications.html');
});

// ==========================================
// ADMIN ROUTES (Protected: Role admin)
// ==========================================
router.get('/admin/dashboard', requireAuth, requireRole('admin'), (req, res) => {
  sendView(res, 'admin/dashboard.html');
});

router.get('/admin/caregivers', requireAuth, requireRole('admin'), (req, res) => {
  sendView(res, 'admin/caregivers.html');
});

router.get('/admin/users', requireAuth, requireRole('admin'), (req, res) => {
  sendView(res, 'admin/users.html');
});

router.get('/admin/bookings', requireAuth, requireRole('admin'), (req, res) => {
  sendView(res, 'admin/bookings.html');
});

router.get('/admin/reviews', requireAuth, requireRole('admin'), (req, res) => {
  sendView(res, 'admin/reviews.html');
});

module.exports = router;

