const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const db = require('../config/db');
const { JWT_SECRET, requireAuth } = require('../middleware/auth');
const { normalizeIndianMobile, formatIndianMobile } = require('../utils/phone');
const { sendVerificationEmail } = require('../services/emailService');

// Helper to set HTTP-only cookie
function setAuthCookie(res, token) {
  res.cookie('bandhu_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
  });
}

// -------------------------------------------------------------------
// 0. EMAIL / GMAIL VERIFICATION ENDPOINTS
// -------------------------------------------------------------------

// A. Send Email Verification Code Endpoint
router.post(['/send-verification-code', '/send-otp'], async (req, res) => {
  try {
    const rawEmail = req.body.email;
    if (!rawEmail) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Please enter a valid email address (e.g. name@gmail.com).'
      });
    }

    // Prevent duplicate email registrations
    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'An account with this email address already exists. Please log in or use another email.'
      });
    }

    // Check 30-second cooldown
    const latest = db.prepare(`
      SELECT id, resend_available_at FROM email_verifications 
      WHERE email = ? AND is_verified = 0 
      ORDER BY id DESC LIMIT 1
    `).get(cleanEmail);

    if (latest) {
      const waitMs = new Date(latest.resend_available_at).getTime() - Date.now();
      if (waitMs > 0) {
        const remainingSec = Math.ceil(waitMs / 1000);
        return res.status(429).json({
          success: false,
          message: `Please wait ${remainingSec} second${remainingSec > 1 ? 's' : ''} before requesting a new verification code.`,
          cooldownSeconds: remainingSec
        });
      }
    }

    // Generate random 6-digit verification code
    const code = crypto.randomInt(100000, 1000000).toString();

    // Hash verification code with bcrypt (never store in plain text)
    const salt = bcrypt.genSaltSync(10);
    const codeHash = bcrypt.hashSync(code, salt);

    // Expiration: 5 minutes (300 seconds); Cooldown: 30 seconds
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const resendAvailableAt = new Date(Date.now() + 30 * 1000).toISOString();

    // Save to database
    db.prepare(`
      INSERT INTO email_verifications (
        email, code_hash, purpose, attempts_count, max_attempts, resend_available_at, expires_at, is_verified
      ) VALUES (?, ?, 'registration', 0, 5, ?, ?, 0)
    `).run(cleanEmail, codeHash, resendAvailableAt, expiresAt);

    // Send via Email Service (Gmail / SMTP / Dev Gateway)
    await sendVerificationEmail(cleanEmail, code);

    return res.json({
      success: true,
      message: `Verification code sent to ${cleanEmail}. Valid for 5 minutes.`,
      cooldownSeconds: 30,
      expiresInSeconds: 300,
      email: cleanEmail
    });
  } catch (err) {
    console.error('Send verification code error:', err);
    return res.status(500).json({ success: false, message: 'Failed to send verification code. Please try again.' });
  }
});

