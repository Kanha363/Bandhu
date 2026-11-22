const jwt = require('jsonwebtoken');
const db = require('../config/db');

const JWT_SECRET = process.env.JWT_SECRET || 'bandhu_caretaker_jwt_super_secret_key_2026_enterprise_secure';

/**
 * Optional authentication: attaches req.user if a valid token is present, but doesn't block guests.
 */
function optionalAuth(req, res, next) {
  const token = req.cookies?.bandhu_token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);

  if (!token) {
    req.user = null;
    return next();
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db.prepare(`
      SELECT id, full_name, email, mobile_number, role, profile_photo, account_status
      FROM users WHERE id = ?
    `).get(decoded.id);

    if (user && user.account_status === 'active') {
      req.user = user;
    } else {
      req.user = null;
      res.clearCookie('bandhu_token');
    }
  } catch (err) {
    req.user = null;
    res.clearCookie('bandhu_token');
  }

  next();
}

/**
 * Required authentication: ensures user is logged in and active.
 */
function requireAuth(req, res, next) {
  const token = req.cookies?.bandhu_token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
  const isApi = req.xhr || req.originalUrl?.startsWith('/api/') || req.baseUrl?.startsWith('/api/') || req.path.startsWith('/api/');

  if (!token) {
    if (isApi) {
      return res.status(401).json({ success: false, message: 'Authentication required. Please log in.' });
    }
    return res.redirect('/login?redirect=' + encodeURIComponent(req.originalUrl));
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = db.prepare(`
      SELECT id, full_name, email, mobile_number, role, profile_photo, account_status
      FROM users WHERE id = ?
    `).get(decoded.id);

    if (!user) {
      res.clearCookie('bandhu_token');
      if (isApi) {
        return res.status(401).json({ success: false, message: 'User account not found.' });
      }
      return res.redirect('/login');
    }

    if (user.account_status !== 'active') {
      res.clearCookie('bandhu_token');
      if (isApi) {
        return res.status(403).json({ success: false, message: `Your account is ${user.account_status}. Please contact support.` });
      }
      return res.redirect('/login?error=' + encodeURIComponent(`Account is ${user.account_status}.`));
    }

    req.user = user;
    next();
  } catch (err) {
    res.clearCookie('bandhu_token');
    if (isApi) {
      return res.status(401).json({ success: false, message: 'Session expired or invalid. Please log in again.' });
    }
    return res.redirect('/login');
  }
}

module.exports = {
  optionalAuth,
  requireAuth,
  JWT_SECRET
};
