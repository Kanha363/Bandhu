/**
 * Indian Mobile Number Formatting & Validation Utility
 */

function normalizeIndianMobile(rawNumber) {
  if (!rawNumber || typeof rawNumber !== 'string') return null;
  
  // Remove all non-digit characters except leading plus if any
  let cleaned = rawNumber.replace(/[\s\-\(\)\+]/g, '');
  
  // If starts with country code 91 and has 12 digits, strip 91
  if (cleaned.startsWith('91') && cleaned.length === 12) {
    cleaned = cleaned.substring(2);
  } else if (cleaned.startsWith('0') && cleaned.length === 11) {
    // Strip leading trunk prefix 0
    cleaned = cleaned.substring(1);
  }
  
  // Valid Indian mobile numbers are exactly 10 digits starting with 6, 7, 8, or 9
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return cleaned;
  }
  
  return null;
}

function formatIndianMobile(digits) {
  const norm = normalizeIndianMobile(digits);
  if (!norm) return digits;
  return `+91 ${norm.slice(0, 5)} ${norm.slice(5)}`;
}

function maskMobile(digits) {
  const norm = normalizeIndianMobile(digits);
  if (!norm) return digits;
  return `+91 ${norm.slice(0, 2)}••• ••${norm.slice(8)}`;
}

module.exports = {
  normalizeIndianMobile,
  formatIndianMobile,
  maskMobile
};