// B. Verify Email Code Endpoint
router.post(['/verify-code', '/verify-otp'], (req, res) => {
  try {
    const rawEmail = req.body.email;
    const rawCode = req.body.code || req.body.otp;

    if (!rawEmail || !rawCode) {
      return res.status(400).json({ success: false, message: 'Email address and 6-digit verification code are required.' });
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    const cleanCode = String(rawCode).trim();

    if (!/^\d{6}$/.test(cleanCode)) {
      return res.status(400).json({ success: false, message: 'Verification code must be exactly 6 digits.' });
    }

    const record = db.prepare(`
      SELECT * FROM email_verifications 
      WHERE email = ? AND is_verified = 0 
      ORDER BY id DESC LIMIT 1
    `).get(cleanEmail);

    if (!record) {
      return res.status(400).json({
        success: false,
        message: 'No active verification code found for this email. Please click "Send Code".'
      });
    }

    // Expiration check (5 minutes)
    if (new Date(record.expires_at).getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: 'The verification code has expired (5-minute limit exceeded). Please click "Resend Code".'
      });
    }

    // Attempt limit check (Max 5 attempts)
    if (record.attempts_count >= record.max_attempts) {
      return res.status(429).json({
        success: false,
        message: 'Maximum verification attempts exceeded. Please click "Resend Code" to request a new code.'
      });
    }

    // Increment attempt count
    db.prepare(`
      UPDATE email_verifications 
      SET attempts_count = attempts_count + 1, updated_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `).run(record.id);

    // Verify bcrypt hash
    const isMatch = bcrypt.compareSync(cleanCode, record.code_hash);
    if (!isMatch) {
      const remainingAttempts = record.max_attempts - (record.attempts_count + 1);
      return res.status(400).json({
        success: false,
        message: remainingAttempts > 0
          ? `Invalid verification code. ${remainingAttempts} attempt${remainingAttempts > 1 ? 's' : ''} remaining.`
          : 'Invalid code. Maximum attempts exceeded. Please request a new code.'
      });
    }

    // Verified! Generate secure one-time verification token
    const verificationToken = jwt.sign(
      { email: cleanEmail, purpose: 'email_verified', record_id: record.id },
      JWT_SECRET,
      { expiresIn: '15m' }
    );

    db.prepare(`
      UPDATE email_verifications 
      SET is_verified = 1, verification_token = ?, updated_at = CURRENT_TIMESTAMP 
      WHERE id = ?
    `).run(verificationToken, record.id);

    return res.json({
      success: true,
      message: 'Email address verified successfully!',
      verification_token: verificationToken,
      email: cleanEmail
    });
  } catch (err) {
    console.error('Verify code error:', err);
    return res.status(500).json({ success: false, message: 'Server error during code verification.' });
  }
});

// 1. Customer Registration
router.post('/register-customer', (req, res) => {
  try {
    const { full_name, email, mobile_number, password, confirm_password, verification_token } = req.body;

    if (!full_name || !email || !mobile_number || !password) {
      return res.status(400).json({ success: false, message: 'All fields are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    // Email verification check
    if (!verification_token) {
      return res.status(400).json({
        success: false,
        message: 'Email verification required. Please verify your email with the 6-digit verification code.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(verification_token, JWT_SECRET);
    } catch (err) {
      return res.status(400).json({
        success: false,
        message: 'Email verification session has expired. Please verify your email again.'
      });
    }

    if (decoded.purpose !== 'email_verified' || decoded.email !== cleanEmail) {
      return res.status(400).json({
        success: false,
        message: 'Verification token does not match the registration email address.'
      });
    }

    const verifRecord = db.prepare(`
      SELECT id, is_verified FROM email_verifications 
      WHERE id = ? AND email = ? AND verification_token = ? AND is_verified = 1
    `).get(decoded.record_id, cleanEmail, verification_token);

    if (!verifRecord) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or already consumed email verification. Please verify your email again.'
      });
    }

    // Check duplicate email
    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingEmail) {
      return res.status(400).json({ success: false, message: 'An account with this email address already exists.' });
    }

    // Check mobile number format & uniqueness
    const cleanMobile = normalizeIndianMobile(mobile_number);
    if (!cleanMobile) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number.' });
    }

    const existingMobile = db.prepare(`
      SELECT id FROM users 
      WHERE REPLACE(REPLACE(REPLACE(mobile_number, ' ', ''), '-', ''), '+91', '') = ?
    `).get(cleanMobile);
    if (existingMobile) {
      return res.status(400).json({
        success: false,
        message: 'An account with this mobile number already exists. Please log in instead.'
      });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    if (confirm_password && password !== confirm_password) {
      return res.status(400).json({ success: false, message: 'Passwords do not match.' });
    }

    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync(password, salt);
    const formattedMobile = formatIndianMobile(cleanMobile);

    const insertUser = db.prepare(`
      INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status)
      VALUES (?, ?, ?, ?, 'customer', 'active')
    `);

    const result = insertUser.run(full_name.trim(), cleanEmail, formattedMobile, passwordHash);
    const userId = result.lastInsertRowid;

    // Consume the verification token
    db.prepare("UPDATE email_verifications SET verification_token = 'CONSUMED_' || id WHERE id = ?").run(verifRecord.id);

    // Create empty customer profile
    db.prepare(`
      INSERT INTO customer_profiles (user_id, address, city, state)
      VALUES (?, '', '', '')
    `).run(userId);

    const token = jwt.sign({ id: userId, role: 'customer' }, JWT_SECRET, { expiresIn: '7d' });
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully! Welcome to Bandhu Caretaker.',
      redirectUrl: '/customer/dashboard',
      user: {
        id: userId,
        full_name: full_name.trim(),
        email: cleanEmail,
        role: 'customer'
      }
    });
  } catch (err) {
    console.error('Customer registration error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error during registration.' });
  }
});

