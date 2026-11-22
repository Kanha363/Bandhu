const db = require('../config/db');

/**
 * Checks whether an eligible booking (Accepted or Completed) exists between a customer and caregiver.
 */
function hasEligibleBooking(customerId, caregiverUserId) {
  // First find caregiver.id for this caregiverUserId
  const caregiver = db.prepare("SELECT id FROM caregivers WHERE user_id = ?").get(caregiverUserId);
  if (!caregiver) return false;

  const booking = db.prepare(`
    SELECT id FROM bookings
    WHERE customer_id = ? AND caregiver_id = ? AND booking_status IN ('Accepted', 'Completed')
    LIMIT 1
  `).get(customerId, caregiver.id);

  return !!booking;
}

/**
 * Mask phone numbers and email addresses in chat messages if booking is not confirmed yet.
 */
function maskContactDetails(text, shouldMask = true) {
  if (!shouldMask || !text) return text;

  // Mask email addresses
  const emailRegex = /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;
  let masked = text.replace(emailRegex, '[Email hidden until booking is confirmed]');

  // Mask phone numbers (Indian & international common formats: +91..., 10 digits, with hyphens or spaces)
  const phoneRegex = /(\+?\d{1,3}[-.\s]?)?(\(?\d{2,4}\)?[-.\s]?)?\d{3,5}[-.\s]?\d{3,5}/g;
  masked = masked.replace(phoneRegex, (match) => {
    // Only mask if it contains at least 7 digits (avoid masking small numbers like prices or hours)
    const digitsOnly = match.replace(/\D/g, '');
    if (digitsOnly.length >= 7) {
      return '[Phone hidden until booking is confirmed]';
    }
    return match;
  });

  return masked;
}

module.exports = {
  hasEligibleBooking,
  maskContactDetails
};

