/**
 * Role-Based Authorization Middleware
 * Enforces strict role access control across customer, caregiver, and admin boundaries.
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const isApi = req.xhr || req.originalUrl?.startsWith('/api/') || req.baseUrl?.startsWith('/api/') || req.path.startsWith('/api/');

    if (!req.user) {
      if (isApi) {
        return res.status(401).json({ success: false, message: 'Authentication required.' });
      }
      return res.redirect('/login');
    }

    if (!allowedRoles.includes(req.user.role)) {
      if (isApi) {
        return res.status(403).json({
          success: false,
          message: `Access denied. Role '${req.user.role}' is not authorized to access this resource.`
        });
      }

      // Role mismatch redirection
      if (req.user.role === 'admin') {
        return res.redirect('/admin/dashboard');
      } else if (req.user.role === 'caregiver') {
        return res.redirect('/caregiver/dashboard');
      } else {
        return res.redirect('/customer/dashboard');
      }
    }

    next();
  };
}

module.exports = {
  requireRole
};