// 2. Caregiver Registration
router.post('/register-caregiver', (req, res) => {
  try {
    const { full_name, email, mobile_number, service_category, password, confirm_password, verification_token } = req.body;

    if (!full_name || !email || !mobile_number || !service_category || !password) {
      return res.status(400).json({ success: false, message: 'All fields including service category are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, message: 'Please enter a valid email address.' });
    }

    // Email verification check
    if (!verification_token) {
      return res.status(400).json({
        success: false,
        message: 'Email verification required. Please verify your email with the 6-digit verification code.'
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(verification_token, JWT_SECRET);
    } catch (err) {
      return res.status(400).json({
        success: false,
        message: 'Email verification session has expired. Please verify your email again.'
      });
    }

    if (decoded.purpose !== 'email_verified' || decoded.email !== cleanEmail) {
      return res.status(400).json({
        success: false,
        message: 'Verification token does not match the registration email address.'
      });
    }

    const verifRecord = db.prepare(`
      SELECT id, is_verified FROM email_verifications 
      WHERE id = ? AND email = ? AND verification_token = ? AND is_verified = 1
    `).get(decoded.record_id, cleanEmail, verification_token);

    if (!verifRecord) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or already consumed email verification. Please verify again.'
      });
    }

    // Check duplicate email
    const existingEmail = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (existingEmail) {
      return res.status(400).json({ success: false, message: 'An account with this email address already exists.' });
    }

    // Check mobile number format & uniqueness
    const cleanMobile = normalizeIndianMobile(mobile_number);
    if (!cleanMobile) {
      return res.status(400).json({ success: false, message: 'Please enter a valid 10-digit Indian mobile number.' });
    }

    const existingMobile = db.prepare(`
      SELECT id FROM users 
      WHERE REPLACE(REPLACE(REPLACE(mobile_number, ' ', ''), '-', ''), '+91', '') = ?
    `).get(cleanMobile);
    if (existingMobile) {
      return res.status(400).json({
        success: false,
        message: 'An account with this mobile number already exists. Please log in instead.'
      });
    }

    const validCategories = ['Elder Care', 'Child Care', 'Patient Care'];
    if (!validCategories.includes(service_category)) {
      return res.status(400).json({ success: false, message: 'Please select a valid service category.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long.' });
    }

    if (confirm_password && password !== confirm_password) {
      return res.status(400).json({ success: false, message: 'Passwords do not match.' });
    }

    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync(password, salt);
    const formattedMobile = formatIndianMobile(cleanMobile);

    const insertUser = db.prepare(`
      INSERT INTO users (full_name, email, mobile_number, password_hash, role, account_status)
      VALUES (?, ?, ?, ?, 'caregiver', 'active')
    `);

    const result = insertUser.run(full_name.trim(), cleanEmail, formattedMobile, passwordHash);
    const userId = result.lastInsertRowid;

    // Consume the verification token
    db.prepare("UPDATE email_verifications SET verification_token = 'CONSUMED_' || id WHERE id = ?").run(verifRecord.id);

    // Create Caregiver Profile with initial Pending status
    db.prepare(`
      INSERT INTO caregivers (
        user_id, service_category, bio, experience_years, qualification,
        address, city, state, hourly_rate, daily_rate,
        availability_status, verification_status
      ) VALUES (?, ?, '', 0, '', '', '', '', 350.00, 2500.00, 'available', 'Pending')
    `).run(userId, service_category);

    const token = jwt.sign({ id: userId, role: 'caregiver' }, JWT_SECRET, { expiresIn: '7d' });
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      message: 'Caregiver account registered successfully! Your profile is pending administrative verification.',
      redirectUrl: '/caregiver/dashboard',
      user: {
        id: userId,
        full_name: full_name.trim(),
        email: cleanEmail,
        role: 'caregiver',
        service_category
      }
    });
  } catch (err) {
    console.error('Caregiver registration error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error during caregiver registration.' });
  }
});

// 3. User Login (Customer & Caregiver)
router.post('/login', (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const trimmedEmail = email.trim().toLowerCase();
    const user = db.prepare(`
      SELECT id, full_name, email, mobile_number, password_hash, role, profile_photo, account_status
      FROM users WHERE email = ?
    `).get(trimmedEmail);

    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    if (user.role === 'admin') {
      return res.status(403).json({ success: false, message: 'Administrators must log in via the dedicated Admin Portal.' });
    }

    if (user.account_status !== 'active') {
      return res.status(403).json({
        success: false,
        message: `Your account has been ${user.account_status}. Please contact Bandhu Caretaker support.`
      });
    }

    const isValid = bcrypt.compareSync(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid email or password.' });
    }

    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
    setAuthCookie(res, token);

    const redirectUrl = user.role === 'caregiver' ? '/caregiver/dashboard' : '/customer/dashboard';

    return res.json({
      success: true,
      message: 'Logged in successfully.',
      redirectUrl,
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        profile_photo: user.profile_photo
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error during login.' });
  }
});

// 4. Admin Login
router.post('/admin-login', (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const trimmedEmail = email.trim().toLowerCase();
    const user = db.prepare(`
      SELECT id, full_name, email, mobile_number, password_hash, role, profile_photo, account_status
      FROM users WHERE email = ?
    `).get(trimmedEmail);

    if (!user || user.role !== 'admin') {
      return res.status(401).json({ success: false, message: 'Invalid administrator credentials.' });
    }

    if (user.account_status !== 'active') {
      return res.status(403).json({ success: false, message: 'Administrator account is suspended.' });
    }

    const isValid = bcrypt.compareSync(password, user.password_hash);
    if (!isValid) {
      return res.status(401).json({ success: false, message: 'Invalid administrator credentials.' });
    }

    const token = jwt.sign({ id: user.id, role: 'admin' }, JWT_SECRET, { expiresIn: '7d' });
    setAuthCookie(res, token);

    return res.json({
      success: true,
      message: 'Administrator session authenticated.',
      redirectUrl: '/admin/dashboard',
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: 'admin'
      }
    });
  } catch (err) {
    console.error('Admin login error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error during administrator login.' });
  }
});

// 5. Current User Info & Unread Badges
router.get('/me', requireAuth, (req, res) => {
  try {
    // Count unread notifications
    const unreadNotifs = db.prepare(`
      SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0
    `).get(req.user.id);

    // Count unread messages
    let unreadMessages = { count: 0 };
    if (req.user.role === 'customer') {
      unreadMessages = db.prepare(`
        SELECT COUNT(*) as count FROM messages m
        JOIN conversations c ON m.conversation_id = c.id
        WHERE c.customer_id = ? AND m.sender_id != ? AND m.is_read = 0
      `).get(req.user.id, req.user.id);
    } else if (req.user.role === 'caregiver') {
      unreadMessages = db.prepare(`
        SELECT COUNT(*) as count FROM messages m
        JOIN conversations c ON m.conversation_id = c.id
        WHERE c.caregiver_user_id = ? AND m.sender_id != ? AND m.is_read = 0
      `).get(req.user.id, req.user.id);
    }

    // Role specific details
    let roleDetails = null;
    if (req.user.role === 'caregiver') {
      roleDetails = db.prepare(`
        SELECT id, service_category, verification_status, availability_status, experience_years, hourly_rate
        FROM caregivers WHERE user_id = ?
      `).get(req.user.id);
    }

    return res.json({
      success: true,
      user: {
        ...req.user,
        unread_notifications: unreadNotifs ? unreadNotifs.count : 0,
        unread_messages: unreadMessages ? unreadMessages.count : 0,
        caregiver_details: roleDetails
      }
    });
  } catch (err) {
    console.error('Error fetching user profile:', err);
    return res.status(500).json({ success: false, message: 'Failed to retrieve user profile.' });
  }
});

// 6. Logout
router.post('/logout', (req, res) => {
  res.clearCookie('bandhu_token');
  return res.json({ success: true, message: 'Logged out successfully.', redirectUrl: '/' });
});

module.exports = router;

